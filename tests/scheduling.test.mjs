import assert from "node:assert/strict";
import { test } from "node:test";
import {
  createAppointmentSchema,
  MAX_APPOINTMENT_DURATION_MS,
  rescheduleAppointmentSchema,
  technicianAvailabilitySchema,
  technicianDiscoveryQuerySchema,
} from "../dist/modules/scheduling/scheduling.schemas.js";
import { createSchedulingService } from "../dist/modules/scheduling/scheduling.service.js";
import { AppError } from "../dist/shared/errors/app-error.js";

const workOrderId = "f3815295-f194-4b73-bb68-bf7323332e8f";
const technicianA = "c15133cd-b85e-4bf6-9d1a-1c4bca19c315";
const assignmentId = "697360b4-2e33-4702-a6a6-adc03c9ad483";
const userId = "0c8db858-f250-4b52-afb4-c4c034fa6224";
const fullWeekAvailability = Array.from({ length: 7 }, (_, dayOfWeek) => ({
  dayOfWeek,
  startMinute: 0,
  endMinute: 1440,
  timezone: "UTC",
}));

function appointmentInput(assignment = assignmentId, startsAt, endsAt) {
  return { assignmentId: assignment, startsAt: new Date(startsAt), endsAt: new Date(endsAt) };
}

function createHarness(overrides = {}) {
  const calls = {};
  const state = {
    workOrder: { id: workOrderId, status: "APPROVED", workOrderNumber: "WO-1", deletedAt: null },
    technician: { id: technicianA, isAvailable: true, availability: fullWeekAvailability },
    assignments: [],
    appointments: [],
    serializeOnce: false,
    ...overrides,
  };
  const prisma = {
    technicianProfile: {
      async findFirst(args) {
        calls.technicianFindFirst = args;
        if (args.where.userId) return { id: technicianA };
        return state.technician;
      },
      async findMany(args) {
        calls.technicianFindMany = args;
        return [];
      },
      async count() {
        return 0;
      },
    },
    workOrder: {
      async findFirst(args) {
        calls.workOrderFindFirst = args;
        return state.workOrder;
      },
      async updateMany(args) {
        calls.workOrderUpdateMany = args;
        state.workOrder.status = args.data.status;
        return { count: 1 };
      },
      async findUnique() {
        return state.workOrder;
      },
    },
    assignment: {
      async findFirst(args) {
        calls.assignmentFindFirst = args;
        if (args.where.id) {
          const assignment = state.assignments.find(
            (row) =>
              row.id === args.where.id &&
              (args.where.workOrderId === undefined ||
                row.workOrderId === args.where.workOrderId) &&
              (args.where.technicianProfileId === undefined ||
                row.technicianProfileId === args.where.technicianProfileId) &&
              (args.where.status === undefined ||
                (typeof args.where.status === "string"
                  ? row.status === args.where.status
                  : args.where.status.in.includes(row.status))),
          );
          return assignment
            ? { ...assignment, ...(args.select?.workOrder ? { workOrder: state.workOrder } : {}) }
            : null;
        }
        return (
          state.assignments.find(
            (row) =>
              row.workOrderId === args.where.workOrderId &&
              args.where.status.in.includes(row.status),
          ) ?? null
        );
      },
      async create(args) {
        calls.assignmentCreate = args;
        const row = { id: `assignment-${state.assignments.length + 1}`, ...args.data };
        state.assignments.push(row);
        return row;
      },
      async updateMany(args) {
        calls.assignmentUpdateMany = args;
        const row = state.assignments.find(
          (item) =>
            (args.where.id === undefined || item.id === args.where.id) &&
            (args.where.technicianProfileId === undefined ||
              item.technicianProfileId === args.where.technicianProfileId) &&
            (args.where.workOrderId === undefined || item.workOrderId === args.where.workOrderId) &&
            (args.where.status === undefined ||
              (typeof args.where.status === "string"
                ? item.status === args.where.status
                : args.where.status.in.includes(item.status))),
        );
        if (!row) return { count: 0 };
        Object.assign(row, args.data);
        return { count: 1 };
      },
      async findUnique() {
        return state.assignments[0] ?? null;
      },
      async findMany(args) {
        return state.appointments.filter(
          (row) =>
            row.assignmentId === args.where.assignmentId &&
            args.where.status.in.includes(row.status),
        );
      },
      async count() {
        return 0;
      },
    },
    appointment: {
      async findFirst(args) {
        calls.appointmentFindFirst = args;
        if (args.where.id) {
          return (
            state.appointments.find(
              (row) => row.id === args.where.id && args.where.status.in.includes(row.status),
            ) ?? null
          );
        }
        return (
          state.appointments.find(
            (row) =>
              row.technicianProfileId === args.where.technicianProfileId &&
              args.where.status.in.includes(row.status) &&
              row.startsAt < args.where.startsAt.lt &&
              row.endsAt > args.where.endsAt.gt,
          ) ?? null
        );
      },
      async create(args) {
        calls.appointmentCreate = args;
        const row = { id: `appt-${state.appointments.length + 1}`, ...args.data };
        state.appointments.push(row);
        return row;
      },
      async updateMany(args) {
        const matching = state.appointments.filter(
          (row) =>
            (args.where.id === undefined ||
              (typeof args.where.id === "string"
                ? row.id === args.where.id
                : args.where.id.in.includes(row.id))) &&
            (args.where.workOrderId === undefined || row.workOrderId === args.where.workOrderId) &&
            (args.where.status === undefined || args.where.status.in.includes(row.status)),
        );
        for (const row of matching) Object.assign(row, args.data);
        return { count: matching.length };
      },
      async findMany() {
        return [];
      },
      async count() {
        return 0;
      },
    },
    workOrderStatusHistory: {
      async create(args) {
        calls.historyCreate = args;
        return { id: "history-1" };
      },
    },
    async $transaction(operation) {
      calls.transactionCount = (calls.transactionCount ?? 0) + 1;
      if (typeof operation === "function") {
        if (state.serializeOnce) {
          state.serializeOnce = false;
          state.assignments.push({ id: "concurrent", workOrderId, status: "ACCEPTED" });
          const error = new Error("simulated serialization failure");
          error.code = "P2034";
          throw error;
        }
        return operation(prisma);
      }
      return Promise.all(operation);
    },
  };
  return { calls, state, service: createSchedulingService({ getPrismaClient: () => prisma }) };
}

test("technician discovery query is strict and supports skill and availability filters", () => {
  const parsed = technicianDiscoveryQuerySchema.parse({
    skillId: technicianA,
    isAvailable: "true",
    page: "2",
  });
  assert.equal(parsed.isAvailable, true);
  assert.equal(parsed.page, 2);
  assert.equal(technicianDiscoveryQuerySchema.safeParse({ role: "ADMIN" }).success, false);
});

test("assignment creation validates active technician and avoids an existing active assignment", async () => {
  const harness = createHarness();
  const assignment = await harness.service.createAssignment(workOrderId, userId, {
    technicianProfileId: technicianA,
  });
  assert.equal(assignment.status, "PENDING");
  assert.equal(harness.calls.assignmentCreate.data.assignedById, userId);
  assert.equal(harness.calls.technicianFindFirst.where.user.is.status, "ACTIVE");

  harness.state.assignments.push({ id: "existing", workOrderId, status: "ACCEPTED" });
  await assert.rejects(
    harness.service.createAssignment(workOrderId, userId, { technicianProfileId: technicianA }),
    (error) => error instanceof AppError && error.statusCode === 409,
  );
});

test("concurrent assignment serialization retries and detects the committed active assignment", async () => {
  const harness = createHarness({ serializeOnce: true });
  await assert.rejects(
    harness.service.createAssignment(workOrderId, userId, { technicianProfileId: technicianA }),
    (error) => error instanceof AppError && error.code === "ACTIVE_ASSIGNMENT_EXISTS",
  );
  assert.equal(harness.state.assignments.length, 1);
});

test("technician response is scoped to authenticated technician and only pending state", async () => {
  const harness = createHarness({
    assignments: [
      { id: assignmentId, workOrderId, technicianProfileId: technicianA, status: "PENDING" },
    ],
  });
  await harness.service.respondToAssignment(userId, assignmentId, true);
  assert.equal(harness.calls.assignmentUpdateMany.where.technicianProfileId, technicianA);
  assert.equal(harness.calls.assignmentUpdateMany.where.status, "PENDING");
  assert.equal(harness.state.assignments[0].status, "ACCEPTED");
});

test("reassignment preserves the previous assignment and creates the replacement atomically", async () => {
  const technicianB = "c3225eb0-0f13-49db-854c-78cf02159ccc";
  const harness = createHarness({
    workOrder: { id: workOrderId, status: "SCHEDULED", workOrderNumber: "WO-1", deletedAt: null },
    technician: { id: technicianB, isAvailable: true },
    assignments: [
      {
        id: assignmentId,
        workOrderId,
        technicianProfileId: technicianA,
        status: "ACCEPTED",
        notes: "original",
      },
    ],
  });
  await harness.service.reassignAssignment(assignmentId, userId, {
    technicianProfileId: technicianB,
  });
  assert.equal(harness.state.assignments.length, 2);
  assert.equal(harness.state.assignments[0].status, "CANCELLED");
  assert.ok(harness.state.assignments[0].endedAt instanceof Date);
  assert.equal(harness.state.assignments[1].technicianProfileId, technicianB);
  assert.equal(harness.state.assignments[1].status, "PENDING");
});

test("appointment input rejects invalid range and strict extra fields", () => {
  const base = { assignmentId, startsAt: "2026-12-25T10:00:00Z", endsAt: "2026-12-25T11:00:00Z" };
  assert.equal(createAppointmentSchema.safeParse(base).success, true);
  assert.equal(
    createAppointmentSchema.safeParse({ ...base, endsAt: base.startsAt }).success,
    false,
  );
  assert.equal(
    createAppointmentSchema.safeParse({
      ...base,
      startsAt: "2026-12-25T11:00:00Z",
      endsAt: "2026-12-25T10:00:00Z",
    }).success,
    false,
  );
  assert.equal(
    createAppointmentSchema.safeParse({ ...base, technicianProfileId: technicianA }).success,
    false,
  );
  assert.equal(
    createAppointmentSchema.safeParse({
      ...base,
      startsAt: "2026-12-25T10:00:00",
    }).success,
    false,
  );
});

test("appointment schemas accept the 24-hour maximum and reject longer durations", () => {
  const startsAt = "2026-12-25T00:00:00Z";
  const exactlyMaximum = {
    assignmentId,
    startsAt,
    endsAt: new Date(new Date(startsAt).getTime() + MAX_APPOINTMENT_DURATION_MS).toISOString(),
  };
  const tooLong = {
    ...exactlyMaximum,
    endsAt: new Date(new Date(startsAt).getTime() + MAX_APPOINTMENT_DURATION_MS + 1).toISOString(),
  };
  assert.equal(createAppointmentSchema.safeParse(exactlyMaximum).success, true);
  assert.equal(createAppointmentSchema.safeParse(tooLong).success, false);
  assert.equal(
    rescheduleAppointmentSchema.safeParse({
      startsAt,
      endsAt: exactlyMaximum.endsAt,
    }).success,
    true,
  );
  assert.equal(
    rescheduleAppointmentSchema.safeParse({
      startsAt,
      endsAt: tooLong.endsAt,
    }).success,
    false,
  );
});

test("service rejects excessive appointment duration before opening a transaction", async () => {
  const harness = createHarness();
  await assert.rejects(
    harness.service.createAppointment(workOrderId, userId, {
      assignmentId,
      startsAt: new Date("2026-12-25T00:00:00Z"),
      endsAt: new Date("2026-12-26T00:00:00.001Z"),
    }),
    (error) => error instanceof AppError && error.code === "APPOINTMENT_DURATION_EXCEEDED",
  );
  assert.equal(harness.calls.transactionCount, undefined);
});

test("appointment creation permits back-to-back slots and updates approved work order atomically", async () => {
  const startsAt = new Date("2026-12-25T11:00:00Z");
  const harness = createHarness({
    assignments: [
      { id: assignmentId, workOrderId, technicianProfileId: technicianA, status: "ACCEPTED" },
    ],
    appointments: [
      {
        id: "previous",
        technicianProfileId: technicianA,
        status: "SCHEDULED",
        startsAt: new Date("2026-12-25T10:00:00Z"),
        endsAt: startsAt,
      },
    ],
  });
  const result = await harness.service.createAppointment(workOrderId, userId, {
    assignmentId,
    startsAt,
    endsAt: new Date("2026-12-25T12:00:00Z"),
  });
  assert.equal(result.status, "SCHEDULED");
  assert.equal(harness.calls.workOrderUpdateMany.data.status, "SCHEDULED");
  assert.equal(harness.calls.historyCreate.data.fromStatus, "APPROVED");
  assert.equal(harness.calls.historyCreate.data.toStatus, "SCHEDULED");
});

test("appointment overlap returns conflict", async () => {
  const startsAt = new Date("2026-12-25T10:30:00Z");
  const harness = createHarness({
    assignments: [
      { id: assignmentId, workOrderId, technicianProfileId: technicianA, status: "ACCEPTED" },
    ],
    appointments: [
      {
        id: "busy",
        technicianProfileId: technicianA,
        status: "CONFIRMED",
        startsAt: new Date("2026-12-25T10:00:00Z"),
        endsAt: new Date("2026-12-25T11:00:00Z"),
      },
    ],
  });
  await assert.rejects(
    harness.service.createAppointment(workOrderId, userId, {
      assignmentId,
      startsAt,
      endsAt: new Date("2026-12-25T11:30:00Z"),
    }),
    (error) => error instanceof AppError && error.code === "APPOINTMENT_OVERLAP",
  );
});

test("appointment rejects an assignment from another work order", async () => {
  const harness = createHarness({
    assignments: [
      {
        id: assignmentId,
        workOrderId: "a3b14467-afc4-43e1-8229-0a858aeeebad",
        technicianProfileId: technicianA,
        status: "ACCEPTED",
      },
    ],
  });
  await assert.rejects(
    harness.service.createAppointment(workOrderId, userId, {
      assignmentId,
      startsAt: new Date("2026-12-25T10:00:00Z"),
      endsAt: new Date("2026-12-25T11:00:00Z"),
    }),
    (error) => error instanceof AppError && error.code === "INVALID_APPOINTMENT_ASSIGNMENT",
  );
});

test("availability rows validate Sunday-zero days, minute bounds, and canonical IANA zones", () => {
  assert.equal(
    technicianAvailabilitySchema.safeParse({
      dayOfWeek: 0,
      startMinute: 0,
      endMinute: 1440,
      timezone: "Asia/Dhaka",
    }).success,
    true,
  );
  assert.equal(
    technicianAvailabilitySchema.safeParse({
      dayOfWeek: 7,
      startMinute: 0,
      endMinute: 1440,
      timezone: "Asia/Dhaka",
    }).success,
    false,
  );
  assert.equal(
    technicianAvailabilitySchema.safeParse({
      dayOfWeek: 0,
      startMinute: 0,
      endMinute: 1440,
      timezone: "EST",
    }).success,
    false,
  );
});

test("appointment must fit fully inside the local weekly availability window", async () => {
  const fridayMorning = [{ dayOfWeek: 5, startMinute: 600, endMinute: 720, timezone: "UTC" }];
  const assignment = {
    id: assignmentId,
    workOrderId,
    technicianProfileId: technicianA,
    status: "ACCEPTED",
  };
  const accepted = createHarness({
    assignments: [assignment],
    technician: { id: technicianA, isAvailable: true, availability: fridayMorning },
  });
  await accepted.service.createAppointment(
    workOrderId,
    userId,
    appointmentInput(assignmentId, "2026-12-25T10:15:00Z", "2026-12-25T11:45:00Z"),
  );

  for (const range of [
    ["2026-12-25T09:59:00Z", "2026-12-25T10:30:00Z"],
    ["2026-12-25T11:30:00Z", "2026-12-25T12:01:00Z"],
    ["2026-12-25T08:00:00Z", "2026-12-25T09:00:00Z"],
  ]) {
    const harness = createHarness({
      assignments: [assignment],
      technician: { id: technicianA, isAvailable: true, availability: fridayMorning },
    });
    await assert.rejects(
      harness.service.createAppointment(
        workOrderId,
        userId,
        appointmentInput(assignmentId, ...range),
      ),
      (error) => error instanceof AppError && error.code === "TECHNICIAN_OUTSIDE_AVAILABILITY",
    );
  }
});

test("adjacent and overlapping same-day windows are merged for continuous coverage", async () => {
  const assignment = {
    id: assignmentId,
    workOrderId,
    technicianProfileId: technicianA,
    status: "ACCEPTED",
  };
  const cases = [
    [
      { dayOfWeek: 5, startMinute: 540, endMinute: 600, timezone: "UTC" },
      { dayOfWeek: 5, startMinute: 600, endMinute: 660, timezone: "UTC" },
    ],
    [
      { dayOfWeek: 5, startMinute: 540, endMinute: 570, timezone: "UTC" },
      { dayOfWeek: 5, startMinute: 570, endMinute: 630, timezone: "UTC" },
      { dayOfWeek: 5, startMinute: 630, endMinute: 660, timezone: "UTC" },
    ],
    [
      { dayOfWeek: 5, startMinute: 540, endMinute: 615, timezone: "UTC" },
      { dayOfWeek: 5, startMinute: 600, endMinute: 660, timezone: "UTC" },
    ],
  ];
  for (const availability of cases) {
    const harness = createHarness({
      assignments: [assignment],
      technician: { id: technicianA, isAvailable: true, availability },
    });
    await harness.service.createAppointment(
      workOrderId,
      userId,
      appointmentInput(assignmentId, "2026-12-25T09:15:00Z", "2026-12-25T10:45:00Z"),
    );
  }
});

test("a gap between same-day availability windows rejects the appointment", async () => {
  const harness = createHarness({
    assignments: [
      { id: assignmentId, workOrderId, technicianProfileId: technicianA, status: "ACCEPTED" },
    ],
    technician: {
      id: technicianA,
      isAvailable: true,
      availability: [
        { dayOfWeek: 5, startMinute: 540, endMinute: 600, timezone: "UTC" },
        { dayOfWeek: 5, startMinute: 601, endMinute: 660, timezone: "UTC" },
      ],
    },
  });
  await assert.rejects(
    harness.service.createAppointment(
      workOrderId,
      userId,
      appointmentInput(assignmentId, "2026-12-25T09:30:00Z", "2026-12-25T10:30:00Z"),
    ),
    (error) => error instanceof AppError && error.code === "TECHNICIAN_OUTSIDE_AVAILABILITY",
  );
});

test("unavailable technicians and technicians without windows cannot be scheduled", async () => {
  const assignment = {
    id: assignmentId,
    workOrderId,
    technicianProfileId: technicianA,
    status: "ACCEPTED",
  };
  const range = appointmentInput(assignmentId, "2026-12-25T10:00:00Z", "2026-12-25T11:00:00Z");
  const unavailable = createHarness({
    assignments: [assignment],
    technician: { id: technicianA, isAvailable: false, availability: fullWeekAvailability },
  });
  await assert.rejects(
    unavailable.service.createAppointment(workOrderId, userId, range),
    (error) => error instanceof AppError && error.code === "TECHNICIAN_UNAVAILABLE",
  );
  const unconfigured = createHarness({
    assignments: [assignment],
    technician: { id: technicianA, isAvailable: true, availability: [] },
  });
  await assert.rejects(
    unconfigured.service.createAppointment(workOrderId, userId, range),
    (error) => error instanceof AppError && error.code === "TECHNICIAN_AVAILABILITY_NOT_CONFIGURED",
  );
});

test("invalid persisted availability configuration fails closed", async () => {
  const harness = createHarness({
    assignments: [
      { id: assignmentId, workOrderId, technicianProfileId: technicianA, status: "ACCEPTED" },
    ],
    technician: {
      id: technicianA,
      isAvailable: true,
      availability: [{ dayOfWeek: 5, startMinute: 0, endMinute: 1440, timezone: "EST" }],
    },
  });
  await assert.rejects(
    harness.service.createAppointment(
      workOrderId,
      userId,
      appointmentInput(assignmentId, "2026-12-25T10:00:00Z", "2026-12-25T11:00:00Z"),
    ),
    (error) => error instanceof AppError && error.code === "TECHNICIAN_AVAILABILITY_INVALID",
  );
});

test("UTC instants use the availability row timezone and Sunday-zero local day", async () => {
  const assignment = {
    id: assignmentId,
    workOrderId,
    technicianProfileId: technicianA,
    status: "ACCEPTED",
  };
  const dhaka = createHarness({
    assignments: [assignment],
    technician: {
      id: technicianA,
      isAvailable: true,
      availability: [{ dayOfWeek: 5, startMinute: 330, endMinute: 420, timezone: "Asia/Dhaka" }],
    },
  });
  await dhaka.service.createAppointment(
    workOrderId,
    userId,
    appointmentInput(assignmentId, "2026-12-24T23:30:00Z", "2026-12-25T00:30:00Z"),
  );

  const newYork = createHarness({
    assignments: [assignment],
    technician: {
      id: technicianA,
      isAvailable: true,
      availability: [
        { dayOfWeek: 4, startMinute: 1260, endMinute: 1320, timezone: "America/New_York" },
      ],
    },
  });
  await newYork.service.createAppointment(
    workOrderId,
    userId,
    appointmentInput(assignmentId, "2026-12-25T02:00:00Z", "2026-12-25T03:00:00Z"),
  );
});

test("split overnight windows cover each local day and reject a missing second row", async () => {
  const assignment = {
    id: assignmentId,
    workOrderId,
    technicianProfileId: technicianA,
    status: "ACCEPTED",
  };
  const rows = [
    { dayOfWeek: 5, startMinute: 1320, endMinute: 1440, timezone: "UTC" },
    { dayOfWeek: 6, startMinute: 0, endMinute: 120, timezone: "UTC" },
  ];
  for (const range of [
    ["2026-12-25T22:30:00Z", "2026-12-25T23:30:00Z"],
    ["2026-12-25T23:30:00Z", "2026-12-26T00:00:00Z"],
    ["2026-12-26T00:30:00Z", "2026-12-26T01:30:00Z"],
    ["2026-12-25T23:30:00Z", "2026-12-26T00:30:00Z"],
  ]) {
    const harness = createHarness({
      assignments: [assignment],
      technician: { id: technicianA, isAvailable: true, availability: rows },
    });
    await harness.service.createAppointment(
      workOrderId,
      userId,
      appointmentInput(assignmentId, ...range),
    );
  }
  const missingSecondDay = createHarness({
    assignments: [assignment],
    technician: { id: technicianA, isAvailable: true, availability: [rows[0]] },
  });
  await assert.rejects(
    missingSecondDay.service.createAppointment(
      workOrderId,
      userId,
      appointmentInput(assignmentId, "2026-12-25T23:30:00Z", "2026-12-26T00:30:00Z"),
    ),
    (error) => error instanceof AppError && error.code === "TECHNICIAN_OUTSIDE_AVAILABILITY",
  );
});

test("DST transition appointments are rejected while before and after slots remain valid", async () => {
  const assignment = {
    id: assignmentId,
    workOrderId,
    technicianProfileId: technicianA,
    status: "ACCEPTED",
  };
  const rows = [{ dayOfWeek: 0, startMinute: 0, endMinute: 1440, timezone: "America/New_York" }];
  for (const range of [
    ["2026-03-08T05:00:00Z", "2026-03-08T06:00:00Z"],
    ["2026-03-08T08:00:00Z", "2026-03-08T09:00:00Z"],
  ]) {
    const harness = createHarness({
      assignments: [assignment],
      technician: { id: technicianA, isAvailable: true, availability: rows },
    });
    await harness.service.createAppointment(
      workOrderId,
      userId,
      appointmentInput(assignmentId, ...range),
    );
  }
  const crossing = createHarness({
    assignments: [assignment],
    technician: { id: technicianA, isAvailable: true, availability: rows },
  });
  await assert.rejects(
    crossing.service.createAppointment(
      workOrderId,
      userId,
      appointmentInput(assignmentId, "2026-03-08T06:30:00Z", "2026-03-08T07:30:00Z"),
    ),
    (error) => error instanceof AppError && error.code === "APPOINTMENT_DST_TRANSITION",
  );
});

test("DST transition boundaries preserve half-open behavior in spring and fall", async () => {
  const assignment = {
    id: assignmentId,
    workOrderId,
    technicianProfileId: technicianA,
    status: "ACCEPTED",
  };
  const rows = [{ dayOfWeek: 0, startMinute: 0, endMinute: 1440, timezone: "America/New_York" }];
  const acceptedRanges = [
    ["2026-03-08T06:30:00Z", "2026-03-08T07:00:00Z"],
    ["2026-03-08T07:30:00Z", "2026-03-08T08:00:00Z"],
    ["2026-11-01T04:30:00Z", "2026-11-01T05:30:00Z"],
    ["2026-11-01T05:30:00Z", "2026-11-01T06:00:00Z"],
    ["2026-11-01T06:30:00Z", "2026-11-01T07:00:00Z"],
  ];
  for (const range of acceptedRanges) {
    const harness = createHarness({
      assignments: [assignment],
      technician: { id: technicianA, isAvailable: true, availability: rows },
    });
    await harness.service.createAppointment(
      workOrderId,
      userId,
      appointmentInput(assignmentId, ...range),
    );
  }

  for (const range of [
    ["2026-03-08T07:00:00Z", "2026-03-08T08:00:00Z"],
    ["2026-11-01T06:00:00Z", "2026-11-01T07:00:00Z"],
  ]) {
    const harness = createHarness({
      assignments: [assignment],
      technician: { id: technicianA, isAvailable: true, availability: rows },
    });
    await assert.rejects(
      harness.service.createAppointment(
        workOrderId,
        userId,
        appointmentInput(assignmentId, ...range),
      ),
      (error) => error instanceof AppError && error.code === "APPOINTMENT_DST_TRANSITION",
    );
  }
});

test("rescheduling cancels the existing appointment and creates a replacement", async () => {
  const original = {
    id: "appt-old",
    workOrderId,
    assignmentId,
    technicianProfileId: technicianA,
    startsAt: new Date("2026-12-25T10:00:00Z"),
    endsAt: new Date("2026-12-25T11:00:00Z"),
    status: "SCHEDULED",
    notes: "existing note",
  };
  const harness = createHarness({
    workOrder: { id: workOrderId, status: "SCHEDULED", workOrderNumber: "WO-1", deletedAt: null },
    assignments: [
      { id: assignmentId, workOrderId, technicianProfileId: technicianA, status: "ACCEPTED" },
    ],
    appointments: [original],
  });
  const replacement = await harness.service.rescheduleAppointment("appt-old", userId, {
    startsAt: new Date("2026-12-25T12:00:00Z"),
    endsAt: new Date("2026-12-25T13:00:00Z"),
  });
  assert.equal(original.status, "CANCELLED");
  assert.equal(replacement.status, "SCHEDULED");
  assert.equal(replacement.assignmentId, assignmentId);
  assert.equal(replacement.notes, "existing note");
});

test("rescheduling applies the same complete-window availability check", async () => {
  const original = {
    id: "appt-old",
    workOrderId,
    assignmentId,
    technicianProfileId: technicianA,
    startsAt: new Date("2026-12-25T10:00:00Z"),
    endsAt: new Date("2026-12-25T11:00:00Z"),
    status: "SCHEDULED",
    notes: null,
  };
  const harness = createHarness({
    workOrder: { id: workOrderId, status: "SCHEDULED", workOrderNumber: "WO-1", deletedAt: null },
    assignments: [
      { id: assignmentId, workOrderId, technicianProfileId: technicianA, status: "ACCEPTED" },
    ],
    appointments: [original],
    technician: {
      id: technicianA,
      isAvailable: true,
      availability: [{ dayOfWeek: 5, startMinute: 600, endMinute: 660, timezone: "UTC" }],
    },
  });
  await assert.rejects(
    harness.service.rescheduleAppointment("appt-old", userId, {
      startsAt: new Date("2026-12-25T10:30:00Z"),
      endsAt: new Date("2026-12-25T11:30:00Z"),
    }),
    (error) => error instanceof AppError && error.code === "TECHNICIAN_OUTSIDE_AVAILABILITY",
  );
  assert.equal(original.status, "SCHEDULED");
});
