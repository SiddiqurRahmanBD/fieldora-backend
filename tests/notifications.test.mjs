import assert from "node:assert/strict";
import { createServer } from "node:http";
import { test } from "node:test";
import { Prisma } from "@prisma/client";
import express from "express";
import { errorHandler } from "../dist/middleware/error-handler.js";
import { createAdminNotificationRoutes } from "../dist/modules/notifications/admin-notification.routes.js";
import { createNotificationRoutes } from "../dist/modules/notifications/notification.routes.js";
import {
  adminNotificationListQuerySchema,
  createAdminNotificationSchema,
  notificationIdParamsSchema,
  notificationListQuerySchema,
} from "../dist/modules/notifications/notification.schemas.js";
import { createNotificationService } from "../dist/modules/notifications/notification.service.js";
import { AppError } from "../dist/shared/errors/app-error.js";

const adminId = "a5be1055-e760-4074-8d52-ea66bc57e701";
const customerId = "b604f2ef-4f82-4e68-86a2-961e99dcf102";
const technicianId = "c715f3f0-5a93-4f79-97b3-072f00edf103";
const notificationId1 = "11111111-1111-4111-8111-111111111111";
const notificationId2 = "22222222-2222-4222-8222-222222222222";
const notificationId3 = "33333333-3333-4333-8333-333333333333";
const missingNotificationId = "99999999-9999-4999-8999-999999999999";

function matchesWhere(item, where = {}) {
  if (where.id !== undefined && item.id !== where.id) return false;
  if (where.userId !== undefined && item.userId !== where.userId) return false;
  if (where.type !== undefined && item.type !== where.type) return false;
  if (where.readAt !== undefined) {
    if (where.readAt === null && item.readAt !== null) return false;
    if (where.readAt && typeof where.readAt === "object" && where.readAt.not === null) {
      if (item.readAt === null) return false;
    }
  }
  if (where.createdAt?.gte && item.createdAt < where.createdAt.gte) return false;
  if (where.createdAt?.lte && item.createdAt > where.createdAt.lte) return false;
  if (where.data?.path?.[0] === "eventKey") {
    if (item.data?.eventKey !== where.data.equals) return false;
  }
  return true;
}

function sortItems(items, orderBy = []) {
  const rules = Array.isArray(orderBy) ? orderBy : [orderBy];
  return [...items].sort((left, right) => {
    for (const rule of rules) {
      const [[field, direction]] = Object.entries(rule);
      const a = left[field];
      const b = right[field];
      if (a === b) continue;
      if (a === null) return direction === "desc" ? 1 : -1;
      if (b === null) return direction === "desc" ? -1 : 1;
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

function createHarness(initialItems = [], options = {}) {
  let seq = 100;
  const state = {
    items: structuredClone(initialItems),
    users: new Map([
      [adminId, { id: adminId, status: "ACTIVE", deletedAt: null }],
      [customerId, { id: customerId, status: "ACTIVE", deletedAt: null }],
      [technicianId, { id: technicianId, status: "ACTIVE", deletedAt: null }],
    ]),
    createdPayloads: [],
  };

  const prisma = {
    user: {
      async findFirst(args) {
        const user = state.users.get(args.where.id);
        if (!user || user.deletedAt !== null) return null;
        return user;
      },
    },
    notification: {
      async create(args) {
        if (options.failCreate) throw new Error("notification storage down");
        state.createdPayloads.push(args.data);
        seq += 1;
        const created = {
          id: `00000000-0000-4000-8000-000000000${seq}`,
          userId: args.data.userId,
          type: args.data.type,
          title: args.data.title,
          body: args.data.body,
          data: args.data.data === Prisma.DbNull ? null : args.data.data,
          readAt: null,
          createdAt: new Date("2026-12-03T10:00:00.000Z"),
        };
        state.items.push(created);
        return created;
      },
      async findFirst(args) {
        return state.items.find((item) => matchesWhere(item, args.where)) ?? null;
      },
      async findUnique(args) {
        return state.items.find((item) => item.id === args.where.id) ?? null;
      },
      async findMany(args) {
        const filtered = sortItems(
          state.items.filter((item) => matchesWhere(item, args.where)),
          args.orderBy,
        );
        return filtered.slice(args.skip ?? 0, (args.skip ?? 0) + (args.take ?? 20));
      },
      async count(args) {
        return state.items.filter((item) => matchesWhere(item, args.where)).length;
      },
      async updateMany(args) {
        let count = 0;
        for (const item of state.items) {
          if (matchesWhere(item, args.where)) {
            if (args.data.readAt !== undefined) item.readAt = args.data.readAt;
            count += 1;
          }
        }
        return { count };
      },
      async deleteMany(args) {
        const before = state.items.length;
        state.items = state.items.filter((item) => !matchesWhere(item, args.where));
        return { count: before - state.items.length };
      },
    },
  };

  return {
    service: createNotificationService({ getPrismaClient: () => prisma }),
    state,
  };
}

function seedNotifications() {
  return [
    {
      id: notificationId1,
      userId: customerId,
      type: "REQUEST",
      title: "Request approved",
      body: "Your service request was approved.",
      data: { eventKey: "REQ:1", secretToken: "should-be-redacted" },
      readAt: null,
      createdAt: new Date("2026-12-01T10:00:00.000Z"),
    },
    {
      id: notificationId2,
      userId: customerId,
      type: "INVOICE",
      title: "Invoice ready",
      body: "Your invoice is ready.",
      data: null,
      readAt: new Date("2026-12-02T12:00:00.000Z"),
      createdAt: new Date("2026-12-02T10:00:00.000Z"),
    },
    {
      id: notificationId3,
      userId: technicianId,
      type: "ASSIGNMENT",
      title: "New assignment",
      body: "You have been assigned to a work order.",
      data: { eventKey: "ASN:1" },
      readAt: null,
      createdAt: new Date("2026-12-02T11:00:00.000Z"),
    },
  ];
}

async function withNotificationServer(service, role, callback) {
  const testApp = express();
  testApp.use(express.json());
  const authenticateMiddleware = (request, _response, next) => {
    if (!role) {
      next(new AppError("Authentication required.", 401, "AUTHENTICATION_REQUIRED"));
      return;
    }
    request.authenticatedUser = {
      id: role === "ADMIN" ? adminId : role === "CUSTOMER" ? customerId : technicianId,
      email: "user@fieldora.local",
      role,
    };
    next();
  };

  testApp.use(
    "/api/v1/notifications",
    createNotificationRoutes({ authenticateMiddleware, service }),
  );
  testApp.use("/api/v1/admin", createAdminNotificationRoutes({ authenticateMiddleware, service }));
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

test("notification service prevents duplicates, sanitizes data, uses DbNull, and never throws on notify failure", async () => {
  const { service, state } = createHarness();
  const first = await service.notify({
    userId: customerId,
    type: "PAYMENT",
    title: "Payment succeeded",
    body: "Paid.",
    eventKey: "PAY:1",
    data: { amount: "50.00", apiSecret: "top-secret" },
  });
  const duplicate = await service.notify({
    userId: customerId,
    type: "PAYMENT",
    title: "Payment succeeded",
    body: "Paid again.",
    eventKey: "PAY:1",
  });
  const nullData = await service.notify({
    userId: customerId,
    type: "SYSTEM",
    title: "System update",
    body: "Maintenance completed.",
    data: null,
  });

  assert.equal(first, true);
  assert.equal(duplicate, false);
  assert.equal(nullData, true);
  assert.equal(state.createdPayloads.length, 2);
  assert.equal(state.createdPayloads[0].data.apiSecret, "[REDACTED]");
  assert.equal(state.createdPayloads[0].data.eventKey, "PAY:1");
  assert.equal(state.createdPayloads[1].data, Prisma.DbNull);

  const failing = createHarness([], { failCreate: true });
  const result = await failing.service.notify({
    userId: customerId,
    type: "SYSTEM",
    title: "Test",
    body: "Should not throw.",
  });
  assert.equal(result, false);
});

test("notification service enforces ownership isolation, read state, mark-all-read, and deletion", async () => {
  const { service } = createHarness(seedNotifications());

  const customerList = await service.listMine(customerId, {
    page: 1,
    pageSize: 10,
    sortBy: "createdAt",
    sortOrder: "desc",
  });
  assert.equal(customerList.totalItems, 2);
  assert.deepEqual(
    customerList.items.map((item) => item.id),
    [notificationId2, notificationId1],
  );
  assert.equal(customerList.items[1].data.secretToken, "[REDACTED]");

  const unreadOnly = await service.listMine(customerId, {
    page: 1,
    pageSize: 10,
    isRead: false,
    sortBy: "createdAt",
    sortOrder: "asc",
  });
  assert.equal(unreadOnly.totalItems, 1);
  assert.equal(unreadOnly.items[0].id, notificationId1);

  // Customer cannot read, mark read, or delete technician's notification.
  for (const action of [
    () => service.getMine(customerId, notificationId3),
    () => service.markRead(customerId, notificationId3),
    () => service.deleteMine(customerId, notificationId3),
  ]) {
    await assert.rejects(
      action,
      (error) =>
        error instanceof AppError &&
        error.statusCode === 404 &&
        error.code === "NOTIFICATION_NOT_FOUND",
    );
  }

  // Idempotent markRead preserves original readAt timestamp.
  const originalReadAt = (await service.getMine(customerId, notificationId2)).readAt;
  const markedAgain = await service.markRead(customerId, notificationId2);
  assert.equal(markedAgain.readAt.getTime(), originalReadAt.getTime());

  const markAllResult = await service.markAllRead(customerId);
  assert.equal(markAllResult.updatedCount, 1);
  assert.equal((await service.markAllRead(customerId)).updatedCount, 0);

  const deleted = await service.deleteMine(customerId, notificationId1);
  assert.deepEqual(deleted, { id: notificationId1 });
});

test("notification schemas validate query filters, date ranges, and admin create bodies", () => {
  const parsed = notificationListQuerySchema.parse({
    page: "1",
    pageSize: "50",
    type: "PAYMENT",
    isRead: "false",
    sortBy: "readAt",
    sortOrder: "asc",
  });
  assert.equal(parsed.isRead, false);
  assert.equal(parsed.sortBy, "readAt");
  assert.equal(notificationListQuerySchema.safeParse({ page: "0" }).success, false);
  assert.equal(notificationListQuerySchema.safeParse({ isRead: "yes" }).success, false);
  assert.equal(notificationListQuerySchema.safeParse({ extra: "bad" }).success, false);
  assert.equal(
    adminNotificationListQuerySchema.safeParse({
      startDate: "2026-12-10T00:00:00.000Z",
      endDate: "2026-12-01T00:00:00.000Z",
    }).success,
    false,
  );
  assert.equal(notificationIdParamsSchema.safeParse({ notificationId: "bad" }).success, false);
  const created = createAdminNotificationSchema.parse({
    userId: customerId,
    title: " Notice ",
    body: " Hello ",
  });
  assert.equal(created.type, "SYSTEM");
  assert.equal(created.title, "Notice");
  assert.equal(created.body, "Hello");
});

test("notification HTTP routes enforce RBAC, ownership, pagination, mark-read, delete, and admin CRUD", async () => {
  const { service } = createHarness(seedNotifications());

  await withNotificationServer(service, null, async (origin) => {
    assert.equal((await fetch(`${origin}/api/v1/notifications`)).status, 401);
    assert.equal((await fetch(`${origin}/api/v1/admin/notifications`)).status, 401);
  });

  await withNotificationServer(service, "TECHNICIAN", async (origin) => {
    const mine = await fetch(`${origin}/api/v1/notifications`);
    assert.equal(mine.status, 200);
    const body = await mine.json();
    assert.equal(body.data.items.length, 1);
    assert.equal(body.data.items[0].id, notificationId3);

    // Cross-user access denied with 404.
    assert.equal((await fetch(`${origin}/api/v1/notifications/${notificationId1}`)).status, 404);
    assert.equal((await fetch(`${origin}/api/v1/admin/notifications`)).status, 403);
  });

  await withNotificationServer(service, "CUSTOMER", async (origin) => {
    assert.equal((await fetch(`${origin}/api/v1/admin/notifications`)).status, 403);
    const readAll = await fetch(`${origin}/api/v1/notifications/read-all`, { method: "PATCH" });
    assert.equal(readAll.status, 200);
    assert.equal((await readAll.json()).data.updatedCount, 1);
    assert.equal(
      (await fetch(`${origin}/api/v1/notifications/${notificationId1}/read`, { method: "PATCH" }))
        .status,
      200,
    );
    assert.equal(
      (await fetch(`${origin}/api/v1/notifications/${notificationId1}`, { method: "DELETE" }))
        .status,
      200,
    );
    assert.equal(
      (await fetch(`${origin}/api/v1/notifications/${missingNotificationId}`)).status,
      404,
    );
  });

  await withNotificationServer(service, "ADMIN", async (origin) => {
    const adminList = await fetch(
      `${origin}/api/v1/admin/notifications?startDate=2026-12-02T00:00:00.000Z&endDate=2026-12-02T23:59:59.999Z`,
    );
    assert.equal(adminList.status, 200);
    assert.equal((await adminList.json()).data.items.length, 2);

    const invalidDate = await fetch(
      `${origin}/api/v1/admin/notifications?startDate=2026-12-10T00:00:00.000Z&endDate=2026-12-01T00:00:00.000Z`,
    );
    assert.equal(invalidDate.status, 400);

    const createRes = await fetch(`${origin}/api/v1/admin/notifications`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        userId: customerId,
        type: "SYSTEM",
        title: "Scheduled maintenance",
        body: "System update tonight.",
        eventKey: "SYS:MAINT:1",
      }),
    });
    assert.equal(createRes.status, 201);
    const createdId = (await createRes.json()).data.id;

    // Duplicate eventKey rejected with 409.
    const dupRes = await fetch(`${origin}/api/v1/admin/notifications`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        userId: customerId,
        type: "SYSTEM",
        title: "Duplicate",
        body: "Duplicate.",
        eventKey: "SYS:MAINT:1",
      }),
    });
    assert.equal(dupRes.status, 409);

    assert.equal(
      (
        await fetch(`${origin}/api/v1/admin/notifications`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            userId: missingNotificationId,
            title: "Missing user",
            body: "No recipient.",
          }),
        })
      ).status,
      404,
    );

    assert.equal((await fetch(`${origin}/api/v1/admin/notifications/${createdId}`)).status, 200);
    assert.equal(
      (await fetch(`${origin}/api/v1/admin/notifications/${createdId}`, { method: "DELETE" }))
        .status,
      200,
    );
  });
});
