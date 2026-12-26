import assert from "node:assert/strict";
import { test } from "node:test";
import { authorizeRoles } from "../dist/middleware/authorize.js";
import {
  createAdminReviewListController,
  createCustomerReviewController,
} from "../dist/modules/reviews/review.controller.js";
import {
  adminReviewListQuerySchema,
  createReviewSchema,
  customerReviewListQuerySchema,
  moderateReviewSchema,
  reviewIdParamsSchema,
  workOrderReviewParamsSchema,
} from "../dist/modules/reviews/review.schemas.js";
import { createReviewService } from "../dist/modules/reviews/review.service.js";
import { AppError } from "../dist/shared/errors/app-error.js";

const userId = "a5be1055-e760-4074-8d52-ea66bc57e702";
const otherUserId = "b604f2ef-4f82-4e68-86a2-961e99dcf144";
const customerId = "a42b18ac-f0e9-44be-b731-07737fbfeb22";
const workOrderId = "68f18af2-dcda-43d8-a7df-fdc3915860c8";
const reviewId = "e4a7e650-d6f1-4dda-bec1-b420b38c1401";

function createHarness({ status = "COMPLETED", ownsWorkOrder = true, initialReviews = [] } = {}) {
  const state = { status, ownsWorkOrder, reviews: structuredClone(initialReviews) };
  const calls = {};
  let transactionQueue = Promise.resolve();

  const prisma = {
    customerProfile: {
      async findUnique(args) {
        calls.customerFindUnique = args;
        return args.where.userId === userId ? { id: customerId } : null;
      },
    },
    workOrder: {
      async findFirst(args) {
        calls.workOrderFindFirst = args;
        if (args.where.id !== workOrderId || !state.ownsWorkOrder) return null;
        return { id: workOrderId, status: state.status };
      },
    },
    review: {
      async findUnique(args) {
        calls.reviewFindUnique = args;
        if (args.where.id) return state.reviews.find((item) => item.id === args.where.id) ?? null;
        return state.reviews.find((item) => item.workOrderId === args.where.workOrderId) ?? null;
      },
      async findFirst(args) {
        calls.reviewFindFirst = args;
        return (
          state.reviews.find(
            (item) => item.id === args.where.id && item.customerId === args.where.customerId,
          ) ?? null
        );
      },
      async findMany(args) {
        calls.reviewFindMany = args;
        return state.reviews
          .filter((item) => Object.entries(args.where).every(([key, value]) => item[key] === value))
          .slice(args.skip, args.skip + args.take);
      },
      async count(args) {
        calls.reviewCount = args;
        return state.reviews.filter((item) =>
          Object.entries(args.where).every(([key, value]) => item[key] === value),
        ).length;
      },
      async create(args) {
        calls.reviewCreate = args;
        if (state.reviews.some((item) => item.workOrderId === args.data.workOrderId)) {
          const error = new Error("unique work order review constraint");
          error.code = "P2002";
          throw error;
        }
        const created = {
          id: reviewId,
          ...args.data,
          createdAt: new Date("2026-01-01T00:00:00.000Z"),
          updatedAt: new Date("2026-01-01T00:00:00.000Z"),
        };
        state.reviews.push(created);
        return created;
      },
      async update(args) {
        calls.reviewUpdate = args;
        const current = state.reviews.find((item) => item.id === args.where.id);
        if (!current) {
          const error = new Error("review was not found");
          error.code = "P2025";
          throw error;
        }
        Object.assign(current, args.data, { updatedAt: new Date("2026-01-02T00:00:00.000Z") });
        return current;
      },
    },
    async $transaction(operation, options) {
      calls.transactionOptions = options;
      const run = transactionQueue.then(() => operation(prisma));
      transactionQueue = run.then(
        () => undefined,
        () => undefined,
      );
      return run;
    },
  };

  return { service: createReviewService({ getPrismaClient: () => prisma }), state, calls };
}

function review(overrides = {}) {
  return {
    id: reviewId,
    workOrderId,
    customerId,
    rating: 5,
    comment: "Great work",
    isPublished: false,
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    updatedAt: new Date("2026-01-01T00:00:00.000Z"),
    ...overrides,
  };
}

async function invoke(handler, request) {
  let statusCode = 200;
  let body;
  const response = {
    status(code) {
      statusCode = code;
      return this;
    },
    json(value) {
      body = value;
      return this;
    },
  };
  await handler(request, response, (error) => {
    if (error) throw error;
  });
  return { statusCode, body };
}

test("customer can review an owned completed work order using authenticated ownership", async () => {
  const { service, calls } = createHarness();
  const result = await service.create(userId, workOrderId, { rating: 4, comment: "  Helpful  " });

  assert.equal(result.rating, 4);
  assert.equal(result.comment, "  Helpful  ");
  assert.equal(result.isPublished, false);
  assert.equal("customerId" in result, false);
  assert.equal(calls.reviewCreate.data.customerId, customerId);
  assert.equal(calls.reviewCreate.data.comment, "  Helpful  ");
  assert.equal(calls.transactionOptions.isolationLevel, "Serializable");
});

test("non-CUSTOMER role is rejected by customer review authorization", () => {
  let received;
  authorizeRoles("CUSTOMER")(
    { authenticatedUser: { id: userId, role: "TECHNICIAN" } },
    {},
    (error) => {
      received = error;
    },
  );
  assert.equal(received.statusCode, 403);
  assert.equal(received.code, "FORBIDDEN");
});

test("customer cannot review a work order they do not own", async () => {
  const { service, state } = createHarness({ ownsWorkOrder: false });
  await assert.rejects(service.create(userId, workOrderId, { rating: 5 }), {
    code: "WORK_ORDER_NOT_FOUND",
  });
  assert.equal(state.reviews.length, 0);
});

test("review creation rejects work orders that are not completed", async () => {
  const { service, state } = createHarness({ status: "IN_PROGRESS" });
  await assert.rejects(service.create(userId, workOrderId, { rating: 5 }), {
    code: "WORK_ORDER_NOT_COMPLETED",
  });
  assert.equal(state.reviews.length, 0);
});

test("review schemas validate rating, comment, UUID, pagination, and filters", () => {
  for (const rating of [0, 6, 2.5, "5"]) {
    assert.equal(createReviewSchema.safeParse({ rating }).success, false);
  }
  assert.equal(createReviewSchema.safeParse({ rating: 1 }).success, true);
  assert.equal(createReviewSchema.safeParse({ rating: 5, comment: "  " }).success, false);
  assert.equal(
    createReviewSchema.safeParse({ rating: 5, comment: "x".repeat(2001) }).success,
    false,
  );
  assert.equal(createReviewSchema.safeParse({ rating: 5, customerId }).success, false);
  assert.equal(workOrderReviewParamsSchema.safeParse({ workOrderId: "not-a-uuid" }).success, false);
  assert.equal(reviewIdParamsSchema.safeParse({ reviewId: "not-a-uuid" }).success, false);
  assert.equal(moderateReviewSchema.safeParse({ isPublished: true }).success, true);
  assert.equal(customerReviewListQuerySchema.parse({ page: "2", rating: "3" }).page, 2);
  assert.equal(adminReviewListQuerySchema.parse({ isPublished: "false" }).isPublished, false);
  assert.equal(adminReviewListQuerySchema.safeParse({ isPublished: "no" }).success, false);
  assert.equal(adminReviewListQuerySchema.safeParse({ pageSize: "101" }).success, false);
});

test("duplicate review is rejected with a safe conflict error", async () => {
  const { service } = createHarness({ initialReviews: [review()] });
  await assert.rejects(service.create(userId, workOrderId, { rating: 3 }), {
    code: "REVIEW_ALREADY_EXISTS",
    statusCode: 409,
  });
});

test("concurrent duplicate submissions create exactly one review", async () => {
  const { service, state } = createHarness();
  const results = await Promise.allSettled([
    service.create(userId, workOrderId, { rating: 4 }),
    service.create(userId, workOrderId, { rating: 5 }),
  ]);

  assert.equal(results.filter((result) => result.status === "fulfilled").length, 1);
  const rejected = results.find((result) => result.status === "rejected");
  assert.equal(rejected.reason.code, "REVIEW_ALREADY_EXISTS");
  assert.equal(state.reviews.length, 1);
});

test("customers can only list and retrieve their own safe review fields", async () => {
  const own = review();
  const other = review({
    id: "2fc177e3-254e-4070-8b1c-c13a1b5a92b6",
    workOrderId: "0ccdbcf4-6926-4624-bbbb-335f5224f426",
    customerId: "cf409be7-4b95-46f4-b0db-f98743b97c2e",
  });
  const { service, calls } = createHarness({ initialReviews: [own, other] });
  const query = customerReviewListQuerySchema.parse({ page: "1", pageSize: "20" });
  const list = await service.listMine(userId, query);
  const item = await service.getMine(userId, reviewId);

  assert.equal(list.totalItems, 1);
  assert.equal(list.items.length, 1);
  assert.equal("customerId" in item, false);
  assert.equal(calls.reviewFindMany.where.customerId, customerId);
  assert.deepEqual(calls.reviewFindFirst.where, { id: reviewId, customerId });
  await assert.rejects(service.getMine(otherUserId, reviewId), {
    code: "CUSTOMER_PROFILE_NOT_FOUND",
  });
});

test("admin listing supports rating, publication, work order, pagination, and sorting filters", async () => {
  const { service, calls } = createHarness({ initialReviews: [review()] });
  const query = adminReviewListQuerySchema.parse({
    page: "2",
    pageSize: "10",
    rating: "5",
    isPublished: "false",
    workOrderId,
    sortBy: "rating",
    sortOrder: "asc",
  });
  const result = await service.listAdmin(query);

  assert.equal(result.totalItems, 1);
  assert.deepEqual(calls.reviewFindMany.where, { rating: 5, isPublished: false, workOrderId });
  assert.equal(calls.reviewFindMany.skip, 10);
  assert.equal(calls.reviewFindMany.take, 10);
  assert.deepEqual(calls.reviewFindMany.orderBy[0], { rating: "asc" });
});

test("ADMIN can retrieve and moderate reviews using only existing publication fields", async () => {
  const { service, state, calls } = createHarness({ initialReviews: [review()] });
  const current = await service.getAdmin(reviewId);
  const published = await service.setPublished(reviewId, true);

  assert.equal(current.isPublished, false);
  assert.equal(published.isPublished, true);
  assert.deepEqual(calls.reviewUpdate.data, { isPublished: true });
  assert.equal(state.reviews[0].isPublished, true);
  await assert.rejects(service.setPublished("bfe5756b-8bc9-45f0-af42-39533d21f82c", true), {
    code: "REVIEW_NOT_FOUND",
  });
});

test("review controllers return standard created and paginated success envelopes", async () => {
  const request = {
    authenticatedUser: { id: userId, role: "CUSTOMER" },
  };
  const created = await invoke(
    createCustomerReviewController(
      { getData: () => ({ params: { workOrderId }, body: { rating: 5 } }) },
      {
        async create() {
          return review();
        },
      },
    ),
    request,
  );
  assert.equal(created.statusCode, 201);
  assert.deepEqual(Object.keys(created.body), ["success", "message", "data"]);
  assert.equal(created.body.success, true);

  const listed = await invoke(
    createAdminReviewListController(
      { getData: () => ({ query: adminReviewListQuerySchema.parse({}) }) },
      {
        async listAdmin() {
          return { items: [review()], page: 1, pageSize: 20, totalItems: 1 };
        },
      },
    ),
    {},
  );
  assert.equal(listed.statusCode, 200);
  assert.deepEqual(Object.keys(listed.body), ["success", "message", "data"]);
  assert.deepEqual(listed.body.data.pagination, {
    page: 1,
    pageSize: 20,
    totalItems: 1,
    totalPages: 1,
  });
});

test("service conflict is an AppError for the standard API error handler", async () => {
  const { service } = createHarness({ initialReviews: [review()] });
  await assert.rejects(service.create(userId, workOrderId, { rating: 3 }), (error) => {
    assert.ok(error instanceof AppError);
    assert.equal(error.statusCode, 409);
    assert.equal(error.code, "REVIEW_ALREADY_EXISTS");
    return true;
  });
});
