import assert from "node:assert/strict";
import { test } from "node:test";
import { Prisma } from "@prisma/client";
import { authorizeRoles } from "../dist/middleware/authorize.js";
import {
  adminServiceRequestListQuerySchema,
  createServiceRequestSchema,
  customerServiceRequestListQuerySchema,
  rejectServiceRequestSchema,
  serviceRequestIdParamsSchema,
} from "../dist/modules/service-requests/service-request.schemas.js";
import { createServiceRequestService } from "../dist/modules/service-requests/service-request.service.js";
import { AppError } from "../dist/shared/errors/app-error.js";

const userId = "be0e0a7f-5985-44ea-9e35-c2f6a736ed45";
const customerId = "e0f8c8d7-c338-4d05-a2b6-c034f3be939b";
const serviceId = "c15133cd-b85e-4bf6-9d1a-1c4bca19c315";
const addressId = "cb5e01af-c29d-42f2-a0d4-6dcabfa2ab58";
const requestId = "775a8a9d-2eb0-4c67-984f-9ae96d157316";

function createHarness(overrides = {}) {
  const calls = { requestHistory: [], workOrderHistory: [], workOrders: [] };
  const state = {
    profile: { id: customerId },
    service: {
      id: serviceId,
      name: "Plumbing Repair",
      basePrice: new Prisma.Decimal("120.35"),
      currency: "USD",
    },
    address: {
      id: addressId,
      label: "Home",
      line1: "10 Main Street",
      line2: null,
      city: "Dhaka",
      region: null,
      postalCode: null,
      countryCode: "BD",
      latitude: new Prisma.Decimal("23.810300"),
      longitude: new Prisma.Decimal("90.412500"),
    },
    request: {
      id: requestId,
      customerId,
      serviceId,
      addressId,
      serviceNameSnapshot: "Plumbing Repair",
      servicePriceSnapshot: new Prisma.Decimal("120.35"),
      currencySnapshot: "USD",
      addressSnapshot: { line1: "10 Main Street", city: "Dhaka" },
      priority: "NORMAL",
      status: "REQUESTED",
      deletedAt: null,
      service: { currency: "USD" },
    },
    serviceAvailable: true,
    addressAvailable: true,
    ...overrides,
  };
  const client = {
    customerProfile: {
      async findUnique(args) {
        calls.profileFindUnique = args;
        return state.profile;
      },
    },
    service: {
      async findFirst(args) {
        calls.serviceFindFirst = args;
        return state.serviceAvailable ? state.service : null;
      },
    },
    address: {
      async findFirst(args) {
        calls.addressFindFirst = args;
        return state.addressAvailable ? state.address : null;
      },
    },
    serviceRequest: {
      async create(args) {
        calls.requestCreate = args;
        state.request = { ...state.request, ...args.data, id: requestId };
        return { id: requestId };
      },
      async findUnique(args) {
        calls.requestFindUnique = args;
        return state.request;
      },
      async findFirst(args) {
        calls.requestFindFirst = args;
        if (!state.request || args.where.id !== state.request.id) return null;
        if (args.where.customerId && args.where.customerId !== state.request.customerId)
          return null;
        return state.request;
      },
      async findMany(args) {
        calls.requestFindMany = args;
        return [state.request];
      },
      async count(args) {
        calls.requestCount = args;
        return 1;
      },
      async updateMany(args) {
        calls.requestUpdateMany = args;
        if (!state.request || args.where.id !== state.request.id) return { count: 0 };
        if (args.where.customerId && args.where.customerId !== state.request.customerId) {
          return { count: 0 };
        }
        if (args.where.status && args.where.status !== state.request.status) return { count: 0 };
        Object.assign(state.request, args.data);
        return { count: 1 };
      },
    },
    serviceRequestStatusHistory: {
      async create(args) {
        calls.requestHistory.push(args.data);
        return { id: `request-history-${calls.requestHistory.length}` };
      },
    },
    workOrder: {
      async create(args) {
        calls.workOrderCreate = args;
        if (
          calls.workOrders.some((order) => order.serviceRequestId === args.data.serviceRequestId)
        ) {
          const error = new Error("unique service request constraint");
          error.code = "P2002";
          throw error;
        }
        const order = {
          id: `work-order-${calls.workOrders.length + 1}`,
          ...args.data,
          createdAt: new Date(),
        };
        calls.workOrders.push(order);
        return order;
      },
    },
    workOrderStatusHistory: {
      async create(args) {
        calls.workOrderHistory.push(args.data);
        return { id: `work-order-history-${calls.workOrderHistory.length}` };
      },
    },
    async $transaction(callback, options) {
      calls.transactionOptions = options;
      return callback(client);
    },
  };
  return {
    calls,
    state,
    service: createServiceRequestService({ getPrismaClient: () => client }),
    client,
  };
}

test("customer service request schema is strict and never accepts ownership or price fields", () => {
  const valid = createServiceRequestSchema.parse({ serviceId, addressId });
  assert.equal(valid.priority, "NORMAL");
  for (const field of [
    "userId",
    "customerId",
    "status",
    "servicePriceSnapshot",
    "currencySnapshot",
    "currency",
    "estimatedPrice",
  ]) {
    assert.equal(
      createServiceRequestSchema.safeParse({ serviceId, addressId, [field]: "x" }).success,
      false,
    );
  }
  assert.equal(serviceRequestIdParamsSchema.safeParse({ requestId: "not-a-uuid" }).success, false);
});

test("customer creates request with owned address and server-captured service price snapshot", async () => {
  const { service, calls } = createHarness();
  const result = await service.create(
    userId,
    createServiceRequestSchema.parse({ serviceId, addressId, description: "Leaking pipe" }),
  );
  assert.equal(result.id, requestId);
  assert.deepEqual(calls.addressFindFirst.where, { id: addressId, customerId, deletedAt: null });
  assert.equal(calls.requestCreate.data.customerId, customerId);
  assert.equal(calls.requestCreate.data.serviceNameSnapshot, "Plumbing Repair");
  assert.equal(calls.requestCreate.data.servicePriceSnapshot.toString(), "120.35");
  assert.equal(calls.requestCreate.data.currencySnapshot, "USD");
  assert.equal(calls.requestCreate.data.estimatedPrice, undefined);
  assert.equal(calls.requestCreate.data.addressSnapshot.latitude, "23.8103");
  assert.deepEqual(calls.requestHistory[0], {
    serviceRequestId: requestId,
    fromStatus: null,
    toStatus: "REQUESTED",
    changedById: userId,
    note: "Service request created.",
  });
});

test("inactive service and address not owned by customer are rejected", async () => {
  const inactive = createHarness({ serviceAvailable: false });
  await assert.rejects(
    inactive.service.create(userId, { serviceId, addressId, priority: "NORMAL" }),
    (error) => error instanceof AppError && error.code === "SERVICE_NOT_AVAILABLE",
  );
  assert.deepEqual(inactive.calls.serviceFindFirst.where, {
    id: serviceId,
    isActive: true,
    deletedAt: null,
    category: { is: { isActive: true, deletedAt: null } },
  });
  const notOwned = createHarness({ addressAvailable: false });
  await assert.rejects(
    notOwned.service.create(userId, { serviceId, addressId, priority: "NORMAL" }),
    (error) => error instanceof AppError && error.code === "ADDRESS_NOT_FOUND",
  );
});

test("customer request listing is scoped to the authenticated customer and paginated", async () => {
  const { service, calls } = createHarness();
  const query = customerServiceRequestListQuerySchema.parse({ page: "3", pageSize: "5" });
  const result = await service.listMine(userId, query);
  assert.equal(result.page, 3);
  assert.equal(result.pageSize, 5);
  assert.deepEqual(calls.requestFindMany.where, { customerId, deletedAt: null });
  assert.equal(calls.requestFindMany.skip, 10);
  assert.equal(calls.requestFindMany.take, 5);
  assert.equal(calls.requestFindMany.select.customer, undefined);
  assert.equal(calls.requestFindMany.select.statusHistory.select.changedBy.select.email, undefined);
  assert.equal(calls.requestFindMany.select.passwordHash, undefined);
  assert.equal(calls.requestFindMany.select.currencySnapshot, true);
});

test("customer cannot retrieve another customer's request", async () => {
  const { service, state } = createHarness();
  state.request.customerId = "a89d76c9-55e4-4bc0-9b9f-ecc5c5fb73fd";
  await assert.rejects(
    service.getMine(userId, requestId),
    (error) => error instanceof AppError && error.code === "SERVICE_REQUEST_NOT_FOUND",
  );
});

test("customer cancellation records history and rejects invalid status transitions", async () => {
  const { service, calls, state } = createHarness();
  await service.cancel(userId, requestId);
  assert.equal(state.request.status, "CANCELLED");
  assert.deepEqual(calls.requestHistory[0], {
    serviceRequestId: requestId,
    fromStatus: "REQUESTED",
    toStatus: "CANCELLED",
    changedById: userId,
    note: "Cancelled by customer.",
  });

  const invalid = createHarness();
  invalid.state.request.status = "APPROVED";
  await assert.rejects(
    invalid.service.cancel(userId, requestId),
    (error) => error instanceof AppError && error.code === "INVALID_SERVICE_REQUEST_TRANSITION",
  );
});

test("admin listing validates status, priority, pagination, and sort allowlists", async () => {
  const { service, calls } = createHarness();
  const query = adminServiceRequestListQuerySchema.parse({
    page: "2",
    pageSize: "4",
    status: "REQUESTED",
    priority: "HIGH",
    sortBy: "requestedFor",
    sortOrder: "asc",
  });
  const result = await service.listAdmin(query);
  assert.equal(result.page, 2);
  assert.deepEqual(calls.requestFindMany.where, {
    deletedAt: null,
    status: "REQUESTED",
    priority: "HIGH",
  });
  assert.deepEqual(calls.requestFindMany.orderBy, [{ requestedFor: "asc" }, { id: "asc" }]);
  assert.equal(calls.requestFindMany.skip, 4);
  assert.equal(
    adminServiceRequestListQuerySchema.safeParse({ sortBy: "passwordHash" }).success,
    false,
  );
});

test("admin reject requires a strict reason and records actor and transition", async () => {
  assert.equal(rejectServiceRequestSchema.safeParse({ reason: "Out of area" }).success, true);
  assert.equal(rejectServiceRequestSchema.safeParse({ reason: " " }).success, false);
  assert.equal(
    rejectServiceRequestSchema.safeParse({ reason: "No", status: "REJECTED" }).success,
    false,
  );
  const { service, calls, state } = createHarness();
  await service.reject(requestId, userId, { reason: "Outside service area" });
  assert.equal(state.request.status, "REJECTED");
  assert.equal(state.request.rejectionReason, "Outside service area");
  assert.equal(state.request.reviewedById, userId);
  assert.equal(calls.requestHistory[0].fromStatus, "REQUESTED");
  assert.equal(calls.requestHistory[0].toStatus, "REJECTED");
  assert.equal(calls.requestHistory[0].note, "Outside service area");
});

test("approval creates one work order and both status histories atomically", async () => {
  const { service, calls, state } = createHarness();
  state.service.currency = "EUR";
  const order = await service.approve(requestId, userId);
  assert.equal(order.serviceRequestId, requestId);
  assert.equal(order.agreedPrice.toString(), "120.35");
  assert.equal(order.currency, "USD");
  assert.equal(calls.requestFindFirst.select.service, undefined);
  assert.equal(order.serviceNameSnapshot, "Plumbing Repair");
  assert.equal(state.request.status, "APPROVED");
  assert.equal(state.request.reviewedById, userId);
  assert.equal(calls.workOrders.length, 1);
  assert.equal(calls.requestHistory.length, 1);
  assert.equal(calls.workOrderHistory.length, 1);
  assert.equal(calls.requestHistory[0].fromStatus, "REQUESTED");
  assert.equal(calls.requestHistory[0].toStatus, "APPROVED");
  assert.equal(calls.workOrderHistory[0].fromStatus, null);
  assert.equal(calls.workOrderHistory[0].toStatus, "APPROVED");
  assert.equal(calls.requestHistory[0].changedById, userId);
  assert.equal(calls.workOrderHistory[0].changedById, userId);
  assert.equal(calls.transactionOptions.isolationLevel, "Serializable");
  assert.match(calls.workOrderCreate.data.workOrderNumber, /^WO-[0-9a-f-]{36}$/);
});

test("legacy requests without currency snapshot cannot use current service currency", async () => {
  const harness = createHarness();
  harness.state.request.currencySnapshot = null;
  harness.state.service.currency = "EUR";
  await assert.rejects(
    harness.service.approve(requestId, userId),
    (error) => error instanceof AppError && error.code === "REQUEST_CURRENCY_UNAVAILABLE",
  );
  assert.equal(harness.state.request.status, "REQUESTED");
  assert.equal(harness.calls.workOrders.length, 0);
  assert.equal(harness.calls.requestHistory.length, 0);
});

test("approval rejects non-requested requests and duplicate work-order constraints", async () => {
  const processed = createHarness();
  processed.state.request.status = "REJECTED";
  await assert.rejects(
    processed.service.approve(requestId, userId),
    (error) => error instanceof AppError && error.code === "INVALID_SERVICE_REQUEST_TRANSITION",
  );

  const duplicate = createHarness();
  duplicate.calls.workOrders.push({ serviceRequestId: requestId });
  await assert.rejects(
    duplicate.service.approve(requestId, userId),
    (error) => error instanceof AppError && error.code === "WORK_ORDER_ALREADY_EXISTS",
  );
});

test("concurrent approval attempts create exactly one work order", async () => {
  const harness = createHarness();
  let serial = Promise.resolve();
  harness.client.$transaction = async (callback, options) => {
    harness.calls.transactionOptions = options;
    let release;
    const previous = serial;
    serial = new Promise((resolve) => {
      release = resolve;
    });
    await previous;
    try {
      return await callback(harness.client);
    } finally {
      release();
    }
  };
  const results = await Promise.allSettled([
    harness.service.approve(requestId, userId),
    harness.service.approve(requestId, "e1d5c34a-1cf4-422c-8f62-d1eefbfdb516"),
  ]);
  assert.equal(results.filter((result) => result.status === "fulfilled").length, 1);
  assert.equal(results.filter((result) => result.status === "rejected").length, 1);
  assert.equal(harness.calls.workOrders.length, 1);
  assert.equal(harness.calls.requestHistory.length, 1);
  assert.equal(harness.calls.workOrderHistory.length, 1);
});

test("customer and technician cannot use admin request authorization", () => {
  const adminOnly = authorizeRoles("ADMIN");
  for (const role of ["CUSTOMER", "TECHNICIAN"]) {
    let error;
    adminOnly({ authenticatedUser: { id: userId, role } }, {}, (nextError) => {
      error = nextError;
    });
    assert.equal(error.statusCode, 403);
  }
});
