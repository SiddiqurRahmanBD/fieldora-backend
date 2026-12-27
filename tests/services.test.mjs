import assert from "node:assert/strict";
import { test } from "node:test";
import { createNoopCacheStore } from "../dist/lib/cache.js";
import { authorizeRoles } from "../dist/middleware/authorize.js";
import {
  adminCategoryListQuerySchema,
  adminServiceListQuerySchema,
  createCategorySchema,
  createServiceSchema,
  discoveryServiceQuerySchema,
  serviceIdParamsSchema,
  updateServiceSchema,
} from "../dist/modules/services/service.schemas.js";
import { createServiceManagementService } from "../dist/modules/services/service.service.js";
import { AppError } from "../dist/shared/errors/app-error.js";

const categoryId = "f3815295-f194-4b73-bb68-bf7323332e8f";
const serviceId = "c15133cd-b85e-4bf6-9d1a-1c4bca19c315";

function createHarness(overrides = {}) {
  const calls = {};
  const defaults = {
    category: { id: categoryId, name: "Cleaning", slug: "cleaning", isActive: true },
    service: {
      id: serviceId,
      categoryId,
      name: "Home Cleaning",
      slug: "cleaning-home-cleaning",
      basePrice: "75.00",
      currency: "USD",
      estimatedDurationMinutes: 60,
      isActive: true,
      deletedAt: null,
    },
    categoryCount: 0,
    requestCount: 0,
    workOrderCount: 0,
  };
  const state = { ...defaults, ...overrides };
  const prisma = {
    serviceCategory: {
      async findFirst(args) {
        calls.categoryFindFirst = args;
        if (Object.hasOwn(state, "categoryFindFirst")) {
          return typeof state.categoryFindFirst === "function"
            ? state.categoryFindFirst(args)
            : state.categoryFindFirst;
        }
        return args.where.id === "missing" || args.where.id?.not ? null : state.category;
      },
      async findMany(args) {
        calls.categoryFindMany = args;
        return state.categories ?? [state.category];
      },
      async count(args) {
        calls.categoryListCount = args;
        return state.categoryListTotal ?? 1;
      },
      async create(args) {
        calls.categoryCreate = args;
        if (state.createCategoryError) throw state.createCategoryError;
        return { ...state.category, ...args.data };
      },
      async update(args) {
        calls.categoryUpdate = args;
        return { ...state.category, ...args.data };
      },
    },
    service: {
      async findFirst(args) {
        calls.serviceFindFirst = args;
        if (state.serviceFindFirst !== undefined) return state.serviceFindFirst;
        return args.where.id === "missing" || args.where.id?.not ? null : state.service;
      },
      async findMany(args) {
        calls.serviceFindMany = args;
        return state.services ?? [state.service];
      },
      async count(args) {
        calls.serviceCount = args;
        if (args.where.categoryId) return state.categoryCount;
        return state.serviceListTotal ?? 1;
      },
      async create(args) {
        calls.serviceCreate = args;
        if (state.createServiceError) throw state.createServiceError;
        return { ...state.service, ...args.data };
      },
      async update(args) {
        calls.serviceUpdate = args;
        return { ...state.service, ...args.data };
      },
      async updateMany(args) {
        calls.serviceUpdateMany = args;
        return { count: state.updateCount ?? 1 };
      },
    },
    serviceRequest: {
      async count(args) {
        calls.requestCount = args;
        return state.requestCount;
      },
    },
    workOrder: {
      async count(args) {
        calls.workOrderCount = args;
        return state.workOrderCount;
      },
    },
    async $transaction(callback, options) {
      calls.transactionOptions = options;
      return callback(prisma);
    },
  };
  return {
    calls,
    service: createServiceManagementService({
      getPrismaClient: () => prisma,
      cache: createNoopCacheStore(),
    }),
  };
}

test("category create validates strict input and generates a slug", async () => {
  const { service, calls } = createHarness({ categoryFindFirst: null });
  const input = createCategorySchema.parse({ name: "Home Cleaning", description: "House care" });
  await service.createCategory(input);
  assert.equal(calls.categoryCreate.data.slug, "home-cleaning");
  assert.equal(calls.categoryCreate.data.description, "House care");
  assert.equal(createCategorySchema.safeParse({ name: "x", role: "ADMIN" }).success, false);
});

test("duplicate category names are rejected", async () => {
  const { service } = createHarness();
  await assert.rejects(
    service.createCategory({
      name: "Cleaning",
      slug: "cleaning",
      description: undefined,
      isActive: undefined,
    }),
    (error) => error instanceof AppError && error.statusCode === 409,
  );
});

test("category update changes only submitted safe category fields", async () => {
  const categoryState = { id: categoryId, name: "Cleaning", slug: "cleaning" };
  let categoryLookupCount = 0;
  const harness = createHarness({
    categoryFindFirst: () => {
      categoryLookupCount += 1;
      return categoryLookupCount === 1 ? categoryState : null;
    },
  });
  await harness.service.updateCategory(categoryId, { description: "Updated" });
  assert.deepEqual(harness.calls.categoryUpdate.data, { description: "Updated" });
});

test("referenced category deletion is rejected and preserves the relationship", async () => {
  const { service, calls } = createHarness({ categoryCount: 1 });
  await assert.rejects(
    service.deleteCategory(categoryId),
    (error) => error instanceof AppError && error.code === "CATEGORY_IN_USE",
  );
  assert.equal(calls.categoryUpdate, undefined);
  assert.equal(calls.transactionOptions.isolationLevel, "Serializable");
});

test("unused category deletion is a soft delete", async () => {
  const { service, calls } = createHarness({ categoryCount: 0 });
  await service.deleteCategory(categoryId);
  assert.equal(calls.categoryUpdate.data.isActive, false);
  assert.ok(calls.categoryUpdate.data.deletedAt instanceof Date);
});

test("service creation rejects invalid prices and category references", async () => {
  const good = {
    categoryId,
    name: "Home Cleaning",
    basePrice: "75.25",
    estimatedDurationMinutes: 60,
  };
  assert.equal(createServiceSchema.safeParse({ ...good, basePrice: "-1.00" }).success, false);
  assert.equal(createServiceSchema.safeParse({ ...good, basePrice: 75.25 }).success, false);
  assert.equal(
    createServiceSchema.safeParse({ ...good, basePrice: "10000000000.00" }).success,
    false,
  );
  const { service } = createHarness({ categoryFindFirst: null });
  await assert.rejects(
    service.createService({ ...good, currency: "USD" }),
    (error) => error instanceof AppError && error.code === "INVALID_CATEGORY",
  );
});

test("service creation persists exact Decimal pricing, not a JavaScript number", async () => {
  const { service, calls } = createHarness({ serviceFindFirst: null });
  await service.createService({
    categoryId,
    name: "Home Cleaning",
    basePrice: "1234567.89",
    currency: "USD",
    estimatedDurationMinutes: 75,
  });
  assert.equal(calls.serviceCreate.data.basePrice.toString(), "1234567.89");
  assert.equal(calls.serviceCreate.data.slug, "cleaning-home-cleaning");
  assert.equal(calls.transactionOptions.isolationLevel, "Serializable");
});

test("service updates preserve snapshots and block moving historically used services", async () => {
  const { service, calls } = createHarness({ requestCount: 1 });
  await assert.rejects(
    service.updateService(serviceId, { categoryId: "11f6b5fc-9e5c-4ddd-9ed1-49e1ca8d8a29" }),
    (error) => error instanceof AppError && error.code === "SERVICE_HISTORY_EXISTS",
  );
  assert.equal(calls.serviceUpdate, undefined);
  assert.deepEqual(calls.requestCount.where, { serviceId });
  assert.deepEqual(calls.workOrderCount.where, { serviceId });
});

test("service updates reject a missing category reference", async () => {
  const { service } = createHarness({ categoryFindFirst: null });
  await assert.rejects(
    service.updateService(serviceId, { categoryId: "11f6b5fc-9e5c-4ddd-9ed1-49e1ca8d8a29" }),
    (error) => error instanceof AppError && error.code === "INVALID_CATEGORY",
  );
});

test("service price updates pass Prisma Decimal and status updates toggle visibility", async () => {
  const { service, calls } = createHarness();
  await service.updateService(serviceId, { basePrice: "0.10" });
  assert.equal(calls.serviceUpdate.data.basePrice.toFixed(2), "0.10");
  await service.updateServiceStatus(serviceId, false);
  assert.deepEqual(calls.serviceUpdateMany.data, { isActive: false });
  assert.deepEqual(calls.serviceUpdateMany.where, { id: serviceId, deletedAt: null });
  await service.updateServiceStatus(serviceId, true);
  assert.deepEqual(calls.serviceUpdateMany.data, { isActive: true });
});

test("service deletion only soft-deletes and preserves references", async () => {
  const { service, calls } = createHarness();
  await service.deleteService(serviceId);
  assert.deepEqual(calls.serviceUpdateMany.where, { id: serviceId, deletedAt: null });
  assert.equal(calls.serviceUpdateMany.data.isActive, false);
  assert.ok(calls.serviceUpdateMany.data.deletedAt instanceof Date);
});

test("discovery filters inactive and deleted services and exposes only public fields", async () => {
  const { service, calls } = createHarness();
  await service.getDiscoveryService(serviceId);
  assert.deepEqual(calls.serviceFindFirst.where, {
    id: serviceId,
    isActive: true,
    deletedAt: null,
    category: { is: { isActive: true, deletedAt: null } },
  });
  assert.equal(calls.serviceFindFirst.select.isActive, undefined);
  assert.equal(calls.serviceFindFirst.select.deletedAt, undefined);
  assert.equal(calls.serviceFindFirst.select.categoryId, undefined);
  assert.deepEqual(calls.serviceFindFirst.select.category.select, {
    id: true,
    name: true,
    slug: true,
    description: true,
  });

  const hidden = createHarness({ serviceFindFirst: null });
  await assert.rejects(
    hidden.service.getDiscoveryService(serviceId),
    (error) => error instanceof AppError && error.statusCode === 404,
  );
});

test("discovery search, category filter, pagination, and sort use validated allowlists", async () => {
  const { service, calls } = createHarness();
  const query = discoveryServiceQuerySchema.parse({
    page: "2",
    pageSize: "5",
    categoryId,
    search: "clean",
    sortBy: "price",
    sortOrder: "desc",
  });
  const result = await service.listDiscoveryServices(query);
  assert.equal(result.page, 2);
  assert.equal(result.pageSize, 5);
  assert.equal(calls.serviceFindMany.skip, 5);
  assert.equal(calls.serviceFindMany.take, 5);
  assert.deepEqual(calls.serviceFindMany.orderBy, { basePrice: "desc" });
  assert.equal(calls.serviceFindMany.where.categoryId, categoryId);
  assert.equal(calls.serviceFindMany.where.isActive, true);
  assert.equal(calls.serviceFindMany.where.deletedAt, null);
  assert.ok(calls.serviceFindMany.where.OR.length === 3);
});

test("admin pagination and sorting validate allowlists", () => {
  const categories = adminCategoryListQuerySchema.parse({ sortBy: "createdAt", sortOrder: "desc" });
  assert.equal(categories.sortBy, "createdAt");
  assert.equal(adminServiceListQuerySchema.safeParse({ sortBy: "passwordHash" }).success, false);
  assert.equal(serviceIdParamsSchema.safeParse({ serviceId: "bad" }).success, false);
  assert.equal(updateServiceSchema.safeParse({ status: "ACTIVE" }).success, false);
});

test("admin authorization allows only ADMIN while discovery has no role middleware", () => {
  const authorizeAdmin = authorizeRoles("ADMIN");
  const check = (role) => {
    let error;
    authorizeAdmin({ authenticatedUser: { id: "admin-id", role } }, {}, (nextError) => {
      error = nextError;
    });
    return error;
  };
  assert.equal(check("ADMIN"), undefined);
  assert.equal(check("CUSTOMER").statusCode, 403);
  assert.equal(check("TECHNICIAN").statusCode, 403);
});
