import assert from "node:assert/strict";
import { createServer } from "node:http";
import { test } from "node:test";
import { Prisma } from "@prisma/client";
import express from "express";
import { errorHandler } from "../dist/middleware/error-handler.js";
import { createAdminAuditRoutes } from "../dist/modules/audit/admin-audit.routes.js";
import {
  adminAuditLogListQuerySchema,
  auditLogIdParamsSchema,
} from "../dist/modules/audit/audit.schemas.js";
import { createAuditService } from "../dist/modules/audit/audit.service.js";
import { AppError } from "../dist/shared/errors/app-error.js";

const adminId = "a5be1055-e760-4074-8d52-ea66bc57e702";
const customerId = "b604f2ef-4f82-4e68-86a2-961e99dcf144";
const technicianId = "c715f3f0-5a93-4f79-97b3-072f00edf255";
const auditLogId1 = "e4a7e650-d6f1-4dda-bec1-b420b38c1401";
const auditLogId2 = "e4a7e650-d6f1-4dda-bec1-b420b38c1402";
const auditLogId3 = "e4a7e650-d6f1-4dda-bec1-b420b38c1403";
const missingAuditLogId = "e4a7e650-d6f1-4dda-bec1-b420b38c1499";

function filterLogs(logs, where = {}) {
  return logs.filter((item) => {
    if (where.actorId !== undefined && item.actorId !== where.actorId) return false;
    if (where.entityType !== undefined && item.entityType !== where.entityType) return false;
    if (where.entityId !== undefined && item.entityId !== where.entityId) return false;
    if (where.action?.contains) {
      if (!item.action.toLowerCase().includes(where.action.contains.toLowerCase())) return false;
    }
    if (where.createdAt?.gte && item.createdAt < where.createdAt.gte) return false;
    if (where.createdAt?.lte && item.createdAt > where.createdAt.lte) return false;
    return true;
  });
}

function sortLogs(logs, orderBy = []) {
  const rules = Array.isArray(orderBy) ? orderBy : [orderBy];
  return [...logs].sort((left, right) => {
    for (const rule of rules) {
      const [[field, direction]] = Object.entries(rule);
      const a = left[field];
      const b = right[field];
      const cmp =
        a instanceof Date && b instanceof Date
          ? a.getTime() - b.getTime()
          : a < b
            ? -1
            : a > b
              ? 1
              : 0;
      if (cmp !== 0) return direction === "desc" ? -cmp : cmp;
    }
    return 0;
  });
}

function createHarness(initialLogs = []) {
  const state = {
    logs: structuredClone(initialLogs),
    createdInputs: [],
    lastQuery: null,
  };
  const prisma = {
    auditLog: {
      async create(args) {
        state.createdInputs.push(args.data);
        const created = {
          id: auditLogId1,
          ...args.data,
          createdAt: new Date("2026-01-01T00:00:00.000Z"),
        };
        state.logs.push(created);
        return created;
      },
      async findMany(args) {
        state.lastQuery = args;
        const filtered = sortLogs(filterLogs(state.logs, args.where), args.orderBy);
        return filtered.slice(args.skip ?? 0, (args.skip ?? 0) + (args.take ?? 20));
      },
      async count(args) {
        return filterLogs(state.logs, args.where).length;
      },
      async findUnique(args) {
        return state.logs.find((item) => item.id === args.where.id) ?? null;
      },
    },
  };

  return { service: createAuditService({ getPrismaClient: () => prisma }), state };
}

function seedLogs() {
  return [
    {
      id: auditLogId1,
      actorId: adminId,
      action: "USER_LOGIN",
      entityType: "User",
      entityId: adminId,
      metadata: { email: "admin@fieldora.com", password: "leaked-value" },
      requestId: "req-1",
      ipAddress: "127.0.0.1",
      createdAt: new Date("2026-01-01T10:00:00.000Z"),
    },
    {
      id: auditLogId2,
      actorId: customerId,
      action: "ADDRESS_CREATE",
      entityType: "Address",
      entityId: "addr-1",
      metadata: { city: "Dhaka", apiKey: "secret-key" },
      requestId: "req-2",
      ipAddress: "127.0.0.2",
      createdAt: new Date("2026-01-02T10:00:00.000Z"),
    },
    {
      id: auditLogId3,
      actorId: adminId,
      action: "USER_STATUS_UPDATE",
      entityType: "User",
      entityId: technicianId,
      metadata: null,
      requestId: "req-3",
      ipAddress: "127.0.0.1",
      createdAt: new Date("2026-01-02T10:00:00.000Z"),
    },
  ];
}

async function withAuditServer(service, role, callback) {
  const testApp = express();
  const authenticateMiddleware = (request, _response, next) => {
    if (!role) {
      next(new AppError("Authentication required.", 401, "AUTHENTICATION_REQUIRED"));
      return;
    }
    request.authenticatedUser = {
      id: role === "ADMIN" ? adminId : role === "CUSTOMER" ? customerId : technicianId,
      email: "test@fieldora.local",
      role,
    };
    next();
  };

  testApp.use("/api/v1/admin", createAdminAuditRoutes({ authenticateMiddleware, service }));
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

test("audit service redacts sensitive metadata fields and handles null metadata with DbNull", async () => {
  const { service, state } = createHarness();
  await service.log({
    actorId: adminId,
    action: "USER_LOGIN",
    entityType: "User",
    entityId: adminId,
    metadata: {
      email: "admin@fieldora.com",
      password: "secretpassword123",
      authToken: "bearer-token-xyz",
      nested: { secretKey: "my-api-secret", safe: true },
      items: [{ cardNumber: "4111", note: "ok" }],
    },
  });
  await service.log({
    actorId: adminId,
    action: "LOGOUT",
    entityType: "User",
    entityId: adminId,
    metadata: undefined,
  });

  assert.equal(state.createdInputs[0].metadata.password, "[REDACTED]");
  assert.equal(state.createdInputs[0].metadata.authToken, "[REDACTED]");
  assert.equal(state.createdInputs[0].metadata.nested.secretKey, "[REDACTED]");
  assert.equal(state.createdInputs[0].metadata.nested.safe, true);
  assert.equal(state.createdInputs[0].metadata.items[0].cardNumber, "[REDACTED]");
  assert.equal(state.createdInputs[0].metadata.items[0].note, "ok");
  assert.equal(state.createdInputs[1].metadata, Prisma.DbNull);

  const logs = await service.list({
    page: 1,
    pageSize: 10,
    sortBy: "createdAt",
    sortOrder: "desc",
  });
  assert.equal(logs.items.length, 2);
  assert.equal(logs.items[0].metadata.email, "admin@fieldora.com");
  assert.equal(logs.items[0].metadata.password, "[REDACTED]");
});

test("audit service persistence failures do not throw", async () => {
  const service = createAuditService({
    getPrismaClient: () => ({
      auditLog: {
        async create() {
          throw new Error("database unavailable");
        },
        async findMany() {
          return [];
        },
        async count() {
          return 0;
        },
        async findUnique() {
          return null;
        },
      },
    }),
  });

  await assert.doesNotReject(() =>
    service.log({
      actorId: adminId,
      action: "USER_LOGIN",
      entityType: "User",
    }),
  );
});

test("audit service supports filtering, pagination, sorting, and date ranges", async () => {
  const { service, state } = createHarness(seedLogs());

  const filtered = await service.list({
    page: 1,
    pageSize: 10,
    actorId: adminId,
    action: "user_",
    entityType: "User",
    entityId: technicianId,
    sortBy: "createdAt",
    sortOrder: "desc",
  });
  assert.equal(filtered.totalItems, 1);
  assert.equal(filtered.items[0].id, auditLogId3);

  const ascending = await service.list({
    page: 1,
    pageSize: 2,
    sortBy: "createdAt",
    sortOrder: "asc",
  });
  assert.equal(ascending.totalItems, 3);
  assert.deepEqual(
    ascending.items.map((item) => item.id),
    [auditLogId1, auditLogId2],
  );
  assert.deepEqual(state.lastQuery.orderBy, [{ createdAt: "asc" }, { id: "asc" }]);

  const secondPage = await service.list({
    page: 2,
    pageSize: 2,
    sortBy: "createdAt",
    sortOrder: "desc",
  });
  assert.equal(secondPage.totalItems, 3);
  assert.deepEqual(
    secondPage.items.map((item) => item.id),
    [auditLogId1],
  );

  const ranged = await service.list({
    page: 1,
    pageSize: 10,
    startDate: "2026-01-02T00:00:00.000Z",
    endDate: "2026-01-02T23:59:59.999Z",
    sortBy: "createdAt",
    sortOrder: "desc",
  });
  assert.equal(ranged.totalItems, 2);
  assert.deepEqual(
    ranged.items.map((item) => item.id),
    [auditLogId2, auditLogId3],
  );
});

test("audit service retrieves records by ID and throws 404 when missing", async () => {
  const { service } = createHarness(seedLogs());

  const found = await service.getById(auditLogId2);
  assert.equal(found.id, auditLogId2);
  assert.equal(found.metadata.city, "Dhaka");
  assert.equal(found.metadata.apiKey, "[REDACTED]");

  await assert.rejects(
    () => service.getById(missingAuditLogId),
    (error) =>
      error instanceof AppError && error.statusCode === 404 && error.code === "AUDIT_LOG_NOT_FOUND",
  );
});

test("audit schemas validate query parameters and reject invalid ranges or unknown keys", () => {
  const valid = adminAuditLogListQuerySchema.parse({
    page: "2",
    pageSize: "50",
    actorId: adminId,
    action: "  USER_LOGIN  ",
    startDate: "2026-01-01T00:00:00.000Z",
    endDate: "2026-01-02T00:00:00.000Z",
  });
  assert.equal(valid.page, 2);
  assert.equal(valid.pageSize, 50);
  assert.equal(valid.action, "USER_LOGIN");
  assert.equal(valid.sortBy, "createdAt");
  assert.equal(valid.sortOrder, "desc");

  assert.equal(adminAuditLogListQuerySchema.safeParse({ page: "0" }).success, false);
  assert.equal(adminAuditLogListQuerySchema.safeParse({ pageSize: "101" }).success, false);
  assert.equal(adminAuditLogListQuerySchema.safeParse({ actorId: "not-a-uuid" }).success, false);
  assert.equal(adminAuditLogListQuerySchema.safeParse({ startDate: "2026-01-01" }).success, false);
  assert.equal(
    adminAuditLogListQuerySchema.safeParse({
      startDate: "2026-01-03T00:00:00.000Z",
      endDate: "2026-01-02T00:00:00.000Z",
    }).success,
    false,
  );
  assert.equal(adminAuditLogListQuerySchema.safeParse({ sortBy: "action" }).success, false);
  assert.equal(adminAuditLogListQuerySchema.safeParse({ sortOrder: "sideways" }).success, false);
  assert.equal(adminAuditLogListQuerySchema.safeParse({ unknown: "x" }).success, false);
  assert.equal(auditLogIdParamsSchema.safeParse({ auditLogId: "bad-id" }).success, false);
});

test("audit log HTTP routes enforce ADMIN-only access and handle list, detail, 400, and 404", async () => {
  const { service } = createHarness(seedLogs());

  for (const [role, expectedStatus] of [
    [null, 401],
    ["CUSTOMER", 403],
    ["TECHNICIAN", 403],
  ]) {
    await withAuditServer(service, role, async (origin) => {
      const listResponse = await fetch(`${origin}/api/v1/admin/audit-logs`);
      assert.equal(listResponse.status, expectedStatus);
      const itemResponse = await fetch(`${origin}/api/v1/admin/audit-logs/${auditLogId1}`);
      assert.equal(itemResponse.status, expectedStatus);
    });
  }

  await withAuditServer(service, "ADMIN", async (origin) => {
    const listResponse = await fetch(
      `${origin}/api/v1/admin/audit-logs?page=1&pageSize=2&sortBy=createdAt&sortOrder=asc`,
    );
    assert.equal(listResponse.status, 200);
    const listBody = await listResponse.json();
    assert.equal(listBody.success, true);
    assert.equal(listBody.data.items.length, 2);
    assert.deepEqual(listBody.data.pagination, {
      page: 1,
      pageSize: 2,
      totalItems: 3,
      totalPages: 2,
    });
    assert.equal(listBody.data.items[0].metadata.password, "[REDACTED]");

    const invalidQueryResponse = await fetch(
      `${origin}/api/v1/admin/audit-logs?startDate=2026-01-05T00:00:00.000Z&endDate=2026-01-01T00:00:00.000Z`,
    );
    assert.equal(invalidQueryResponse.status, 400);
    assert.equal((await invalidQueryResponse.json()).success, false);

    const detailResponse = await fetch(`${origin}/api/v1/admin/audit-logs/${auditLogId1}`);
    assert.equal(detailResponse.status, 200);
    const detailBody = await detailResponse.json();
    assert.equal(detailBody.success, true);
    assert.equal(detailBody.data.id, auditLogId1);
    assert.equal(detailBody.data.metadata.password, "[REDACTED]");

    const invalidIdResponse = await fetch(`${origin}/api/v1/admin/audit-logs/not-a-uuid`);
    assert.equal(invalidIdResponse.status, 400);

    const missingResponse = await fetch(`${origin}/api/v1/admin/audit-logs/${missingAuditLogId}`);
    assert.equal(missingResponse.status, 404);
    const missingBody = await missingResponse.json();
    assert.equal(missingBody.success, false);
    assert.equal(missingBody.errors[0].code, "AUDIT_LOG_NOT_FOUND");
  });
});
