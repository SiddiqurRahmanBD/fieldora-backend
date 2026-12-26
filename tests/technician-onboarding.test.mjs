import assert from "node:assert/strict";
import { createServer } from "node:http";
import { test } from "node:test";
import express from "express";
import { authorizeRoles } from "../dist/middleware/authorize.js";
import { errorHandler } from "../dist/middleware/error-handler.js";
import { hashPassword } from "../dist/modules/auth/password.js";
import { createAdminUserRoutes } from "../dist/modules/users/admin-user.routes.js";
import { createTechnicianSchema } from "../dist/modules/users/user.schemas.js";
import { createUserService } from "../dist/modules/users/user.service.js";

const technicianId = "2e6d8992-6ec1-46c4-8a33-b7cf34043c47";
const profileId = "9255b1c3-3aac-4df0-a035-7f35cacb2864";
const initialPassword = "TechnicianInitialPassword42!";
const validInput = {
  firstName: "Terry",
  lastName: "Technician",
  email: "TERRY@Example.Test",
  password: initialPassword,
};

function createHarness({ existingUsers = [], raceConflict = false, profileFailure } = {}) {
  const state = { users: structuredClone(existingUsers), profiles: [] };
  const calls = { hashes: [], userCreates: [], profileCreates: [], transactions: 0 };
  const prisma = {
    user: {
      async findFirst({ where }) {
        return (
          state.users.find(
            (user) => user.email.toLowerCase() === where.email.equals.toLowerCase(),
          ) ?? null
        );
      },
    },
    async $transaction(operation) {
      calls.transactions += 1;
      const users = structuredClone(state.users);
      const profiles = structuredClone(state.profiles);
      const transaction = {
        user: {
          async create(args) {
            calls.userCreates.push(args);
            if (raceConflict) {
              const error = new Error("private unique index detail");
              error.code = "P2002";
              throw error;
            }
            const user = {
              id: technicianId,
              ...args.data,
              emailVerified: false,
              status: "ACTIVE",
              createdAt: new Date("2026-01-01T00:00:00.000Z"),
              updatedAt: new Date("2026-01-01T00:00:00.000Z"),
              deletedAt: null,
            };
            users.push(user);
            return Object.fromEntries(Object.keys(args.select).map((key) => [key, user[key]]));
          },
        },
        technicianProfile: {
          async create(args) {
            calls.profileCreates.push(args);
            if (profileFailure) throw profileFailure;
            const profile = {
              id: profileId,
              bio: null,
              experienceYears: 0,
              hourlyRate: "0.00",
              serviceArea: null,
              isAvailable: true,
              createdAt: new Date("2026-01-01T00:00:00.000Z"),
              updatedAt: new Date("2026-01-01T00:00:00.000Z"),
              ...args.data,
            };
            profiles.push(profile);
            return Object.fromEntries(Object.keys(args.select).map((key) => [key, profile[key]]));
          },
        },
      };
      const result = await operation(transaction);
      state.users = users;
      state.profiles = profiles;
      return result;
    },
  };
  const service = createUserService({
    getPrismaClient: () => prisma,
    async hashPassword(password) {
      calls.hashes.push(password);
      return hashPassword(password);
    },
    async verifyPassword() {
      return true;
    },
  });
  return { service, state, calls };
}

async function withOnboardingServer(
  run,
  service = {
    async createTechnician(input) {
      return input;
    },
  },
) {
  const app = express();
  const authenticateForTest = (request, _response, next) => {
    const role = request.get("x-test-role");
    if (role) {
      request.authenticatedUser = {
        id: "route-admin-id",
        email: "admin@example.test",
        firstName: "Route",
        lastName: "Admin",
        role,
      };
    }
    next();
  };
  app.use(express.json());
  app.use(
    "/api/v1/admin/users",
    createAdminUserRoutes({
      authenticateMiddleware: authenticateForTest,
      technicianCreationService: service,
    }),
  );
  app.use(errorHandler);
  const server = createServer(app);
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address();
  assert.ok(address && typeof address === "object");
  try {
    await run(`http://127.0.0.1:${address.port}/api/v1/admin/users/technicians`);
  } finally {
    await new Promise((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  }
}

test("Technician creation schema normalizes email and rejects invalid or privileged fields", () => {
  assert.equal(createTechnicianSchema.parse(validInput).email, "terry@example.test");
  for (const field of [
    "role",
    "status",
    "emailVerified",
    "id",
    "userId",
    "passwordHash",
    "googleSubject",
    "refreshTokens",
  ]) {
    assert.equal(
      createTechnicianSchema.safeParse({ ...validInput, [field]: "ADMIN" }).success,
      false,
    );
  }
  assert.equal(
    createTechnicianSchema.safeParse({ ...validInput, password: "weak" }).success,
    false,
  );
  assert.equal(
    createTechnicianSchema.safeParse({ ...validInput, experienceYears: 81 }).success,
    false,
  );
  assert.equal(createTechnicianSchema.safeParse({ ...validInput, hourlyRate: -1 }).success, false);
});

test("ADMIN creates a Technician and linked profile with hashed password and safe fields", async () => {
  const { service, state, calls } = createHarness();
  const result = await service.createTechnician(createTechnicianSchema.parse(validInput));

  assert.equal(result.role, "TECHNICIAN");
  assert.equal(result.email, "terry@example.test");
  assert.equal(result.emailVerified, false);
  assert.equal(result.technicianProfile.id, profileId);
  assert.equal(calls.hashes[0], initialPassword);
  assert.match(state.users[0].passwordHash, /^\$argon2id\$/);
  assert.notEqual(state.users[0].passwordHash, initialPassword);
  assert.equal("password" in state.users[0], false);
  assert.equal(calls.userCreates[0].data.role, "TECHNICIAN");
  assert.equal(calls.userCreates[0].data.email, "terry@example.test");
  assert.equal(calls.profileCreates[0].data.userId, technicianId);
  assert.equal(calls.transactions, 1);
  for (const sensitiveField of ["password", "passwordHash", "googleSubject", "refreshTokens"]) {
    assert.equal(sensitiveField in result, false);
  }
  for (const sensitiveField of ["passwordHash", "googleSubject", "refreshTokens"]) {
    assert.equal(sensitiveField in calls.userCreates[0].select, false);
  }
});

test("Technician profile defaults are preserved when optional fields are omitted", async () => {
  const { service, calls } = createHarness();
  const result = await service.createTechnician(createTechnicianSchema.parse(validInput));
  assert.deepEqual(calls.profileCreates[0].data, { userId: technicianId });
  assert.equal(result.technicianProfile.experienceYears, 0);
  assert.equal(result.technicianProfile.hourlyRate, "0.00");
  assert.equal(result.technicianProfile.isAvailable, true);
});

test("Technician profile options are validated and persisted", async () => {
  const { service, calls } = createHarness();
  const result = await service.createTechnician(
    createTechnicianSchema.parse({
      ...validInput,
      phone: "+12025550123",
      bio: "Electrical technician",
      experienceYears: 6,
      hourlyRate: 125.5,
      serviceArea: { regions: ["north"] },
    }),
  );
  assert.equal(calls.userCreates[0].data.phone, "+12025550123");
  assert.equal(calls.profileCreates[0].data.experienceYears, 6);
  assert.equal(calls.profileCreates[0].data.hourlyRate, 125.5);
  assert.deepEqual(result.technicianProfile.serviceArea, { regions: ["north"] });
});

test("existing duplicate email returns safe EMAIL_ALREADY_EXISTS without hashing", async () => {
  const { service, state, calls } = createHarness({
    existingUsers: [{ id: "existing-id", email: "terry@example.test" }],
  });
  await assert.rejects(
    service.createTechnician(createTechnicianSchema.parse(validInput)),
    (error) => {
      assert.equal(error.statusCode, 409);
      assert.equal(error.code, "EMAIL_ALREADY_EXISTS");
      assert.equal(error.message.includes(initialPassword), false);
      return true;
    },
  );
  assert.equal(calls.hashes.length, 0);
  assert.equal(state.users.length, 1);
});

test("Prisma P2002 race condition maps to safe EMAIL_ALREADY_EXISTS", async () => {
  const { service, calls } = createHarness({ raceConflict: true });
  await assert.rejects(
    service.createTechnician(createTechnicianSchema.parse(validInput)),
    (error) => {
      assert.equal(error.statusCode, 409);
      assert.equal(error.code, "EMAIL_ALREADY_EXISTS");
      assert.equal(error.message.includes("private unique index detail"), false);
      assert.equal(error.message.includes(initialPassword), false);
      return true;
    },
  );
  assert.equal(calls.transactions, 1);
});

test("profile creation failure rolls back the Technician user", async () => {
  const { service, state, calls } = createHarness({
    profileFailure: Object.assign(new Error("profile insert failure"), { code: "P2003" }),
  });
  await assert.rejects(service.createTechnician(createTechnicianSchema.parse(validInput)));
  assert.equal(calls.userCreates.length, 1);
  assert.equal(calls.profileCreates.length, 1);
  assert.deepEqual(state.users, []);
  assert.deepEqual(state.profiles, []);
});

test("unauthenticated requests cannot create a Technician", async () => {
  await withOnboardingServer(async (url) => {
    const response = await fetch(url, { method: "POST", body: JSON.stringify(validInput) });
    const body = await response.json();
    assert.equal(response.status, 401);
    assert.equal(body.success, false);
    assert.equal(body.errors[0].code, "AUTHENTICATION_REQUIRED");
  });
});

test("CUSTOMER and TECHNICIAN requests are forbidden", async () => {
  for (const role of ["CUSTOMER", "TECHNICIAN"]) {
    await withOnboardingServer(async (url) => {
      const response = await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json", "x-test-role": role },
        body: JSON.stringify(validInput),
      });
      const body = await response.json();
      assert.equal(response.status, 403);
      assert.equal(body.success, false);
      assert.equal(body.errors[0].code, "FORBIDDEN");
    });
  }
});

test("ADMIN route returns 201 and rejects role spoofing and invalid input", async () => {
  let calls = 0;
  await withOnboardingServer(
    async (url) => {
      const headers = { "content-type": "application/json", "x-test-role": "ADMIN" };
      const success = await fetch(url, {
        method: "POST",
        headers,
        body: JSON.stringify(validInput),
      });
      const successBody = await success.json();
      assert.equal(success.status, 201);
      assert.equal(successBody.success, true);
      assert.equal(successBody.data.role, "TECHNICIAN");
      assert.equal("passwordHash" in successBody.data, false);

      const roleSpoof = await fetch(url, {
        method: "POST",
        headers,
        body: JSON.stringify({ ...validInput, role: "ADMIN" }),
      });
      assert.equal(roleSpoof.status, 400);
      const invalid = await fetch(url, {
        method: "POST",
        headers,
        body: JSON.stringify({ ...validInput, email: "not-an-email" }),
      });
      assert.equal(invalid.status, 400);
    },
    {
      async createTechnician(input) {
        calls += 1;
        return {
          id: technicianId,
          email: "terry@example.test",
          emailVerified: false,
          firstName: input.firstName,
          lastName: input.lastName,
          phone: null,
          role: "TECHNICIAN",
          status: "ACTIVE",
          createdAt: "2026-01-01T00:00:00.000Z",
          updatedAt: "2026-01-01T00:00:00.000Z",
          technicianProfile: {
            id: profileId,
            bio: null,
            experienceYears: 0,
            hourlyRate: "0.00",
            serviceArea: null,
            isAvailable: true,
            createdAt: "2026-01-01T00:00:00.000Z",
            updatedAt: "2026-01-01T00:00:00.000Z",
          },
        };
      },
    },
  );
  assert.equal(calls, 1);
});

test("ADMIN authorization guard rejects a missing authenticated user with 401", () => {
  let error;
  authorizeRoles("ADMIN")({ authenticatedUser: undefined }, {}, (nextError) => {
    error = nextError;
  });
  assert.equal(error.statusCode, 401);
  assert.equal(error.code, "AUTHENTICATION_REQUIRED");
});
