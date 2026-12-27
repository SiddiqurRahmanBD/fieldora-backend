import assert from "node:assert/strict";
import { createServer } from "node:http";
import { test } from "node:test";
import { Prisma } from "@prisma/client";
import express from "express";
import { errorHandler } from "../dist/middleware/error-handler.js";
import { createAdminReportRoutes } from "../dist/modules/reports/admin-report.routes.js";
import { createCustomerReportRoutes } from "../dist/modules/reports/customer-report.routes.js";
import {
  dateRangeQuerySchema,
  paginatedDateRangeQuerySchema,
  revenueReportQuerySchema,
} from "../dist/modules/reports/report.schemas.js";
import { createReportService } from "../dist/modules/reports/report.service.js";
import { createTechnicianReportRoutes } from "../dist/modules/reports/technician-report.routes.js";
import { AppError } from "../dist/shared/errors/app-error.js";

const adminUserId = "a5be1055-e760-4074-8d52-ea66bc57e701";
const customerUserId = "b604f2ef-4f82-4e68-86a2-961e99dcf102";
const customerProfileId = "c715f3f0-5a93-4f79-97b3-072f00edf103";
const techUserId = "d826f4f1-6b04-4f80-a8c4-183f00edf104";
const techProfileId = "e937f5f2-7c15-4f91-b9d5-294f00edf105";
const serviceId1 = "11111111-1111-4111-8111-111111111111";
const serviceId2 = "22222222-2222-4222-8222-222222222222";

function createMockPrisma(overrides = {}) {
  const prisma = {
    customerProfile: {
      async count() {
        return 0;
      },
      async findUnique() {
        return { id: customerProfileId };
      },
      async findMany() {
        return [];
      },
    },
    technicianProfile: {
      async count() {
        return 0;
      },
      async findUnique() {
        return { id: techProfileId, isAvailable: true };
      },
      async findMany() {
        return [];
      },
    },
    service: {
      async findMany() {
        return [];
      },
    },
    serviceRequest: {
      async groupBy() {
        return [];
      },
      async findMany() {
        return [];
      },
    },
    workOrder: {
      async groupBy() {
        return [];
      },
      async findMany() {
        return [];
      },
    },
    assignment: {
      async groupBy() {
        return [];
      },
    },
    appointment: {
      async count() {
        return 0;
      },
      async groupBy() {
        return [];
      },
      async findMany() {
        return [];
      },
    },
    invoice: {
      async groupBy() {
        return [];
      },
    },
    payment: {
      async groupBy() {
        return [];
      },
      async findMany() {
        return [];
      },
    },
    review: {
      async aggregate() {
        return { _avg: { rating: null }, _count: { _all: 0 } };
      },
      async groupBy() {
        return [];
      },
      async count() {
        return 0;
      },
    },
    ...overrides,
  };
  return prisma;
}

async function withReportServer(service, role, callback) {
  const testApp = express();
  const authenticateMiddleware = (request, _response, next) => {
    if (!role) {
      next(new AppError("Authentication required.", 401, "AUTHENTICATION_REQUIRED"));
      return;
    }
    request.authenticatedUser = {
      id: role === "ADMIN" ? adminUserId : role === "CUSTOMER" ? customerUserId : techUserId,
      email: "user@fieldora.local",
      role,
    };
    next();
  };

  testApp.use("/api/v1/admin", createAdminReportRoutes({ authenticateMiddleware, service }));
  testApp.use("/api/v1/customers", createCustomerReportRoutes({ authenticateMiddleware, service }));
  testApp.use(
    "/api/v1/technicians",
    createTechnicianReportRoutes({ authenticateMiddleware, service }),
  );
  testApp.use(errorHandler);

  const server = createServer(testApp);
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address();
  assert.ok(address && typeof address === "object");
  try {
    await callback(`http://127.0.0.1:${address.port}`);
  } finally {
    await new Promise((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  }
}

test("report schemas validate date ranges, max span, currency, and unknown keys", () => {
  assert.equal(
    dateRangeQuerySchema.safeParse({
      startDate: "2026-01-01T00:00:00.000Z",
      endDate: "2026-06-01T00:00:00.000Z",
    }).success,
    true,
  );
  // endDate before startDate
  assert.equal(
    dateRangeQuerySchema.safeParse({
      startDate: "2026-06-01T00:00:00.000Z",
      endDate: "2026-01-01T00:00:00.000Z",
    }).success,
    false,
  );
  // span > 366 days
  assert.equal(
    dateRangeQuerySchema.safeParse({
      startDate: "2024-01-01T00:00:00.000Z",
      endDate: "2026-01-01T00:00:00.000Z",
    }).success,
    false,
  );
  assert.equal(revenueReportQuerySchema.safeParse({ groupBy: "quarter" }).success, false);
  assert.equal(revenueReportQuerySchema.safeParse({ currency: "US" }).success, false);
  assert.equal(revenueReportQuerySchema.parse({ currency: "usd" }).currency, "USD");
  assert.equal(paginatedDateRangeQuerySchema.safeParse({ pageSize: "200" }).success, false);
  assert.equal(dateRangeQuerySchema.safeParse({ unknown: "1" }).success, false);
});

test("reports handle empty datasets safely", async () => {
  const service = createReportService({ getPrismaClient: () => createMockPrisma() });

  const overview = await service.getAdminOverview({});
  assert.equal(overview.totalCustomers, 0);
  assert.equal(overview.totalTechnicians, 0);
  assert.equal(overview.serviceRequests.total, 0);
  assert.deepEqual(overview.revenueByCurrency, []);

  const revenue = await service.getRevenueAnalytics({ groupBy: "month" });
  assert.deepEqual(revenue.totalsByCurrency, []);
  assert.deepEqual(revenue.series, []);

  const reviews = await service.getReviewAnalytics({});
  assert.equal(reviews.totalReviews, 0);
  assert.equal(reviews.averageRating, null);
  assert.deepEqual(reviews.ratingDistribution, { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 });

  const customerSummary = await service.getCustomerSummary(customerUserId, {});
  assert.equal(customerSummary.reviews.averageRating, null);
  assert.deepEqual(customerSummary.totalPaidByCurrency, []);

  const techSummary = await service.getTechnicianSummary(techUserId, {});
  assert.equal(techSummary.completedWorkOrders, 0);
  assert.equal(techSummary.workload.activeAssignments, 0);
});

test("revenue analytics aggregates only successful Stripe payments per currency", async () => {
  let capturedWhere;
  const prisma = createMockPrisma({
    payment: {
      async groupBy() {
        return [];
      },
      async findMany(args) {
        capturedWhere = args.where;
        return [
          {
            amount: new Prisma.Decimal("100.50"),
            currency: "USD",
            paidAt: new Date("2026-10-05T10:00:00.000Z"),
            createdAt: new Date("2026-10-05T09:00:00.000Z"),
          },
          {
            amount: new Prisma.Decimal("49.50"),
            currency: "USD",
            paidAt: new Date("2026-10-20T10:00:00.000Z"),
            createdAt: new Date("2026-10-20T09:00:00.000Z"),
          },
          {
            amount: new Prisma.Decimal("2000.00"),
            currency: "BDT",
            paidAt: new Date("2026-11-01T10:00:00.000Z"),
            createdAt: new Date("2026-11-01T09:00:00.000Z"),
          },
        ];
      },
    },
  });

  const service = createReportService({ getPrismaClient: () => prisma });
  const result = await service.getRevenueAnalytics({
    groupBy: "month",
    startDate: "2026-10-01T00:00:00.000Z",
    endDate: "2026-12-01T00:00:00.000Z",
  });

  assert.equal(capturedWhere.provider, "STRIPE");
  assert.equal(capturedWhere.status, "SUCCEEDED");
  assert.deepEqual(result.totalsByCurrency, [
    { currency: "BDT", amount: "2000.00", paymentCount: 1 },
    { currency: "USD", amount: "150.00", paymentCount: 2 },
  ]);
  assert.deepEqual(result.series, [
    { period: "2026-10", currency: "USD", amount: "150.00", paymentCount: 2 },
    { period: "2026-11", currency: "BDT", amount: "2000.00", paymentCount: 1 },
  ]);
});

test("review and service analytics aggregate ratings, pagination, and status counts", async () => {
  const prisma = createMockPrisma({
    review: {
      async aggregate() {
        return { _avg: { rating: 4.25 }, _count: { _all: 4 } };
      },
      async groupBy() {
        return [
          { rating: 5, _count: { _all: 2 } },
          { rating: 4, _count: { _all: 1 } },
          { rating: 3, _count: { _all: 1 } },
        ];
      },
      async count() {
        return 3;
      },
    },
    service: {
      async findMany() {
        return [
          { id: serviceId1, name: "AC Repair", slug: "ac-repair" },
          { id: serviceId2, name: "Plumbing", slug: "plumbing" },
        ];
      },
    },
    serviceRequest: {
      async groupBy(args) {
        if (args.by[0] === "status") {
          return [
            { status: "REQUESTED", _count: { _all: 2 } },
            { status: "APPROVED", _count: { _all: 5 } },
          ];
        }
        return [
          { serviceId: serviceId1, _count: { _all: 5 } },
          { serviceId: serviceId2, _count: { _all: 2 } },
        ];
      },
      async findMany() {
        return [];
      },
    },
    workOrder: {
      async groupBy() {
        return [{ serviceId: serviceId1, status: "COMPLETED", _count: { _all: 3 } }];
      },
      async findMany() {
        return [];
      },
    },
  });

  const service = createReportService({ getPrismaClient: () => prisma });
  const reviewStats = await service.getReviewAnalytics({});
  assert.equal(reviewStats.totalReviews, 4);
  assert.equal(reviewStats.publishedReviews, 3);
  assert.equal(reviewStats.unpublishedReviews, 1);
  assert.equal(reviewStats.averageRating, 4.25);
  assert.deepEqual(reviewStats.ratingDistribution, { 1: 0, 2: 0, 3: 1, 4: 1, 5: 2 });

  const serviceStats = await service.getServiceAnalytics({
    page: 1,
    pageSize: 1,
    sortOrder: "desc",
  });
  assert.equal(serviceStats.totalItems, 2);
  assert.equal(serviceStats.items.length, 1);
  assert.equal(serviceStats.items[0].serviceId, serviceId1);
  assert.equal(serviceStats.completedServices, 3);
  assert.equal(serviceStats.statusDistribution.APPROVED, 5);
});

test("report HTTP routes enforce strict RBAC for ADMIN, CUSTOMER, and TECHNICIAN", async () => {
  const service = createReportService({ getPrismaClient: () => createMockPrisma() });

  await withReportServer(service, null, async (origin) => {
    assert.equal((await fetch(`${origin}/api/v1/admin/reports/overview`)).status, 401);
    assert.equal((await fetch(`${origin}/api/v1/customers/me/reports/summary`)).status, 401);
    assert.equal((await fetch(`${origin}/api/v1/technicians/me/reports/summary`)).status, 401);
  });

  await withReportServer(service, "CUSTOMER", async (origin) => {
    assert.equal((await fetch(`${origin}/api/v1/customers/me/reports/summary`)).status, 200);
    assert.equal((await fetch(`${origin}/api/v1/admin/reports/overview`)).status, 403);
    assert.equal((await fetch(`${origin}/api/v1/technicians/me/reports/summary`)).status, 403);
    assert.equal(
      (
        await fetch(
          `${origin}/api/v1/customers/me/reports/summary?startDate=2026-10-01T00:00:00.000Z&endDate=2026-09-01T00:00:00.000Z`,
        )
      ).status,
      400,
    );
  });

  await withReportServer(service, "TECHNICIAN", async (origin) => {
    assert.equal((await fetch(`${origin}/api/v1/technicians/me/reports/summary`)).status, 200);
    assert.equal((await fetch(`${origin}/api/v1/admin/reports/revenue`)).status, 403);
    assert.equal((await fetch(`${origin}/api/v1/customers/me/reports/summary`)).status, 403);
  });

  await withReportServer(service, "ADMIN", async (origin) => {
    for (const path of [
      "/api/v1/admin/reports/overview",
      "/api/v1/admin/reports/revenue?groupBy=month",
      "/api/v1/admin/reports/services?page=1&pageSize=10",
      "/api/v1/admin/reports/technicians?page=1&pageSize=10",
      "/api/v1/admin/reports/customers?groupBy=week",
      "/api/v1/admin/reports/reviews",
      "/api/v1/admin/reports/operations?groupBy=day",
    ]) {
      const response = await fetch(`${origin}${path}`);
      assert.equal(response.status, 200, path);
    }
    assert.equal((await fetch(`${origin}/api/v1/customers/me/reports/summary`)).status, 403);
    assert.equal((await fetch(`${origin}/api/v1/technicians/me/reports/summary`)).status, 403);
  });
});
