import assert from "node:assert/strict";
import { test } from "node:test";
import { createAuthenticationMiddleware } from "../dist/middleware/authenticate.js";
import { authorizeRoles } from "../dist/middleware/authorize.js";
import {
  serviceReportSchema,
  workProgressSchema,
} from "../dist/modules/work-execution/work-execution.schemas.js";
import { createWorkExecutionService } from "../dist/modules/work-execution/work-execution.service.js";
import { AppError } from "../dist/shared/errors/app-error.js";

const workOrderId = "39a1ca34-08f9-492b-bad2-99faecf327dc";
const technicianProfileId = "8e5da13a-42bd-4bea-b15a-f39a9904aa62";
const assignmentId = "e83c89df-8143-451d-aeab-83f880633470";
const appointmentId = "e98e140e-68d9-4648-83c2-e53f5e71fd7f";
const userId = "0c8db858-f250-4b52-afb4-c4c034fa6224";

function createHarness(overrides = {}) {
  const calls = {};
  const state = {
    workOrder: {
      id: workOrderId,
      workOrderNumber: "WO-EXEC-1",
      status: "SCHEDULED",
      deletedAt: null,
      startedAt: null,
      completedAt: null,
      cancelledAt: null,
    },
    assignment: { id: assignmentId, workOrderId, technicianProfileId, status: "ACCEPTED" },
    appointment: {
      id: appointmentId,
      workOrderId,
      assignmentId,
      technicianProfileId,
      status: "SCHEDULED",
    },
    reports: [],
    history: [],
    attachments: [],
    transactionCount: 0,
    ...overrides,
  };
  let transactionQueue = Promise.resolve();

  function workOrderView(args) {
    if (args.where.id && args.where.id !== state.workOrder.id) return null;
    if (args.where.status && args.where.status !== state.workOrder.status) return null;
    if (args.where.deletedAt === null && state.workOrder.deletedAt !== null) return null;
    const relationFilter = args.where.assignments?.some;
    if (relationFilter) {
      if (relationFilter.technicianProfileId !== state.assignment.technicianProfileId) return null;
      if (!relationFilter.status.in.includes(state.assignment.status)) return null;
    }
    const selectedAssignments = args.select.assignments?.where
      ? [state.assignment].filter(
          (item) =>
            item.technicianProfileId === args.select.assignments.where.technicianProfileId &&
            args.select.assignments.where.status.in.includes(item.status),
        )
      : [state.assignment];
    return {
      ...state.workOrder,
      assignments: selectedAssignments,
      appointments: [state.appointment],
      reports: state.reports,
      attachments: state.attachments,
      statusHistory: state.history,
    };
  }

  const prisma = {
    technicianProfile: {
      async findFirst(args) {
        calls.technicianFindFirst = args;
        return args.where.userId === userId ? { id: technicianProfileId } : null;
      },
    },
    workOrder: {
      async findFirst(args) {
        calls.workOrderFindFirst = args;
        return workOrderView(args);
      },
      async findMany(args) {
        calls.workOrderFindMany = args;
        const item = workOrderView(args);
        return item ? [item] : [];
      },
      async count(args) {
        return workOrderView({ ...args, select: {} }) ? 1 : 0;
      },
      async updateMany(args) {
        calls.workOrderUpdateMany = args;
        if (state.workOrder.id !== args.where.id || state.workOrder.status !== args.where.status) {
          return { count: 0 };
        }
        Object.assign(state.workOrder, args.data);
        return { count: 1 };
      },
    },
    appointment: {
      async findFirst(args) {
        calls.appointmentFindFirst = args;
        const item = state.appointment;
        return item.workOrderId === args.where.workOrderId &&
          item.assignmentId === args.where.assignmentId &&
          item.technicianProfileId === args.where.technicianProfileId &&
          args.where.status.in.includes(item.status)
          ? item
          : null;
      },
      async updateMany(args) {
        calls.appointmentUpdateMany = args;
        if (state.failAppointmentUpdate) {
          state.failAppointmentUpdate = false;
          return { count: 0 };
        }
        const allowedStatuses =
          typeof args.where.status === "string" ? [args.where.status] : args.where.status.in;
        if (
          state.appointment.id !== args.where.id ||
          !allowedStatuses.includes(state.appointment.status)
        ) {
          return { count: 0 };
        }
        Object.assign(state.appointment, args.data);
        return { count: 1 };
      },
    },
    assignment: {
      async updateMany(args) {
        calls.assignmentUpdateMany = args;
        if (
          state.assignment.id !== args.where.id ||
          state.assignment.status !== args.where.status
        ) {
          return { count: 0 };
        }
        Object.assign(state.assignment, args.data);
        return { count: 1 };
      },
    },
    serviceReport: {
      async create(args) {
        calls.reportCreate = args;
        const report = { id: `report-${state.reports.length + 1}`, ...args.data };
        state.reports.push(report);
        return report;
      },
      async findFirst(args) {
        calls.reportFindFirst = args;
        return (
          state.reports.find(
            (report) =>
              report.workOrderId === args.where.workOrderId &&
              report.technicianProfileId === args.where.technicianProfileId,
          ) ?? null
        );
      },
      async findMany(args) {
        calls.reportFindMany = args;
        return state.reports.filter((report) => report.workOrderId === args.where.workOrderId);
      },
    },
    workOrderAttachment: {
      async findMany(args) {
        calls.attachmentFindMany = args;
        return state.attachments.map(
          ({ id, fileName, contentType, sizeBytes, createdAt, uploadedById }) => ({
            id,
            fileName,
            contentType,
            sizeBytes,
            createdAt,
            uploadedById,
          }),
        );
      },
    },
    workOrderStatusHistory: {
      async findMany(args) {
        calls.historyFindMany = args;
        return state.history.filter(
          (entry) =>
            entry.workOrderId === args.where.workOrderId &&
            entry.changedById === args.where.changedById &&
            entry.fromStatus === args.where.fromStatus &&
            entry.toStatus === args.where.toStatus,
        );
      },
      async create(args) {
        calls.historyCreate = args;
        const history = {
          id: `history-${state.history.length + 1}`,
          createdAt: new Date(),
          ...args.data,
        };
        state.history.push(history);
        return history;
      },
    },
    async $transaction(operation) {
      const previousTransaction = transactionQueue;
      let releaseTransaction;
      transactionQueue = new Promise((resolve) => {
        releaseTransaction = resolve;
      });
      await previousTransaction;
      state.transactionCount += 1;
      const snapshot = structuredClone({
        workOrder: state.workOrder,
        assignment: state.assignment,
        appointment: state.appointment,
        reports: state.reports,
        history: state.history,
      });
      try {
        if (state.failTransactions > 0) {
          state.failTransactions -= 1;
          const error = new Error("simulated serialization conflict");
          error.code = "P2034";
          throw error;
        }
        return await operation(prisma);
      } catch (error) {
        Object.assign(state, snapshot);
        throw error;
      } finally {
        releaseTransaction();
      }
    },
  };
  return { calls, state, service: createWorkExecutionService({ getPrismaClient: () => prisma }) };
}

test("technician WorkOrder listing is scoped to the authenticated active technician", async () => {
  const harness = createHarness();
  const result = await harness.service.listMine(userId, { page: 1, pageSize: 20 });
  assert.equal(
    harness.calls.workOrderFindMany.where.assignments.some.technicianProfileId,
    technicianProfileId,
  );
  assert.deepEqual(harness.calls.workOrderFindMany.where.assignments.some.status.in, [
    "ACCEPTED",
    "COMPLETED",
  ]);
  assert.equal(result.items.length, 1);
});

test("technician cannot read a WorkOrder assigned to somebody else", async () => {
  const harness = createHarness({
    assignment: {
      id: assignmentId,
      workOrderId,
      technicianProfileId: "98abc913-6d41-4752-852c-2e80bedbfe31",
      status: "ACCEPTED",
    },
  });
  await assert.rejects(
    harness.service.getMine(userId, workOrderId),
    (error) => error instanceof AppError && error.statusCode === 404,
  );
});

test("arrival is recorded once in existing status history and is required before starting", async () => {
  const harness = createHarness();
  await assert.rejects(
    harness.service.start(userId, workOrderId),
    (error) => error instanceof AppError && error.code === "ARRIVAL_REQUIRED",
  );
  const arrival = await harness.service.arrive(userId, workOrderId);
  assert.equal(arrival.arrived, true);
  assert.equal(harness.calls.historyCreate.data.metadata.event, "TECHNICIAN_ARRIVED");
  await assert.rejects(
    harness.service.arrive(userId, workOrderId),
    (error) => error instanceof AppError && error.code === "ARRIVAL_ALREADY_RECORDED",
  );
  const started = await harness.service.start(userId, workOrderId);
  assert.equal(started.status, "IN_PROGRESS");
  assert.equal(harness.state.appointment.status, "IN_PROGRESS");
});

test("cancelled, on-hold, and completed WorkOrders cannot be started", async () => {
  for (const status of ["CANCELLED", "ON_HOLD", "COMPLETED"]) {
    const harness = createHarness({ workOrder: { id: workOrderId, status, deletedAt: null } });
    await assert.rejects(
      harness.service.start(userId, workOrderId),
      (error) => error instanceof AppError && error.code === "INVALID_WORK_ORDER_TRANSITION",
    );
  }
});

test("progress is strict, bounded below completion, and cannot move backwards", async () => {
  assert.equal(workProgressSchema.safeParse({ progress: 0 }).success, true);
  assert.equal(workProgressSchema.safeParse({ progress: 99 }).success, true);
  assert.equal(workProgressSchema.safeParse({ progress: 100 }).success, false);
  assert.equal(workProgressSchema.safeParse({ progress: -1 }).success, false);
  assert.equal(workProgressSchema.safeParse({ progress: 20, role: "ADMIN" }).success, false);

  const harness = createHarness({
    workOrder: { id: workOrderId, status: "IN_PROGRESS", deletedAt: null },
    appointment: {
      id: appointmentId,
      workOrderId,
      assignmentId,
      technicianProfileId,
      status: "IN_PROGRESS",
    },
    history: [
      {
        id: "history-progress",
        workOrderId,
        changedById: userId,
        fromStatus: "IN_PROGRESS",
        toStatus: "IN_PROGRESS",
        metadata: { event: "WORK_PROGRESS", progress: 70 },
      },
    ],
  });
  await assert.rejects(
    harness.service.updateProgress(userId, workOrderId, { progress: 69 }),
    (error) => error instanceof AppError && error.code === "PROGRESS_CANNOT_DECREASE",
  );
  const updated = await harness.service.updateProgress(userId, workOrderId, { progress: 80 });
  assert.equal(updated.progress, 80);
  assert.equal(harness.calls.historyCreate.data.metadata.progress, 80);
});

test("service report uses only existing schema fields and is required for completion", async () => {
  const harness = createHarness({
    workOrder: { id: workOrderId, status: "IN_PROGRESS", deletedAt: null },
    appointment: {
      id: appointmentId,
      workOrderId,
      assignmentId,
      technicianProfileId,
      status: "IN_PROGRESS",
    },
  });
  await assert.rejects(
    harness.service.complete(userId, workOrderId),
    (error) => error instanceof AppError && error.code === "SERVICE_REPORT_REQUIRED",
  );
  const input = {
    summary: "Replaced the worn valve and tested the connection.",
    findings: { diagnosis: "Valve seal was cracked." },
    recommendations: "Inspect the supply line during the next service.",
    materialsUsed: [{ name: "Valve", quantity: "1" }],
  };
  assert.equal(serviceReportSchema.safeParse(input).success, true);
  assert.equal(serviceReportSchema.safeParse({ ...input, technicianProfileId }).success, false);
  const report = await harness.service.submitReport(userId, workOrderId, input);
  assert.equal(report.workOrderId, workOrderId);
  assert.equal(harness.calls.reportCreate.data.createdById, userId);
  assert.equal(harness.calls.reportCreate.data.technicianProfileId, technicianProfileId);
});

test("service reports are append-only and multiple reports may be submitted while work is in progress", async () => {
  const harness = createHarness({
    workOrder: { id: workOrderId, status: "IN_PROGRESS", deletedAt: null },
    appointment: {
      id: appointmentId,
      workOrderId,
      assignmentId,
      technicianProfileId,
      status: "IN_PROGRESS",
    },
  });
  const first = await harness.service.submitReport(userId, workOrderId, {
    summary: "Initial findings.",
  });
  const second = await harness.service.submitReport(userId, workOrderId, {
    summary: "Follow-up findings.",
  });

  assert.notEqual(first.id, second.id);
  assert.equal(harness.state.reports.length, 2);
  assert.deepEqual(
    harness.state.reports.map((report) => report.summary),
    ["Initial findings.", "Follow-up findings."],
  );
  assert.equal(harness.state.workOrder.status, "IN_PROGRESS");
});

test("completed and cancelled WorkOrders reject additional service reports", async () => {
  for (const status of ["COMPLETED", "CANCELLED"]) {
    const harness = createHarness({
      workOrder: { id: workOrderId, status, deletedAt: null },
      appointment: {
        id: appointmentId,
        workOrderId,
        assignmentId,
        technicianProfileId,
        status: "IN_PROGRESS",
      },
    });
    await assert.rejects(
      harness.service.submitReport(userId, workOrderId, { summary: "Late report." }),
      (error) => error instanceof AppError && error.code === "INVALID_WORK_ORDER_TRANSITION",
    );
    assert.equal(harness.state.reports.length, 0);
  }
});

test("successful completion atomically completes WorkOrder, appointment, assignment, and history", async () => {
  const harness = createHarness({
    workOrder: { id: workOrderId, status: "IN_PROGRESS", deletedAt: null },
    appointment: {
      id: appointmentId,
      workOrderId,
      assignmentId,
      technicianProfileId,
      status: "IN_PROGRESS",
    },
    reports: [{ id: "report-1", workOrderId, technicianProfileId }],
  });
  const result = await harness.service.complete(userId, workOrderId);
  assert.equal(result.status, "COMPLETED");
  assert.equal(harness.state.appointment.status, "COMPLETED");
  assert.equal(harness.state.assignment.status, "COMPLETED");
  assert.equal(harness.calls.historyCreate.data.fromStatus, "IN_PROGRESS");
  assert.equal(harness.calls.historyCreate.data.toStatus, "COMPLETED");
  assert.deepEqual(harness.calls.reportFindFirst.orderBy, [{ createdAt: "desc" }, { id: "asc" }]);
  await assert.rejects(
    harness.service.complete(userId, workOrderId),
    (error) => error instanceof AppError && error.code === "INVALID_WORK_ORDER_TRANSITION",
  );
});

test("concurrent completion requests create one completion transition and consistent final states", async () => {
  const harness = createHarness({
    workOrder: { id: workOrderId, status: "IN_PROGRESS", deletedAt: null },
    appointment: {
      id: appointmentId,
      workOrderId,
      assignmentId,
      technicianProfileId,
      status: "IN_PROGRESS",
    },
    reports: [{ id: "report-1", workOrderId, technicianProfileId }],
  });
  const results = await Promise.allSettled([
    harness.service.complete(userId, workOrderId),
    harness.service.complete(userId, workOrderId),
  ]);

  assert.equal(results.filter((result) => result.status === "fulfilled").length, 1);
  assert.equal(results.filter((result) => result.status === "rejected").length, 1);
  assert.equal(harness.state.workOrder.status, "COMPLETED");
  assert.equal(harness.state.appointment.status, "COMPLETED");
  assert.equal(harness.state.assignment.status, "COMPLETED");
  assert.equal(
    harness.state.history.filter(
      (entry) => entry.fromStatus === "IN_PROGRESS" && entry.toStatus === "COMPLETED",
    ).length,
    1,
  );
});

test("failed completion transaction rolls back WorkOrder, Appointment, Assignment, and history", async () => {
  const harness = createHarness({
    workOrder: { id: workOrderId, status: "IN_PROGRESS", deletedAt: null },
    appointment: {
      id: appointmentId,
      workOrderId,
      assignmentId,
      technicianProfileId,
      status: "IN_PROGRESS",
    },
    reports: [{ id: "report-1", workOrderId, technicianProfileId }],
    failAppointmentUpdate: true,
  });

  await assert.rejects(
    harness.service.complete(userId, workOrderId),
    (error) => error instanceof AppError && error.code === "APPOINTMENT_EXECUTION_CONFLICT",
  );
  assert.equal(harness.state.workOrder.status, "IN_PROGRESS");
  assert.equal(harness.state.appointment.status, "IN_PROGRESS");
  assert.equal(harness.state.assignment.status, "ACCEPTED");
  assert.equal(harness.state.history.length, 0);
});

test("invalid assignment or appointment ownership prevents start without partial updates", async () => {
  const arrival = {
    id: "arrival",
    workOrderId,
    changedById: userId,
    fromStatus: "SCHEDULED",
    toStatus: "SCHEDULED",
    metadata: { event: "TECHNICIAN_ARRIVED", assignmentId },
  };
  const cases = [
    {
      label: "appointment with the same WorkOrder but different technician",
      assignment: { id: assignmentId, workOrderId, technicianProfileId, status: "ACCEPTED" },
      appointment: {
        id: appointmentId,
        workOrderId,
        assignmentId,
        technicianProfileId: "98abc913-6d41-4752-852c-2e80bedbfe31",
        status: "SCHEDULED",
      },
    },
    {
      label: "appointment for a different assignment",
      assignment: { id: assignmentId, workOrderId, technicianProfileId, status: "ACCEPTED" },
      appointment: {
        id: appointmentId,
        workOrderId,
        assignmentId: "5ae2c265-3a81-4e40-a821-6fd47f6db2d1",
        technicianProfileId,
        status: "SCHEDULED",
      },
    },
    {
      label: "cancelled assignment",
      assignment: { id: assignmentId, workOrderId, technicianProfileId, status: "CANCELLED" },
      appointment: {
        id: appointmentId,
        workOrderId,
        assignmentId,
        technicianProfileId,
        status: "SCHEDULED",
      },
    },
    {
      label: "cancelled appointment",
      assignment: { id: assignmentId, workOrderId, technicianProfileId, status: "ACCEPTED" },
      appointment: {
        id: appointmentId,
        workOrderId,
        assignmentId,
        technicianProfileId,
        status: "CANCELLED",
      },
    },
    {
      label: "appointment for a different WorkOrder",
      assignment: { id: assignmentId, workOrderId, technicianProfileId, status: "ACCEPTED" },
      appointment: {
        id: appointmentId,
        workOrderId: "5ae2c265-3a81-4e40-a821-6fd47f6db2d1",
        assignmentId,
        technicianProfileId,
        status: "SCHEDULED",
      },
    },
  ];

  for (const scenario of cases) {
    const harness = createHarness({ ...scenario, history: [arrival] });
    await assert.rejects(
      harness.service.start(userId, workOrderId),
      (error) => error instanceof AppError,
      scenario.label,
    );
    assert.equal(harness.state.workOrder.status, "SCHEDULED", scenario.label);
    assert.equal(harness.state.appointment.status, scenario.appointment.status, scenario.label);
    assert.equal(harness.state.assignment.status, scenario.assignment.status, scenario.label);
    assert.equal(harness.state.history.length, 1, scenario.label);
    assert.equal(harness.calls.workOrderUpdateMany, undefined, scenario.label);
  }
});

test("two concurrent starts cannot both transition the scheduled WorkOrder", async () => {
  const harness = createHarness({
    history: [
      {
        id: "arrival",
        workOrderId,
        changedById: userId,
        fromStatus: "SCHEDULED",
        toStatus: "SCHEDULED",
        metadata: { event: "TECHNICIAN_ARRIVED", assignmentId },
      },
    ],
  });
  const results = await Promise.allSettled([
    harness.service.start(userId, workOrderId),
    harness.service.start(userId, workOrderId),
  ]);
  assert.equal(results.filter((result) => result.status === "fulfilled").length, 1);
  assert.equal(results.filter((result) => result.status === "rejected").length, 1);
  assert.equal(harness.state.workOrder.status, "IN_PROGRESS");
});

test("serializable execution retries P2034 at most three attempts", async () => {
  const harness = createHarness({ failTransactions: 3 });
  await assert.rejects(
    harness.service.arrive(userId, workOrderId),
    (error) => error instanceof AppError && error.code === "WORK_EXECUTION_CONFLICT",
  );
  assert.equal(harness.state.transactionCount, 3);
});

test("ADMIN-only monitoring uses safe attachment metadata without storage keys", async () => {
  const harness = createHarness({
    attachments: [
      {
        id: "attachment-1",
        fileName: "photo.jpg",
        contentType: "image/jpeg",
        sizeBytes: 1234n,
        storageKey: "private/key",
        uploadedById: userId,
      },
    ],
  });
  const attachments = await harness.service.listAttachmentsAdmin(workOrderId);
  assert.equal(attachments[0].sizeBytes, "1234");
  assert.equal("storageKey" in attachments[0], false);
  const list = await harness.service.listAdmin({
    page: 1,
    pageSize: 20,
    sortOrder: "desc",
    status: "SCHEDULED",
  });
  assert.equal(harness.calls.workOrderFindMany.where.status, "SCHEDULED");
  assert.equal(list.items.length, 1);
});

test("missing authentication is rejected before technician route authorization", async () => {
  const authenticate = createAuthenticationMiddleware(() => ({}));
  let error;
  await authenticate({ get: () => undefined }, {}, (nextError) => {
    error = nextError;
  });
  assert.ok(error instanceof AppError);
  assert.equal(error.statusCode, 401);
  assert.equal(error.code, "AUTHENTICATION_REQUIRED");
});

test("technician routes allow TECHNICIAN and deny ADMIN and CUSTOMER", () => {
  const middleware = authorizeRoles("TECHNICIAN");
  for (const role of ["ADMIN", "CUSTOMER"]) {
    let error;
    middleware({ authenticatedUser: { id: userId, role } }, {}, (nextError) => {
      error = nextError;
    });
    assert.ok(error instanceof AppError);
    assert.equal(error.statusCode, 403);
  }
  let technicianError;
  middleware({ authenticatedUser: { id: userId, role: "TECHNICIAN" } }, {}, (nextError) => {
    technicianError = nextError;
  });
  assert.equal(technicianError, undefined);
});

test("admin monitoring allows only ADMIN and denies CUSTOMER and TECHNICIAN", () => {
  const middleware = authorizeRoles("ADMIN");
  for (const role of ["CUSTOMER", "TECHNICIAN"]) {
    let error;
    middleware({ authenticatedUser: { id: userId, role } }, {}, (nextError) => {
      error = nextError;
    });
    assert.ok(error instanceof AppError);
    assert.equal(error.statusCode, 403);
  }
  let adminError;
  middleware({ authenticatedUser: { id: userId, role: "ADMIN" } }, {}, (nextError) => {
    adminError = nextError;
  });
  assert.equal(adminError, undefined);
});
