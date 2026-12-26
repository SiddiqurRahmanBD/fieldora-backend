import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { createAdminProvisioningService } from "../dist/modules/auth/admin-provisioning.service.js";
import { hashPassword } from "../dist/modules/auth/password.js";
import { AppError } from "../dist/shared/errors/app-error.js";

const password = "InitialAdminPassword123!";
const input = { name: "Initial Administrator", email: "admin@example.test", password };
const adminId = "3a391b4d-5f40-44d8-8e91-a6232ad09c19";

function createHarness({
  existingUsers = [],
  hash = async () => "$argon2id$mock-hash",
  beforeTransaction,
  userCreateError,
} = {}) {
  const state = { users: structuredClone(existingUsers) };
  const calls = { hash: [], transactions: [], userCreates: [] };
  let transactionQueue = Promise.resolve();
  const prisma = {
    user: {},
    async $transaction(operation, options) {
      calls.transactions.push(options);
      if (beforeTransaction) await beforeTransaction(state, calls);
      const result = transactionQueue.then(async () => {
        const transactionUsers = structuredClone(state.users);
        const transaction = {
          user: {
            async count({ where }) {
              return transactionUsers.filter((user) => user.role === where.role).length;
            },
            async create(args) {
              calls.userCreates.push(args);
              if (userCreateError) throw userCreateError;
              if (
                transactionUsers.some(
                  (user) => user.email.toLowerCase() === args.data.email.toLowerCase(),
                )
              ) {
                const error = new Error("database email index internals");
                error.code = "P2002";
                error.meta = { target: ["email"] };
                throw error;
              }
              const user = {
                id: adminId,
                ...args.data,
                emailVerified: false,
                status: "ACTIVE",
                deletedAt: null,
              };
              transactionUsers.push(user);
              return {
                id: user.id,
                email: user.email,
                firstName: user.firstName,
                lastName: user.lastName,
                role: user.role,
              };
            },
          },
        };
        const value = await operation(transaction);
        state.users = transactionUsers;
        return value;
      });
      transactionQueue = result.then(
        () => undefined,
        () => undefined,
      );
      return result;
    },
  };
  const service = createAdminProvisioningService({
    getPrismaClient() {
      calls.getPrismaClient = (calls.getPrismaClient ?? 0) + 1;
      return prisma;
    },
    async hashPassword(value) {
      calls.hash.push(value);
      return hash(value);
    },
  });
  return { service, state, calls };
}

test("creates the initial Admin with normalized identity and safe response fields", async () => {
  const { service, state, calls } = createHarness();
  const result = await service.provision({ ...input, email: " ADMIN@Example.Test " });

  assert.deepEqual(result, {
    id: adminId,
    email: "admin@example.test",
    name: "Initial Administrator",
    role: "ADMIN",
  });
  assert.equal("passwordHash" in result, false);
  assert.equal("password" in result, false);
  assert.equal(calls.hash[0], password);
  assert.equal(calls.userCreates[0].data.role, "ADMIN");
  assert.equal(calls.userCreates[0].data.passwordHash, "$argon2id$mock-hash");
  assert.equal("password" in calls.userCreates[0].data, false);
  assert.deepEqual(calls.userCreates[0].select, {
    id: true,
    email: true,
    firstName: true,
    lastName: true,
    role: true,
  });
  assert.equal(calls.transactions[0].isolationLevel, "Serializable");
  assert.equal(state.users.length, 1);
});

test("the default password implementation produces an Argon2id hash", async () => {
  const hash = await hashPassword(password);
  assert.match(hash, /^\$argon2id\$/);
  assert.notEqual(hash, password);
});

test("any existing Admin blocks provisioning regardless of status or deletion state", async (context) => {
  for (const admin of [
    { role: "ADMIN", status: "ACTIVE", deletedAt: null },
    { role: "ADMIN", status: "INACTIVE", deletedAt: null },
    { role: "ADMIN", status: "SUSPENDED", deletedAt: new Date() },
  ]) {
    await context.test(`${admin.status}, deleted=${admin.deletedAt !== null}`, async () => {
      const { service, state, calls } = createHarness({
        existingUsers: [{ id: "existing-admin", email: "old@example.test", ...admin }],
      });
      await assert.rejects(service.provision(input), (error) => {
        assert.ok(error instanceof AppError);
        assert.equal(error.code, "ADMIN_ALREADY_EXISTS");
        assert.equal(error.statusCode, 409);
        return true;
      });
      assert.equal(calls.userCreates.length, 0);
      assert.equal(state.users.length, 1);
    });
  }
});

test("duplicate email is returned as a safe conflict without database details", async () => {
  const { service, state } = createHarness({
    existingUsers: [{ id: "customer-id", email: input.email, role: "CUSTOMER" }],
  });
  await assert.rejects(service.provision(input), (error) => {
    assert.ok(error instanceof AppError);
    assert.equal(error.code, "EMAIL_ALREADY_EXISTS");
    assert.equal(error.statusCode, 409);
    assert.equal(error.message.includes("database email index internals"), false);
    assert.equal(error.message.includes(password), false);
    return true;
  });
  assert.equal(state.users.length, 1);
});

test("serializable conflicts retry and recheck Admin existence", async () => {
  let injected = false;
  const { service, state, calls } = createHarness({
    beforeTransaction(currentState) {
      if (injected) return;
      injected = true;
      const error = new Error("serialization detail");
      error.code = "P2034";
      currentState.users.push({
        id: "concurrent-admin",
        email: "concurrent@example.test",
        role: "ADMIN",
        status: "INACTIVE",
        deletedAt: null,
      });
      throw error;
    },
  });
  await assert.rejects(service.provision(input), { code: "ADMIN_ALREADY_EXISTS" });
  assert.equal(calls.transactions.length, 2);
  assert.equal(calls.userCreates.length, 0);
  assert.equal(state.users.length, 1);
});

test("repeated serialization conflicts return a safe conflict", async () => {
  const { service, state } = createHarness({
    beforeTransaction() {
      const error = new Error(`serialization detail including ${password}`);
      error.code = "P2034";
      throw error;
    },
  });
  await assert.rejects(service.provision(input), (error) => {
    assert.ok(error instanceof AppError);
    assert.equal(error.code, "ADMIN_PROVISIONING_CONFLICT");
    assert.equal(error.message.includes(password), false);
    assert.equal(error.message.includes("serialization detail"), false);
    return true;
  });
  assert.equal(state.users.length, 0);
});

test("concurrent provisioning cannot create multiple Admin accounts", async () => {
  const { service, state, calls } = createHarness();
  const results = await Promise.allSettled([
    service.provision(input),
    service.provision({ ...input, email: "second-admin@example.test" }),
  ]);

  assert.equal(results.filter((result) => result.status === "fulfilled").length, 1);
  const failure = results.find((result) => result.status === "rejected");
  assert.equal(failure.reason.code, "ADMIN_ALREADY_EXISTS");
  assert.equal(state.users.filter((user) => user.role === "ADMIN").length, 1);
  assert.equal(calls.userCreates.length, 1);
});

test("failed user creation leaves no partial account", async () => {
  const { service, state, calls } = createHarness({
    userCreateError: Object.assign(new Error("internal db failure"), { code: "P2003" }),
  });
  await assert.rejects(service.provision(input));
  assert.equal(state.users.length, 0);
  assert.equal(calls.userCreates.length, 1);
});

test("rerunning provisioning never changes an existing account", async () => {
  const { service, state, calls } = createHarness();
  await service.provision(input);
  const original = structuredClone(state.users);
  await assert.rejects(service.provision({ ...input, password: "AnotherStrongPassword123!" }), {
    code: "ADMIN_ALREADY_EXISTS",
  });
  assert.deepEqual(state.users, original);
  assert.equal(calls.userCreates.length, 1);
});

test("invalid input does not hash a password or access Prisma", async () => {
  const { service, calls } = createHarness();
  await assert.rejects(service.provision({ ...input, role: "ADMIN" }), (error) => {
    assert.ok(error instanceof AppError);
    assert.equal(error.code, "INVALID_ADMIN_INPUT");
    assert.equal(error.message.includes(password), false);
    assert.equal(JSON.stringify(error.errors).includes(password), false);
    return true;
  });
  assert.equal(calls.hash.length, 0);
  assert.equal(calls.getPrismaClient ?? 0, 0);
  assert.equal(calls.transactions.length, 0);
});

test("CLI rejects an invalid database URL without printing its credentials or connecting", () => {
  const cliPath = fileURLToPath(new URL("../dist/scripts/bootstrap-admin.js", import.meta.url));
  const privateUser = "private-admin-bootstrap-user";
  const privatePassword = "private-admin-bootstrap-password";
  const result = spawnSync(process.execPath, [cliPath], {
    encoding: "utf8",
    env: {
      ...process.env,
      DATABASE_URL: `postgresql://${privateUser}:${privatePassword}@localhost`,
    },
  });

  assert.equal(result.status, 1);
  assert.match(result.stderr, /DATABASE_URL must contain a valid PostgreSQL connection URL/);
  assert.equal(result.stdout.includes(privateUser), false);
  assert.equal(result.stdout.includes(privatePassword), false);
  assert.equal(result.stderr.includes(privateUser), false);
  assert.equal(result.stderr.includes(privatePassword), false);
});
