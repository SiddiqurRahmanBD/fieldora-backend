import assert from "node:assert/strict";
import { test } from "node:test";
import { authorizeRoles } from "../dist/middleware/authorize.js";
import { createTechnicianAvailabilityCreateController } from "../dist/modules/scheduling/scheduling.controller.js";
import { technicianAvailabilitySchema } from "../dist/modules/scheduling/scheduling.schemas.js";
import { createSchedulingService } from "../dist/modules/scheduling/scheduling.service.js";

function createMockPrisma(initialAvailability = [], hasTechnician = true) {
  const rows = [...initialAvailability];
  let seq = 0;
  return {
    rows,
    technicianProfile: {
      async findFirst() {
        if (!hasTechnician) return null;
        return {
          id: "409a5501-0aa6-4c6b-963b-4dd6bf70a1d8",
          availability: rows,
        };
      },
    },
    technicianAvailability: {
      async create(args) {
        seq += 1;
        const created = {
          id: `avail-${seq}`,
          ...args.data,
          createdAt: new Date("2026-12-29T00:00:00.000Z"),
          updatedAt: new Date("2026-12-29T00:00:00.000Z"),
        };
        rows.push(created);
        return created;
      },
    },
  };
}

test("technicianAvailabilitySchema validates day, minute range, and timezone", () => {
  const valid = technicianAvailabilitySchema.parse({
    dayOfWeek: 1,
    startMinute: 540,
    endMinute: 1020,
    timezone: "Asia/Dhaka",
  });
  assert.equal(valid.dayOfWeek, 1);
  assert.equal(
    technicianAvailabilitySchema.safeParse({
      dayOfWeek: 7,
      startMinute: 540,
      endMinute: 1020,
      timezone: "Asia/Dhaka",
    }).success,
    false,
  );
  assert.equal(
    technicianAvailabilitySchema.safeParse({
      dayOfWeek: 1,
      startMinute: 1020,
      endMinute: 540,
      timezone: "Asia/Dhaka",
    }).success,
    false,
  );
  assert.equal(
    technicianAvailabilitySchema.safeParse({
      dayOfWeek: 1,
      startMinute: 540,
      endMinute: 1020,
      timezone: "Not/A_Zone",
    }).success,
    false,
  );
});

test("createTechnicianAvailability creates valid window and rejects missing technician", async () => {
  const prisma = createMockPrisma();
  const service = createSchedulingService({ getPrismaClient: () => prisma });
  const created = await service.createTechnicianAvailability(
    "409a5501-0aa6-4c6b-963b-4dd6bf70a1d8",
    { dayOfWeek: 1, startMinute: 540, endMinute: 1020, timezone: "Asia/Dhaka" },
  );
  assert.equal(created.dayOfWeek, 1);
  assert.equal(created.startMinute, 540);
  assert.equal(created.endMinute, 1020);
  assert.equal(created.timezone, "Asia/Dhaka");

  const missingPrisma = createMockPrisma([], false);
  const missingService = createSchedulingService({
    getPrismaClient: () => missingPrisma,
  });
  await assert.rejects(
    missingService.createTechnicianAvailability("00000000-0000-4000-8000-000000000000", {
      dayOfWeek: 1,
      startMinute: 540,
      endMinute: 1020,
      timezone: "Asia/Dhaka",
    }),
    (error) => {
      assert.equal(error.statusCode, 404);
      return true;
    },
  );
});

test("createTechnicianAvailability rejects duplicate and overlapping windows", async () => {
  const prisma = createMockPrisma([
    {
      id: "existing-1",
      dayOfWeek: 1,
      startMinute: 540,
      endMinute: 1020,
      timezone: "Asia/Dhaka",
    },
  ]);
  const service = createSchedulingService({ getPrismaClient: () => prisma });

  await assert.rejects(
    service.createTechnicianAvailability("409a5501-0aa6-4c6b-963b-4dd6bf70a1d8", {
      dayOfWeek: 1,
      startMinute: 540,
      endMinute: 1020,
      timezone: "Asia/Dhaka",
    }),
    (error) => {
      assert.equal(error.statusCode, 409);
      assert.equal(error.code, "TECHNICIAN_AVAILABILITY_DUPLICATE");
      return true;
    },
  );

  await assert.rejects(
    service.createTechnicianAvailability("409a5501-0aa6-4c6b-963b-4dd6bf70a1d8", {
      dayOfWeek: 1,
      startMinute: 600,
      endMinute: 1080,
      timezone: "Asia/Dhaka",
    }),
    (error) => {
      assert.equal(error.statusCode, 409);
      assert.equal(error.code, "TECHNICIAN_AVAILABILITY_OVERLAP");
      return true;
    },
  );
});

test("availability creation controller returns 201 envelope and RBAC allows only ADMIN", async () => {
  let statusCode = 0;
  let payload = null;
  const controller = createTechnicianAvailabilityCreateController(
    {
      getData: () => ({
        params: { technicianProfileId: "409a5501-0aa6-4c6b-963b-4dd6bf70a1d8" },
        body: { dayOfWeek: 2, startMinute: 540, endMinute: 1020, timezone: "Asia/Dhaka" },
      }),
    },
    {
      async createTechnicianAvailability(technicianProfileId, body) {
        return { id: "avail-2", technicianProfileId, ...body };
      },
    },
  );
  await controller(
    {},
    {
      status(code) {
        statusCode = code;
        return this;
      },
      json(body) {
        payload = body;
        return this;
      },
    },
    () => {},
  );
  assert.equal(statusCode, 201);
  assert.equal(payload.success, true);
  assert.equal(payload.data.dayOfWeek, 2);

  const middleware = authorizeRoles("ADMIN");
  let adminPassed = false;
  middleware({ authenticatedUser: { role: "ADMIN" } }, {}, () => {
    adminPassed = true;
  });
  assert.equal(adminPassed, true);

  for (const deniedRole of ["CUSTOMER", "TECHNICIAN"]) {
    let forwardedError = null;
    middleware({ authenticatedUser: { role: deniedRole } }, {}, (error) => {
      forwardedError = error;
    });
    assert.ok(forwardedError);
    assert.equal(forwardedError.statusCode, 403);
  }
});
