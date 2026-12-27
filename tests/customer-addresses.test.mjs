import assert from "node:assert/strict";
import { createServer } from "node:http";
import { test } from "node:test";
import express from "express";
import { errorHandler } from "../dist/middleware/error-handler.js";
import {
  createCustomerAddressSchema,
  customerAddressIdParamsSchema,
  updateCustomerAddressSchema,
} from "../dist/modules/addresses/address.schemas.js";
import { createCustomerAddressService } from "../dist/modules/addresses/address.service.js";
import { createCustomerAddressRoutes } from "../dist/modules/addresses/customer-address.routes.js";

const userId = "9b919a03-773f-4ce4-a7e2-045b219fca00";
const otherUserId = "91af2a6c-27f2-41ad-94c3-3e62c3ab55f7";
const customerId = "fe8570da-f604-4c2f-b283-cdb4358b4873";
const otherCustomerId = "04a441c3-72d4-4b1d-9418-4926a6930762";
const addressId = "00ac7059-66a0-47da-aed0-f0a5037db850";
const otherAddressId = "d3baad21-3a2d-49cf-991d-af2a0bc89cb2";

const validInput = {
  label: "Home",
  line1: "12 Garden Road",
  city: "Dhaka",
  countryCode: "bd",
  isDefault: true,
};

function makeAddress(id, ownerId, overrides = {}) {
  return {
    id,
    customerId: ownerId,
    label: "Home",
    line1: "12 Garden Road",
    line2: null,
    city: "Dhaka",
    region: null,
    postalCode: null,
    countryCode: "BD",
    latitude: null,
    longitude: null,
    isDefault: false,
    createdAt: new Date("2026-12-01T00:00:00.000Z"),
    updatedAt: new Date("2026-12-01T00:00:00.000Z"),
    deletedAt: null,
    ...overrides,
  };
}

function matches(address, where = {}) {
  return Object.entries(where).every(([key, expected]) => {
    if (expected && typeof expected === "object" && "not" in expected) {
      return address[key] !== expected.not;
    }
    return address[key] === expected;
  });
}

function selectedAddress(address) {
  const { customerId: _customerId, deletedAt: _deletedAt, ...visible } = address;
  return visible;
}

function createHarness(initialAddresses = []) {
  const state = { addresses: structuredClone(initialAddresses), forceUniqueConflict: false };
  const calls = { transactions: [] };
  let nextId = 1;
  const prisma = {
    customerProfile: {
      async findUnique(args) {
        calls.customerProfile = args;
        if (args.where.userId === userId) return { id: customerId };
        if (args.where.userId === otherUserId) return { id: otherCustomerId };
        return null;
      },
    },
    address: {
      async findMany(args) {
        calls.findMany = args;
        return state.addresses.filter((item) => matches(item, args.where)).map(selectedAddress);
      },
      async findFirst(args) {
        calls.findFirst = args;
        const address = state.addresses.find((item) => matches(item, args.where));
        return address ? selectedAddress(address) : null;
      },
      async create(args) {
        calls.create = args;
        if (state.forceUniqueConflict && args.data.isDefault) {
          const error = new Error("unique active default address constraint");
          error.code = "P2002";
          throw error;
        }
        const address = makeAddress(
          `00000000-0000-4000-8000-${String(nextId++).padStart(12, "0")}`,
          args.data.customerId,
          args.data,
        );
        state.addresses.push(address);
        return selectedAddress(address);
      },
      async updateMany(args) {
        calls.updateMany = args;
        const matchesToUpdate = state.addresses.filter((item) => matches(item, args.where));
        for (const item of matchesToUpdate) Object.assign(item, args.data);
        return { count: matchesToUpdate.length };
      },
    },
    async $transaction(operation, options) {
      calls.transactions.push(options);
      const snapshot = structuredClone(state.addresses);
      try {
        return await operation(prisma);
      } catch (error) {
        state.addresses = snapshot;
        throw error;
      }
    },
  };
  const service = createCustomerAddressService({ getPrismaClient: () => prisma });
  return { state, calls, service };
}

async function withAddressServer(run, service, authenticated = true) {
  const app = express();
  const authenticateForTest = (request, _response, next) => {
    const role = request.get("x-test-role");
    if (authenticated && role) {
      request.authenticatedUser = {
        id: request.get("x-test-user") ?? userId,
        email: "address-test@example.test",
        firstName: "Address",
        lastName: "Tester",
        role,
      };
    }
    next();
  };
  app.use(express.json());
  app.use(
    "/api/v1/customers",
    createCustomerAddressRoutes({ authenticateMiddleware: authenticateForTest, service }),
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
    await run(`http://127.0.0.1:${address.port}/api/v1/customers/me/addresses`);
  } finally {
    await new Promise((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  }
}

async function request(url, method, { role = "CUSTOMER", user = userId, body } = {}) {
  const response = await fetch(url, {
    method,
    headers: {
      ...(role ? { "x-test-role": role } : {}),
      ...(user ? { "x-test-user": user } : {}),
      ...(body === undefined ? {} : { "content-type": "application/json" }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { status: response.status, body: await response.json() };
}

test("customer address schemas validate UUIDs, bounds, strict fields, and non-empty updates", () => {
  assert.equal(customerAddressIdParamsSchema.safeParse({ addressId }).success, true);
  assert.equal(customerAddressIdParamsSchema.safeParse({ addressId: "bad" }).success, false);
  assert.equal(createCustomerAddressSchema.safeParse(validInput).success, true);
  assert.equal(createCustomerAddressSchema.safeParse({ ...validInput, customerId }).success, false);
  assert.equal(
    createCustomerAddressSchema.safeParse({ ...validInput, countryCode: "USA" }).success,
    false,
  );
  assert.equal(
    createCustomerAddressSchema.safeParse({ ...validInput, latitude: 91 }).success,
    false,
  );
  assert.equal(updateCustomerAddressSchema.safeParse({}).success, false);
});

test("customer can create an address with identity derived from the authenticated user", async () => {
  const { service, state, calls } = createHarness();
  await withAddressServer(async (url) => {
    const result = await request(url, "POST", { body: validInput });
    assert.equal(result.status, 201);
    assert.equal(result.body.success, true);
    assert.equal(result.body.data.countryCode, "BD");
    assert.equal(result.body.data.isDefault, true);
    assert.equal("customerId" in result.body.data, false);
    assert.equal(calls.create.data.customerId, customerId);
    assert.equal(calls.transactions[0].isolationLevel, "Serializable");
  }, service);
  assert.equal(state.addresses.length, 1);
});

test("address listing is scoped to only the authenticated customer's profile", async () => {
  const { service, calls } = createHarness([
    makeAddress(addressId, customerId),
    makeAddress(otherAddressId, otherCustomerId),
  ]);
  await withAddressServer(async (url) => {
    const result = await request(url, "GET");
    assert.equal(result.status, 200);
    assert.deepEqual(
      result.body.data.map((item) => item.id),
      [addressId],
    );
    assert.deepEqual(calls.findMany.where, { customerId, deletedAt: null });
  }, service);
});

test("customer can retrieve one owned active address", async () => {
  const { service } = createHarness([makeAddress(addressId, customerId)]);
  await withAddressServer(async (url) => {
    const result = await request(`${url}/${addressId}`, "GET");
    assert.equal(result.status, 200);
    assert.equal(result.body.data.id, addressId);
    assert.equal(result.body.data.line1, "12 Garden Road");
  }, service);
});

test("customer can update an owned address", async () => {
  const { service, calls } = createHarness([makeAddress(addressId, customerId)]);
  await withAddressServer(async (url) => {
    const result = await request(`${url}/${addressId}`, "PATCH", { body: { city: "Chattogram" } });
    assert.equal(result.status, 200);
    assert.equal(result.body.data.city, "Chattogram");
    assert.deepEqual(calls.updateMany.where, { id: addressId, customerId, deletedAt: null });
  }, service);
});

test("customer can soft-delete an owned address and it is no longer retrievable", async () => {
  const { service, state } = createHarness([
    makeAddress(addressId, customerId, { isDefault: true }),
  ]);
  await withAddressServer(async (url) => {
    const deleted = await request(`${url}/${addressId}`, "DELETE");
    assert.equal(deleted.status, 200);
    assert.deepEqual(deleted.body.data, { id: addressId });
    assert.ok(state.addresses[0].deletedAt instanceof Date);
    assert.equal(state.addresses[0].isDefault, false);
    const fetched = await request(`${url}/${addressId}`, "GET");
    assert.equal(fetched.status, 404);
  }, service);
});

test("invalid UUID and invalid address fields return standard validation errors", async () => {
  const { service } = createHarness();
  await withAddressServer(async (url) => {
    const invalidId = await request(`${url}/not-a-uuid`, "GET");
    assert.equal(invalidId.status, 400);
    assert.equal(invalidId.body.success, false);
    const invalidBody = await request(url, "POST", { body: { ...validInput, line1: " " } });
    assert.equal(invalidBody.status, 400);
    assert.equal(invalidBody.body.success, false);
    const injectedOwner = await request(url, "POST", { body: { ...validInput, userId } });
    assert.equal(injectedOwner.status, 400);
  }, service);
});

test("address routes reject unauthenticated and non-CUSTOMER requests", async () => {
  const { service } = createHarness();
  await withAddressServer(async (url) => {
    const unauthenticated = await request(url, "GET", { role: null });
    assert.equal(unauthenticated.status, 401);
    assert.equal(unauthenticated.body.errors[0].code, "AUTHENTICATION_REQUIRED");
    const wrongRole = await request(url, "GET", { role: "TECHNICIAN" });
    assert.equal(wrongRole.status, 403);
    assert.equal(wrongRole.body.errors[0].code, "FORBIDDEN");
  }, service);
});

test("cross-customer get, update, and delete are hidden as not found", async () => {
  const { service, state, calls } = createHarness([makeAddress(otherAddressId, otherCustomerId)]);
  await withAddressServer(async (url) => {
    for (const [method, body] of [["GET"], ["PATCH", { city: "Khulna" }], ["DELETE"]]) {
      const result = await request(`${url}/${otherAddressId}`, method, { body });
      assert.equal(result.status, 404);
      assert.equal(result.body.errors[0].code, "ADDRESS_NOT_FOUND");
    }
    assert.equal(state.addresses[0].city, "Dhaka");
    assert.equal(calls.updateMany.where.customerId, customerId);
    assert.equal(matches(state.addresses[0], calls.updateMany.where), false);
  }, service);
});

test("making another address default clears the prior active default", async () => {
  const { service, state, calls } = createHarness([
    makeAddress(addressId, customerId, { isDefault: true }),
    makeAddress(otherAddressId, customerId),
  ]);
  await withAddressServer(async (url) => {
    const result = await request(`${url}/${otherAddressId}`, "PATCH", {
      body: { isDefault: true },
    });
    assert.equal(result.status, 200);
    assert.equal(result.body.data.isDefault, true);
    assert.equal(state.addresses.find((item) => item.id === addressId).isDefault, false);
    assert.equal(calls.transactions.at(-1).isolationLevel, "Serializable");
  }, service);
});

test("a duplicate active default conflict returns 409 and rolls back mocked state", async () => {
  const { service, state } = createHarness([
    makeAddress(addressId, customerId, { isDefault: true }),
  ]);
  state.forceUniqueConflict = true;
  await withAddressServer(async (url) => {
    const result = await request(url, "POST", { body: validInput });
    assert.equal(result.status, 409);
    assert.equal(result.body.errors[0].code, "ADDRESS_DEFAULT_CONFLICT");
    assert.equal(state.addresses.length, 1);
    assert.equal(state.addresses[0].isDefault, true);
  }, service);
});
