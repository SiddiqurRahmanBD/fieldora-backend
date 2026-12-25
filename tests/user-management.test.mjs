import assert from "node:assert/strict";
import { test } from "node:test";
import { authorizeRoles } from "../dist/middleware/authorize.js";
import {
  adminTechnicianRateSchema,
  adminUsersQuerySchema,
  changePasswordSchema,
  customerProfileUpdateSchema,
  technicianProfileUpdateSchema,
  updateUserStatusSchema,
  userIdParamsSchema,
  userProfileUpdateSchema,
} from "../dist/modules/users/user.schemas.js";
import { createUserService } from "../dist/modules/users/user.service.js";
import { AppError } from "../dist/shared/errors/app-error.js";

const baseUser = {
  id: "b877027a-d6fb-47ae-a241-1b4e279cc10b",
  email: "person@example.test",
  emailVerified: true,
  firstName: "Person",
  lastName: "Example",
  phone: null,
  role: "CUSTOMER",
  status: "ACTIVE",
  createdAt: new Date("2026-01-01T00:00:00.000Z"),
  updatedAt: new Date("2026-01-01T00:00:00.000Z"),
};

function dependencies(overrides = {}) {
  const calls = { revoked: undefined, userUpdate: undefined };
  const tx = {
    user: {
      async findFirst() {
        return { id: baseUser.id, role: baseUser.role, status: baseUser.status };
      },
      async count() {
        return 2;
      },
      async updateMany(args) {
        calls.userUpdate = args;
        return { count: 1 };
      },
    },
    refreshToken: {
      async updateMany(args) {
        calls.revoked = args;
        return { count: 2 };
      },
    },
  };
  const prisma = {
    user: {
      async findUnique() {
        return { id: baseUser.id, passwordHash: "old-hash", status: "ACTIVE", deletedAt: null };
      },
      async update(args) {
        calls.userUpdate = args;
        return baseUser;
      },
      async updateMany(args) {
        calls.userUpdate = args;
        return { count: 1 };
      },
      async findMany(args) {
        calls.listQuery = args;
        return [baseUser];
      },
      async count(args) {
        calls.countQuery = args;
        return 1;
      },
    },
    customerProfile: {
      async findUnique() {
        return { id: "customer-profile-id", phone: null, profileImage: null };
      },
      async updateMany(args) {
        calls.profileUpdate = args;
        return { count: 1 };
      },
    },
    technicianProfile: {
      async findUnique() {
        return {
          id: "technician-profile-id",
          bio: null,
          experienceYears: 0,
          hourlyRate: 0,
          serviceArea: null,
          isAvailable: true,
        };
      },
      async updateMany(args) {
        calls.profileUpdate = args;
        return { count: 1 };
      },
    },
    refreshToken: tx.refreshToken,
    async $transaction(callback) {
      return callback(tx);
    },
  };
  const service = createUserService({
    getPrismaClient: () => prisma,
    hashPassword: async () => "new-hash",
    verifyPassword: async () => true,
    ...overrides,
  });
  return { service, calls, prisma };
}

test("my profile retrieval returns only fields selected for a safe user", async () => {
  const { service, prisma } = dependencies();
  let selection;
  prisma.user.findUnique = async (args) => {
    selection = args.select;
    return baseUser;
  };
  const result = await service.getMe(baseUser.id);
  assert.equal(result.id, baseUser.id);
  assert.equal(selection.passwordHash, undefined);
  assert.equal(selection.refreshTokens, undefined);
  assert.equal("passwordHash" in result, false);
  assert.equal("refreshTokens" in result, false);
});

test("profile update accepts permitted fields and rejects identity, role, and status spoofing", async () => {
  assert.equal(userProfileUpdateSchema.safeParse({ firstName: "New" }).success, true);
  for (const field of ["role", "status", "email", "id", "emailVerified", "passwordHash"]) {
    assert.equal(userProfileUpdateSchema.safeParse({ [field]: "ADMIN" }).success, false);
  }
  const { service, calls } = dependencies();
  await service.updateMe(baseUser.id, { firstName: "New", lastName: undefined, phone: undefined });
  assert.deepEqual(calls.userUpdate.data, { firstName: "New" });
});

test("customer and technician profile schemas enforce their own permitted fields", () => {
  assert.equal(
    customerProfileUpdateSchema.safeParse({ profileImage: "https://example.test/a.png" }).success,
    true,
  );
  assert.equal(customerProfileUpdateSchema.safeParse({ role: "ADMIN" }).success, false);
  assert.equal(technicianProfileUpdateSchema.safeParse({ bio: "Available" }).success, true);
  assert.equal(technicianProfileUpdateSchema.safeParse({ hourlyRate: 125 }).success, false);
  assert.equal(
    technicianProfileUpdateSchema.safeParse({ verificationStatus: "VERIFIED" }).success,
    false,
  );
  assert.equal(technicianProfileUpdateSchema.safeParse({ status: "SUSPENDED" }).success, false);
});

test("customer and technician profile updates are scoped by authenticated user ID", async () => {
  const { service, calls } = dependencies();
  await service.updateCustomerProfile(baseUser.id, { phone: "+12025550123" });
  assert.deepEqual(calls.profileUpdate.where, { userId: baseUser.id });
  await service.updateTechnicianProfile(baseUser.id, { isAvailable: false });
  assert.deepEqual(calls.profileUpdate.where, { userId: baseUser.id, deletedAt: null });
});

test("customer and technician profile authorization is role-specific", () => {
  const authorizeCustomer = authorizeRoles("CUSTOMER");
  const authorizeTechnician = authorizeRoles("TECHNICIAN");
  const check = (middleware, role) => {
    let error;
    middleware({ authenticatedUser: { id: baseUser.id, role } }, {}, (nextError) => {
      error = nextError;
    });
    return error;
  };
  assert.equal(check(authorizeCustomer, "CUSTOMER"), undefined);
  assert.equal(check(authorizeCustomer, "TECHNICIAN").statusCode, 403);
  assert.equal(check(authorizeTechnician, "TECHNICIAN"), undefined);
  assert.equal(check(authorizeTechnician, "CUSTOMER").statusCode, 403);
});

test("admin user operations require the ADMIN role", () => {
  const authorizeAdmin = authorizeRoles("ADMIN");
  const check = (role) => {
    let error;
    authorizeAdmin({ authenticatedUser: { id: baseUser.id, role } }, {}, (nextError) => {
      error = nextError;
    });
    return error;
  };
  assert.equal(check("ADMIN"), undefined);
  assert.equal(check("CUSTOMER").statusCode, 403);
  assert.equal(check("TECHNICIAN").statusCode, 403);
});

test("password change updates the hash and revokes all active refresh sessions transactionally", async () => {
  const { service, calls } = dependencies();
  await service.changePassword(baseUser.id, {
    currentPassword: "correct-old",
    newPassword: "NewStrongPassword1!",
  });
  assert.equal(calls.userUpdate.data.passwordHash, "new-hash");
  assert.deepEqual(calls.revoked.where, { userId: baseUser.id, revokedAt: null });
  assert.ok(calls.revoked.data.revokedAt instanceof Date);
});

test("incorrect current password is rejected without changing password or revoking sessions", async () => {
  const { service, calls } = dependencies({ verifyPassword: async () => false });
  await assert.rejects(
    service.changePassword(baseUser.id, {
      currentPassword: "wrong-old",
      newPassword: "NewStrongPassword1!",
    }),
    (error) => error instanceof AppError && error.statusCode === 401,
  );
  assert.equal(calls.userUpdate, undefined);
  assert.equal(calls.revoked, undefined);
});

test("password input validation rejects weak passwords and extra identity fields", () => {
  assert.equal(
    changePasswordSchema.safeParse({ currentPassword: "old", newPassword: "NewStrongPassword1!" })
      .success,
    true,
  );
  assert.equal(
    changePasswordSchema.safeParse({ currentPassword: "old", newPassword: "weak" }).success,
    false,
  );
  assert.equal(
    changePasswordSchema.safeParse({
      currentPassword: "old",
      newPassword: "NewStrongPassword1!",
      role: "ADMIN",
    }).success,
    false,
  );
});

test("admin listing applies pagination and role/status filters", async () => {
  const { service, calls } = dependencies();
  const query = adminUsersQuerySchema.parse({
    page: "2",
    pageSize: "5",
    role: "TECHNICIAN",
    status: "ACTIVE",
  });
  const result = await service.listUsers(query);
  assert.equal(result.items.length, 1);
  assert.equal(calls.listQuery.skip, 5);
  assert.equal(calls.listQuery.take, 5);
  assert.deepEqual(calls.listQuery.where, {
    deletedAt: null,
    role: "TECHNICIAN",
    status: "ACTIVE",
  });
  assert.deepEqual(calls.countQuery.where, calls.listQuery.where);
  assert.equal("passwordHash" in result.items[0], false);
});

test("admin status update changes status only and cannot change role", async () => {
  const { service, calls } = dependencies();
  const input = updateUserStatusSchema.parse({ status: "SUSPENDED" });
  await service.updateUserStatus(baseUser.id, input.status);
  assert.deepEqual(calls.userUpdate.data, { status: "SUSPENDED" });
  assert.equal("role" in calls.userUpdate.data, false);
});

test("admin route parameter validation rejects non-UUID user IDs and invalid status values", () => {
  assert.equal(userIdParamsSchema.safeParse({ userId: "not-an-id" }).success, false);
  assert.equal(updateUserStatusSchema.safeParse({ status: "DELETED" }).success, false);
});

test("hourlyRate is accepted only by the strict ADMIN schema", () => {
  assert.deepEqual(adminTechnicianRateSchema.parse({ hourlyRate: 125 }), { hourlyRate: 125 });
  assert.equal(adminTechnicianRateSchema.safeParse({ hourlyRate: -1 }).success, false);
  assert.equal(
    adminTechnicianRateSchema.safeParse({ hourlyRate: 125, role: "ADMIN" }).success,
    false,
  );
});

test("administrator rate update targets only an active technician profile", async () => {
  let profileUpdate;
  const prisma = {
    technicianProfile: {
      async updateMany(args) {
        profileUpdate = args;
        return { count: 1 };
      },
      async findUnique() {
        return { id: "technician-profile-id", hourlyRate: 125 };
      },
    },
  };
  const service = createUserService({
    getPrismaClient: () => prisma,
    hashPassword: async () => "hash",
    verifyPassword: async () => true,
  });
  await service.updateTechnicianHourlyRate(baseUser.id, { hourlyRate: 125 });
  assert.deepEqual(profileUpdate.data, { hourlyRate: 125 });
  assert.deepEqual(profileUpdate.where.user, { is: { role: "TECHNICIAN", deletedAt: null } });
});

test("last active administrator cannot be suspended", async () => {
  const prisma = {
    user: {
      async findFirst() {
        return { id: baseUser.id, role: "ADMIN", status: "ACTIVE" };
      },
      async count() {
        return 1;
      },
      async updateMany() {
        assert.fail("last active administrator must not be updated");
      },
    },
    async $transaction(callback, options) {
      assert.equal(options.isolationLevel, "Serializable");
      return callback({ user: this.user });
    },
  };
  const service = createUserService({
    getPrismaClient: () => prisma,
    hashPassword: async () => "hash",
    verifyPassword: async () => true,
  });
  await assert.rejects(
    service.updateUserStatus(baseUser.id, "SUSPENDED"),
    (error) => error instanceof AppError && error.code === "LAST_ACTIVE_ADMIN",
  );
});

test("an administrator may deactivate another admin while an active admin remains", async () => {
  let updateCount = 0;
  const targetId = "b877027a-d6fb-47ae-a241-1b4e279cc103";
  const prisma = {
    user: {
      async findFirst() {
        return { id: targetId, role: "ADMIN", status: "ACTIVE" };
      },
      async count() {
        return 2;
      },
      async updateMany(args) {
        assert.equal(args.data.status, "SUSPENDED");
        updateCount += 1;
        return { count: 1 };
      },
      async findUnique({ where }) {
        return where.id === targetId ? { ...baseUser, id: targetId, status: "SUSPENDED" } : null;
      },
    },
    async $transaction(callback, options) {
      assert.equal(options.isolationLevel, "Serializable");
      return callback({ user: this.user });
    },
  };
  const service = createUserService({
    getPrismaClient: () => prisma,
    hashPassword: async () => "hash",
    verifyPassword: async () => true,
  });
  const updated = await service.updateUserStatus(targetId, "SUSPENDED");
  assert.equal(updated.status, "SUSPENDED");
  assert.equal(updateCount, 1);
});

test("concurrent admin deactivations serialize so one active administrator remains", async () => {
  const adminA = "b877027a-d6fb-47ae-a241-1b4e279cc101";
  const adminB = "b877027a-d6fb-47ae-a241-1b4e279cc102";
  const users = new Map([
    [adminA, { id: adminA, role: "ADMIN", status: "ACTIVE", deletedAt: null }],
    [adminB, { id: adminB, role: "ADMIN", status: "ACTIVE", deletedAt: null }],
  ]);
  let serial = Promise.resolve();
  const prisma = {
    user: {
      async findFirst({ where }) {
        const user = users.get(where.id);
        return user?.deletedAt === null
          ? { id: user.id, role: user.role, status: user.status }
          : null;
      },
      async count({ where }) {
        return [...users.values()].filter(
          (user) =>
            user.role === where.role && user.status === where.status && user.deletedAt === null,
        ).length;
      },
      async updateMany({ where, data }) {
        const user = users.get(where.id);
        if (!user || user.role !== where.role || user.status !== where.status) return { count: 0 };
        user.status = data.status;
        return { count: 1 };
      },
      async findUnique({ where }) {
        const user = users.get(where.id);
        return user ? { ...baseUser, ...user } : null;
      },
    },
    async $transaction(callback, options) {
      assert.equal(options.isolationLevel, "Serializable");
      let release;
      const previous = serial;
      serial = new Promise((resolve) => {
        release = resolve;
      });
      await previous;
      try {
        return await callback({ user: this.user });
      } finally {
        release();
      }
    },
  };
  const service = createUserService({
    getPrismaClient: () => prisma,
    hashPassword: async () => "hash",
    verifyPassword: async () => true,
  });
  const results = await Promise.allSettled([
    service.updateUserStatus(adminA, "SUSPENDED"),
    service.updateUserStatus(adminB, "INACTIVE"),
  ]);
  assert.equal(results.filter((result) => result.status === "fulfilled").length, 1);
  assert.equal(results.filter((result) => result.status === "rejected").length, 1);
  assert.equal([...users.values()].filter((user) => user.status === "ACTIVE").length, 1);
});
