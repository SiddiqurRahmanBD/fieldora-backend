import assert from "node:assert/strict";
import { test } from "node:test";
import {
  createInMemoryRateLimitStore,
  createRateLimitMiddleware,
  rateLimitPolicies,
} from "../dist/middleware/rate-limit.js";
import {
  createDemoLoginController,
  createDemoStatusController,
  createSessionController,
} from "../dist/modules/auth/auth.controller.js";
import { createAuthService } from "../dist/modules/auth/auth.service.js";
import { refreshCookieName } from "../dist/modules/auth/cookie.js";
import { demoLoginSchema } from "../dist/modules/auth/demo.schema.js";
import { generateToken, hashRefreshToken } from "../dist/modules/auth/jwt.js";

process.env.JWT_ACCESS_SECRET ||= "a".repeat(32);
process.env.JWT_REFRESH_SECRET ||= "b".repeat(32);

function createMockPrisma(initialUsers = []) {
  const users = new Map(initialUsers.map((user) => [user.email, user]));
  const usersById = new Map(initialUsers.map((user) => [user.id, user]));
  const refreshTokens = new Map();
  let seq = 0;

  return {
    users,
    refreshTokens,
    user: {
      async findFirst(args) {
        const email = args.where?.email?.equals?.toLowerCase();
        const role = args.where?.role;
        for (const user of users.values()) {
          if (user.email.toLowerCase() === email && (!role || user.role === role)) {
            return user;
          }
        }
        return null;
      },
      async findUnique(args) {
        return usersById.get(args.where.id) ?? null;
      },
    },
    refreshToken: {
      async create(args) {
        seq += 1;
        const record = { id: `rt-${seq}`, revokedAt: null, ...args.data };
        refreshTokens.set(record.tokenHash, record);
        return { id: record.id };
      },
      async findUnique(args) {
        return refreshTokens.get(args.where.tokenHash) ?? null;
      },
      async updateMany() {
        return { count: 1 };
      },
    },
    async $transaction(fn) {
      return fn(this);
    },
  };
}

function createDemoUsers() {
  return [
    {
      id: "11111111-1111-4111-8111-111111111111",
      email: "admin@demo.local",
      passwordHash: "secret-hash-admin",
      firstName: "Demo",
      lastName: "Admin",
      role: "ADMIN",
      status: "ACTIVE",
      deletedAt: null,
    },
    {
      id: "22222222-2222-4222-8222-222222222222",
      email: "tech@demo.local",
      passwordHash: "secret-hash-tech",
      firstName: "Demo",
      lastName: "Technician",
      role: "TECHNICIAN",
      status: "ACTIVE",
      deletedAt: null,
    },
    {
      id: "33333333-3333-4333-8333-333333333333",
      email: "customer@demo.local",
      passwordHash: "secret-hash-customer",
      firstName: "Demo",
      lastName: "Customer",
      role: "CUSTOMER",
      status: "ACTIVE",
      deletedAt: null,
    },
  ];
}

test("demoLoginSchema validates strictly against the three roles", () => {
  assert.deepEqual(demoLoginSchema.parse({ role: "ADMIN" }), { role: "ADMIN" });
  assert.deepEqual(demoLoginSchema.parse({ role: "TECHNICIAN" }), { role: "TECHNICIAN" });
  assert.deepEqual(demoLoginSchema.parse({ role: "CUSTOMER" }), { role: "CUSTOMER" });
  assert.equal(demoLoginSchema.safeParse({ role: "SUPER_ADMIN" }).success, false);
  assert.equal(
    demoLoginSchema.safeParse({ role: "ADMIN", email: "spoof@example.com" }).success,
    false,
  );
  assert.equal(demoLoginSchema.safeParse({ role: "CUSTOMER", userId: "123" }).success, false);
});

test("demo login rejects when disabled", async () => {
  const prisma = createMockPrisma(createDemoUsers());
  const service = createAuthService({
    getPrismaClient: () => prisma,
    hashPassword: async (p) => p,
    verifyPassword: async () => true,
    demoConfig: {
      enabled: false,
      emails: {
        ADMIN: "admin@demo.local",
        TECHNICIAN: "tech@demo.local",
        CUSTOMER: "customer@demo.local",
      },
    },
  });

  await assert.rejects(service.demoLogin({ role: "ADMIN" }), (error) => {
    assert.equal(error.statusCode, 403);
    assert.equal(error.code, "DEMO_LOGIN_DISABLED");
    return true;
  });
  assert.equal(service.getDemoLoginStatus().enabled, false);
  assert.deepEqual(service.getDemoLoginStatus().roles, {
    ADMIN: false,
    TECHNICIAN: false,
    CUSTOMER: false,
  });
});

test("demo login handles unconfigured and missing demo accounts safely", async () => {
  const prisma = createMockPrisma([]);
  const service = createAuthService({
    getPrismaClient: () => prisma,
    hashPassword: async (p) => p,
    verifyPassword: async () => true,
    demoConfig: {
      enabled: true,
      emails: {
        ADMIN: undefined,
        TECHNICIAN: "missing@demo.local",
        CUSTOMER: undefined,
      },
    },
  });

  await assert.rejects(service.demoLogin({ role: "ADMIN" }), (error) => {
    assert.equal(error.statusCode, 404);
    assert.equal(error.code, "DEMO_ACCOUNT_NOT_CONFIGURED");
    return true;
  });
  await assert.rejects(service.demoLogin({ role: "TECHNICIAN" }), (error) => {
    assert.equal(error.statusCode, 404);
    assert.equal(error.code, "DEMO_ACCOUNT_NOT_AVAILABLE");
    return true;
  });
});

test("demo login succeeds for all three roles without leaking passwords or hashes", async () => {
  const prisma = createMockPrisma(createDemoUsers());
  const service = createAuthService({
    getPrismaClient: () => prisma,
    hashPassword: async (p) => p,
    verifyPassword: async () => true,
    demoConfig: {
      enabled: true,
      emails: {
        ADMIN: "admin@demo.local",
        TECHNICIAN: "tech@demo.local",
        CUSTOMER: "customer@demo.local",
      },
    },
  });

  const status = service.getDemoLoginStatus();
  assert.deepEqual(status, {
    enabled: true,
    roles: { ADMIN: true, TECHNICIAN: true, CUSTOMER: true },
  });
  assert.equal(JSON.stringify(status).includes("demo.local"), false);

  for (const role of ["ADMIN", "TECHNICIAN", "CUSTOMER"]) {
    const result = await service.demoLogin({ role });
    assert.equal(result.user.role, role);
    assert.ok(result.accessToken);
    assert.ok(result.refreshToken);
    const serialized = JSON.stringify(result.user);
    assert.equal(serialized.includes("passwordHash"), false);
    assert.equal(serialized.includes("secret-hash"), false);
  }
});

test("demo login controller issues HttpOnly refresh cookie and standard envelope", async () => {
  const cookiesSet = [];
  let sentBody = null;
  const response = {
    status() {
      return this;
    },
    json(body) {
      sentBody = body;
      return this;
    },
    cookie(name, value, options) {
      cookiesSet.push({ name, value, options });
    },
  };
  const controller = createDemoLoginController(
    {
      getData: () => ({ body: { role: "CUSTOMER" } }),
    },
    async () => ({
      user: {
        id: "33333333-3333-4333-8333-333333333333",
        email: "customer@demo.local",
        name: "Demo Customer",
        role: "CUSTOMER",
      },
      accessToken: "access-token",
      refreshToken: "refresh-token",
    }),
  );

  await controller({}, response, () => {});
  assert.equal(cookiesSet.length, 1);
  assert.equal(cookiesSet[0].name, refreshCookieName);
  assert.equal(cookiesSet[0].options.httpOnly, true);
  assert.equal(sentBody.success, true);
  assert.equal(sentBody.data.user.role, "CUSTOMER");
  assert.equal("refreshToken" in sentBody.data, false);
});

test("demo status controller returns only boolean flags", async () => {
  let sentBody = null;
  const response = {
    status() {
      return this;
    },
    json(body) {
      sentBody = body;
      return this;
    },
  };
  const controller = createDemoStatusController(() => ({
    enabled: true,
    roles: { ADMIN: true, TECHNICIAN: false, CUSTOMER: true },
  }));
  await controller({}, response, () => {});
  assert.equal(sentBody.success, true);
  assert.deepEqual(sentBody.data, {
    enabled: true,
    roles: { ADMIN: true, TECHNICIAN: false, CUSTOMER: true },
  });
});

test("demo login rate limit blocks requests exceeding policy limit", async () => {
  const store = createInMemoryRateLimitStore();
  const middleware = createRateLimitMiddleware(store, rateLimitPolicies.demoLogin, () => "ip:test");
  let allowed = 0;
  let lastStatus = 200;
  const response = {
    setHeader() {},
    status(code) {
      lastStatus = code;
      return this;
    },
    json() {
      return this;
    },
  };

  for (let i = 0; i < rateLimitPolicies.demoLogin.limit + 1; i += 1) {
    await middleware({}, response, () => {
      allowed += 1;
    });
  }
  assert.equal(allowed, rateLimitPolicies.demoLogin.limit);
  assert.equal(lastStatus, 429);
});

test("verifySession validates refresh token without rotating or leaking tokens", async () => {
  const users = createDemoUsers();
  const prisma = createMockPrisma(users);
  const token = await generateToken(users[0].id, "refresh");
  await prisma.refreshToken.create({
    data: {
      userId: users[0].id,
      tokenHash: hashRefreshToken(token.token),
      expiresAt: new Date(token.expiresAt * 1000),
    },
  });
  const service = createAuthService({
    getPrismaClient: () => prisma,
    hashPassword: async (p) => p,
    verifyPassword: async () => true,
  });

  const user = await service.verifySession(token.token);
  assert.equal(user.role, "ADMIN");
  assert.equal(prisma.refreshTokens.size, 1);

  const sessionController = createSessionController(service.verifySession);
  let body = null;
  await sessionController(
    { cookies: { [refreshCookieName]: token.token } },
    {
      status() {
        return this;
      },
      json(payload) {
        body = payload;
        return this;
      },
    },
    () => {},
  );
  assert.equal(body.success, true);
  assert.equal(body.data.authenticated, true);
  assert.equal(body.data.user.role, "ADMIN");
});
