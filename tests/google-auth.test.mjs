import assert from "node:assert/strict";
import { test } from "node:test";
import { createAuthService } from "../dist/modules/auth/auth.service.js";

process.env.JWT_ACCESS_SECRET ||= "a".repeat(32);
process.env.JWT_REFRESH_SECRET ||= "b".repeat(32);

function createMockPrisma(initialUsers = []) {
  const users = [...initialUsers];
  const refreshTokens = new Map();
  let seq = 0;

  return {
    users,
    refreshTokens,
    user: {
      async findFirst(args) {
        const email = args.where?.email?.equals?.toLowerCase();
        for (const user of users) {
          if (user.email.toLowerCase() === email) return user;
        }
        return null;
      },
      async findUnique(args) {
        if (args.where.googleSubject) {
          return users.find((u) => u.googleSubject === args.where.googleSubject) ?? null;
        }
        return users.find((u) => u.id === args.where.id) ?? null;
      },
      async create(args) {
        seq += 1;
        const created = {
          id: `user-${seq}`,
          status: "ACTIVE",
          deletedAt: null,
          ...args.data,
        };
        users.push(created);
        return created;
      },
    },
    customerProfile: {
      async create(args) {
        return { id: `cp-${args.data.userId}` };
      },
    },
    refreshToken: {
      async create(args) {
        seq += 1;
        const record = { id: `rt-${seq}`, revokedAt: null, ...args.data };
        refreshTokens.set(record.tokenHash, record);
        return { id: record.id };
      },
    },
    async $transaction(fn) {
      return fn(this);
    },
  };
}

function makeService(prisma, identity) {
  return createAuthService({
    getPrismaClient: () => prisma,
    hashPassword: async () => "hashed-password",
    verifyPassword: async () => true,
    verifyGoogleToken: async () => identity,
  });
}

test("googleLogin succeeds for a linked ACTIVE CUSTOMER", async () => {
  const prisma = createMockPrisma([
    {
      id: "cust-1",
      email: "customer@example.com",
      googleSubject: "sub-customer",
      firstName: "Jane",
      lastName: "Doe",
      role: "CUSTOMER",
      status: "ACTIVE",
      deletedAt: null,
    },
  ]);
  const service = makeService(prisma, {
    subject: "sub-customer",
    email: "customer@example.com",
    givenName: "Jane",
    familyName: "Doe",
  });

  const result = await service.googleLogin("valid-id-token");
  assert.equal(result.user.id, "cust-1");
  assert.equal(result.user.role, "CUSTOMER");
  assert.ok(result.accessToken);
  assert.ok(result.refreshToken);
  assert.equal(prisma.refreshTokens.size, 1);
});

test("googleLogin rejects linked ADMIN without issuing tokens", async () => {
  const prisma = createMockPrisma([
    {
      id: "admin-1",
      email: "admin@example.com",
      googleSubject: "sub-admin",
      firstName: "Admin",
      lastName: "User",
      role: "ADMIN",
      status: "ACTIVE",
      deletedAt: null,
    },
  ]);
  const service = makeService(prisma, {
    subject: "sub-admin",
    email: "admin@example.com",
    givenName: "Admin",
    familyName: "User",
  });

  await assert.rejects(
    () => service.googleLogin("valid-id-token"),
    (error) => {
      assert.equal(error.statusCode, 403);
      assert.equal(error.code, "GOOGLE_LOGIN_CUSTOMER_ONLY");
      return true;
    },
  );
  assert.equal(prisma.refreshTokens.size, 0);
});

test("googleLogin rejects linked TECHNICIAN without issuing tokens", async () => {
  const prisma = createMockPrisma([
    {
      id: "tech-1",
      email: "tech@example.com",
      googleSubject: "sub-tech",
      firstName: "Tech",
      lastName: "User",
      role: "TECHNICIAN",
      status: "ACTIVE",
      deletedAt: null,
    },
  ]);
  const service = makeService(prisma, {
    subject: "sub-tech",
    email: "tech@example.com",
    givenName: "Tech",
    familyName: "User",
  });

  await assert.rejects(
    () => service.googleLogin("valid-id-token"),
    (error) => {
      assert.equal(error.statusCode, 403);
      assert.equal(error.code, "GOOGLE_LOGIN_CUSTOMER_ONLY");
      return true;
    },
  );
  assert.equal(prisma.refreshTokens.size, 0);
});

test("googleLogin rejects existing unlinked email with GOOGLE_LINK_REQUIRED", async () => {
  const prisma = createMockPrisma([
    {
      id: "cust-2",
      email: "existing@example.com",
      googleSubject: null,
      firstName: "Existing",
      lastName: "User",
      role: "CUSTOMER",
      status: "ACTIVE",
      deletedAt: null,
    },
  ]);
  const service = makeService(prisma, {
    subject: "sub-new",
    email: "existing@example.com",
    givenName: "Existing",
    familyName: "User",
  });

  await assert.rejects(
    () => service.googleLogin("valid-id-token"),
    (error) => {
      assert.equal(error.statusCode, 409);
      assert.equal(error.code, "GOOGLE_LINK_REQUIRED");
      return true;
    },
  );
  assert.equal(prisma.refreshTokens.size, 0);
});

test("googleLogin rejects inactive linked account without issuing tokens", async () => {
  const prisma = createMockPrisma([
    {
      id: "cust-3",
      email: "inactive@example.com",
      googleSubject: "sub-inactive",
      firstName: "Inactive",
      lastName: "User",
      role: "CUSTOMER",
      status: "SUSPENDED",
      deletedAt: null,
    },
  ]);
  const service = makeService(prisma, {
    subject: "sub-inactive",
    email: "inactive@example.com",
    givenName: "Inactive",
    familyName: "User",
  });

  await assert.rejects(
    () => service.googleLogin("valid-id-token"),
    (error) => {
      assert.equal(error.statusCode, 401);
      assert.equal(error.code, "ACCOUNT_INACTIVE");
      return true;
    },
  );
  assert.equal(prisma.refreshTokens.size, 0);
});
