import { Prisma, type PrismaClient } from "@prisma/client";
import type { z } from "zod";
import { getPrismaClient } from "../../lib/prisma.js";
import { AppError } from "../../shared/errors/app-error.js";
import {
  type AuditContext,
  type AuditLogClient,
  type AuditLogWriter,
  auditService,
} from "../audit/audit.service.js";
import {
  type NotificationClient,
  type NotificationWriter,
  notificationService,
  resolveTechnicianUserId,
  resolveWorkOrderCustomerUserId,
} from "../notifications/notification.service.js";
import type {
  adminAppointmentQuerySchema,
  adminAssignmentQuerySchema,
  adminGlobalAppointmentQuerySchema,
  cancelAppointmentSchema,
  cancelWorkOrderSchema,
  createAppointmentSchema,
  createAssignmentSchema,
  reassignAssignmentSchema,
  rescheduleAppointmentSchema,
  technicianAppointmentQuerySchema,
  technicianAssignmentQuerySchema,
  technicianDiscoveryQuerySchema,
  unassignAssignmentSchema,
} from "./scheduling.schemas.js";
import {
  MAX_APPOINTMENT_DURATION_HOURS,
  MAX_APPOINTMENT_DURATION_MS,
  technicianAvailabilitySchema,
} from "./scheduling.schemas.js";

type SchedulingPrisma = Pick<
  PrismaClient,
  | "technicianProfile"
  | "technicianAvailability"
  | "assignment"
  | "appointment"
  | "workOrder"
  | "workOrderStatusHistory"
  | "$transaction"
> &
  AuditLogClient &
  NotificationClient;
type DiscoveryQuery = z.output<typeof technicianDiscoveryQuerySchema>;
type AssignmentInput = z.output<typeof createAssignmentSchema>;
type ReassignmentInput = z.output<typeof reassignAssignmentSchema>;
type UnassignmentInput = z.output<typeof unassignAssignmentSchema>;
type AppointmentInput = z.output<typeof createAppointmentSchema>;
type AppointmentReschedule = z.output<typeof rescheduleAppointmentSchema>;
type AssignmentQuery = z.output<typeof technicianAssignmentQuerySchema>;
type AppointmentQuery = z.output<typeof technicianAppointmentQuerySchema>;
type AdminAssignmentQuery = z.output<typeof adminAssignmentQuerySchema>;
type AdminAppointmentQuery = z.output<typeof adminAppointmentQuerySchema>;
type AdminGlobalAppointmentQuery = z.output<typeof adminGlobalAppointmentQuerySchema>;
type CancelAppointmentInput = z.output<typeof cancelAppointmentSchema>;
type CancelWorkOrderInput = z.output<typeof cancelWorkOrderSchema>;
type TechnicianAvailability = z.output<typeof technicianAvailabilitySchema>;

export interface SchedulingDependencies {
  getPrismaClient: () => SchedulingPrisma;
  auditLogger?: AuditLogWriter;
  notificationWriter?: NotificationWriter;
}

const activeAssignmentStatuses = ["PENDING", "ACCEPTED"] as const;
const activeAppointmentStatuses = ["SCHEDULED", "CONFIRMED", "IN_PROGRESS"] as const;
const reschedulableAppointmentStatuses = ["SCHEDULED", "CONFIRMED"] as const;
const schedulableWorkOrderStatuses = ["APPROVED", "SCHEDULED"] as const;

const technicianAdminSelect = {
  id: true,
  bio: true,
  experienceYears: true,
  hourlyRate: true,
  isAvailable: true,
  createdAt: true,
  updatedAt: true,
  user: { select: { id: true, firstName: true, lastName: true, email: true } },
  skills: {
    select: {
      proficiency: true,
      skill: { select: { id: true, name: true, description: true } },
    },
    orderBy: { skill: { name: "asc" } },
  },
} satisfies Prisma.TechnicianProfileSelect;

const assignmentAdminSelect = {
  id: true,
  workOrderId: true,
  technicianProfileId: true,
  assignedById: true,
  status: true,
  assignedAt: true,
  respondedAt: true,
  completedAt: true,
  endedAt: true,
  notes: true,
  technician: {
    select: {
      id: true,
      user: { select: { id: true, firstName: true, lastName: true, email: true } },
    },
  },
  workOrder: {
    select: { id: true, workOrderNumber: true, status: true, serviceNameSnapshot: true },
  },
} satisfies Prisma.AssignmentSelect;

const assignmentTechnicianSelect = {
  id: true,
  workOrderId: true,
  technicianProfileId: true,
  status: true,
  assignedAt: true,
  respondedAt: true,
  completedAt: true,
  endedAt: true,
  notes: true,
  workOrder: {
    select: { id: true, workOrderNumber: true, status: true, serviceNameSnapshot: true },
  },
} satisfies Prisma.AssignmentSelect;

const appointmentSelect = {
  id: true,
  workOrderId: true,
  assignmentId: true,
  technicianProfileId: true,
  startsAt: true,
  endsAt: true,
  status: true,
  notes: true,
  cancelledAt: true,
  cancellationReason: true,
  createdAt: true,
  workOrder: {
    select: { id: true, workOrderNumber: true, serviceNameSnapshot: true, status: true },
  },
  assignment: { select: { id: true, status: true } },
} satisfies Prisma.AppointmentSelect;

const adminAppointmentDetailSelect = {
  id: true,
  workOrderId: true,
  assignmentId: true,
  technicianProfileId: true,
  startsAt: true,
  endsAt: true,
  status: true,
  notes: true,
  cancelledAt: true,
  cancellationReason: true,
  createdAt: true,
  workOrder: {
    select: {
      id: true,
      serviceNameSnapshot: true,
      status: true,
      addressSnapshot: true,
      customer: {
        select: {
          id: true,
          user: { select: { firstName: true, lastName: true, email: true } },
        },
      },
    },
  },
  technician: {
    select: {
      id: true,
      user: { select: { firstName: true, lastName: true, email: true } },
    },
  },
  assignment: { select: { id: true, status: true } },
} satisfies Prisma.AppointmentSelect;

function notFound(kind: "work order" | "assignment" | "appointment" | "technician"): AppError {
  const code = kind.toUpperCase().replaceAll(" ", "_");
  return new AppError(
    `${kind[0]?.toUpperCase()}${kind.slice(1)} was not found.`,
    404,
    `${code}_NOT_FOUND`,
  );
}

function conflict(message: string, code = "SCHEDULING_CONFLICT"): AppError {
  return new AppError(message, 409, code);
}

function isPrismaCode(error: unknown, code: string): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === code;
}

function isAssignmentConstraintError(error: unknown): boolean {
  return isPrismaCode(error, "P2002") || isPrismaCode(error, "P2004");
}

function isAppointmentConstraintError(error: unknown): boolean {
  return isPrismaCode(error, "P2002") || isPrismaCode(error, "P2004");
}

async function withSerializableRetry<T>(
  prisma: SchedulingPrisma,
  operation: (transaction: Prisma.TransactionClient) => Promise<T>,
): Promise<T> {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      return await prisma.$transaction(operation, {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
      });
    } catch (error) {
      if (!isPrismaCode(error, "P2034")) throw error;
      if (attempt === 2) {
        throw conflict(
          "The scheduling data changed concurrently. Try again.",
          "SCHEDULING_WRITE_CONFLICT",
        );
      }
    }
  }
  throw conflict("The scheduling operation could not be completed.", "SCHEDULING_WRITE_CONFLICT");
}

async function activeTechnician(
  prisma: Prisma.TransactionClient | SchedulingPrisma,
  technicianProfileId: string,
  requireAvailable: boolean,
) {
  const technician = await prisma.technicianProfile.findFirst({
    where: {
      id: technicianProfileId,
      deletedAt: null,
      user: { is: { role: "TECHNICIAN", status: "ACTIVE", deletedAt: null } },
    },
    select: { id: true, isAvailable: true },
  });
  if (!technician) throw notFound("technician");
  if (requireAvailable && !technician.isAvailable) {
    throw conflict(
      "The technician is not available for new assignments.",
      "TECHNICIAN_UNAVAILABLE",
    );
  }
  return technician;
}

const weekdayNumbers: Readonly<Record<string, number>> = {
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
};

type LocalDateTimeParts = {
  year: number;
  month: number;
  day: number;
  dayOfWeek: number;
  hour: number;
  minute: number;
  second: number;
};

const localFormatters = new Map<string, Intl.DateTimeFormat>();

function localDateTimeParts(instant: Date, timezone: string): LocalDateTimeParts {
  let formatter = localFormatters.get(timezone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat("en-US", {
      timeZone: timezone,
      weekday: "short",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
    });
    localFormatters.set(timezone, formatter);
  }
  const values = new Map(formatter.formatToParts(instant).map((part) => [part.type, part.value]));
  const weekday = values.get("weekday");
  const dayOfWeek = weekday === undefined ? undefined : weekdayNumbers[weekday];
  const year = Number(values.get("year"));
  const month = Number(values.get("month"));
  const day = Number(values.get("day"));
  const hour = Number(values.get("hour"));
  const minute = Number(values.get("minute"));
  const second = Number(values.get("second"));
  if (
    dayOfWeek === undefined ||
    ![year, month, day, hour, minute, second].every(Number.isInteger)
  ) {
    throw conflict(
      "Technician availability timezone could not be evaluated.",
      "INVALID_AVAILABILITY_TIMEZONE",
    );
  }
  return { year, month, day, dayOfWeek, hour, minute, second };
}

function localDateKey(parts: LocalDateTimeParts): string {
  return `${parts.year}-${parts.month}-${parts.day}`;
}

function localMinute(parts: LocalDateTimeParts, instant: Date): number {
  return parts.hour * 60 + parts.minute + parts.second / 60 + instant.getUTCMilliseconds() / 60_000;
}

function utcOffsetMilliseconds(instant: Date, timezone: string): number {
  const parts = localDateTimeParts(instant, timezone);
  const wholeSecond = Math.floor(instant.getTime() / 1_000) * 1_000;
  const localAsUtc = new Date(0);
  localAsUtc.setUTCFullYear(parts.year, parts.month - 1, parts.day);
  localAsUtc.setUTCHours(parts.hour, parts.minute, parts.second, 0);
  return localAsUtc.getTime() - wholeSecond;
}

function hasUtcOffsetTransition(start: Date, end: Date, timezone: string): boolean {
  const initialProbe = new Date(start.getTime() - 1);
  let previousOffset = utcOffsetMilliseconds(initialProbe, timezone);
  let cursor = start.getTime();
  const finalTime = end.getTime() - 1;
  if (finalTime < cursor) return false;
  const scanIntervalMilliseconds = 60_000;
  while (cursor < finalTime) {
    cursor = Math.min(cursor + scanIntervalMilliseconds, finalTime);
    const currentOffset = utcOffsetMilliseconds(new Date(cursor), timezone);
    if (currentOffset !== previousOffset) return true;
    previousOffset = currentOffset;
  }
  return false;
}

function nextLocalDayBoundary(start: Date, end: Date, timezone: string, dateKey: string): Date {
  const endKey = localDateKey(localDateTimeParts(end, timezone));
  if (endKey === dateKey) return end;

  let low = start.getTime();
  let high = end.getTime();
  while (high - low > 1) {
    const middle = Math.floor((low + high) / 2);
    const middleKey = localDateKey(localDateTimeParts(new Date(middle), timezone));
    if (middleKey === dateKey) low = middle;
    else high = middle;
  }
  return new Date(high);
}

function isCoveredByAvailability(
  startsAt: Date,
  endsAt: Date,
  timezone: string,
  availability: readonly TechnicianAvailability[],
): boolean {
  let cursor = startsAt;
  while (cursor < endsAt) {
    const localStart = localDateTimeParts(cursor, timezone);
    const dayEnd = nextLocalDayBoundary(cursor, endsAt, timezone, localDateKey(localStart));
    const startMinute = localMinute(localStart, cursor);
    const endsAtLocalDate = localDateKey(localDateTimeParts(dayEnd, timezone));
    const endMinute =
      endsAtLocalDate === localDateKey(localStart)
        ? localMinute(localDateTimeParts(dayEnd, timezone), dayEnd)
        : 1440;
    const intervals = availability
      .filter((window) => window.timezone === timezone && window.dayOfWeek === localStart.dayOfWeek)
      .map((window) => ({ start: window.startMinute, end: window.endMinute }))
      .sort((left, right) => left.start - right.start || left.end - right.end);
    let mergedStart: number | undefined;
    let mergedEnd: number | undefined;
    let covered = false;
    for (const interval of intervals) {
      if (mergedStart === undefined || mergedEnd === undefined) {
        mergedStart = interval.start;
        mergedEnd = interval.end;
      } else if (interval.start <= mergedEnd) {
        mergedEnd = Math.max(mergedEnd, interval.end);
      } else {
        if (startMinute >= mergedStart && endMinute <= mergedEnd) {
          covered = true;
          break;
        }
        mergedStart = interval.start;
        mergedEnd = interval.end;
      }
      if (startMinute >= mergedStart && endMinute <= mergedEnd) {
        covered = true;
        break;
      }
    }
    if (!covered) return false;
    if (hasUtcOffsetTransition(cursor, dayEnd, timezone)) {
      throw conflict(
        "Appointments cannot cross a daylight saving or timezone offset transition.",
        "APPOINTMENT_DST_TRANSITION",
      );
    }
    cursor = dayEnd;
  }
  return true;
}

function assertValidAppointmentDuration(startsAt: Date, endsAt: Date): void {
  const duration = endsAt.getTime() - startsAt.getTime();
  if (!Number.isFinite(duration) || duration <= 0) {
    throw new AppError(
      "Appointment end time must be later than start time.",
      400,
      "INVALID_APPOINTMENT_DURATION",
    );
  }
  if (duration > MAX_APPOINTMENT_DURATION_MS) {
    throw new AppError(
      `Appointment duration cannot exceed ${MAX_APPOINTMENT_DURATION_HOURS} hours.`,
      400,
      "APPOINTMENT_DURATION_EXCEEDED",
    );
  }
}

function parseAvailabilityWindows(
  rows: readonly {
    dayOfWeek: number;
    startMinute: number;
    endMinute: number;
    timezone: string;
  }[],
): TechnicianAvailability[] {
  const parsedWindows = rows.map((window) =>
    technicianAvailabilitySchema.safeParse({
      dayOfWeek: window.dayOfWeek,
      startMinute: window.startMinute,
      endMinute: window.endMinute,
      timezone: window.timezone,
    }),
  );
  if (parsedWindows.some((result) => !result.success)) {
    throw conflict(
      "The technician has an invalid availability configuration.",
      "TECHNICIAN_AVAILABILITY_INVALID",
    );
  }
  return parsedWindows.flatMap((result) => (result.success ? [result.data] : []));
}

async function ensureTechnicianCanSchedule(
  transaction: Prisma.TransactionClient,
  technicianProfileId: string,
  startsAt: Date,
  endsAt: Date,
): Promise<void> {
  const technician = await transaction.technicianProfile.findFirst({
    where: {
      id: technicianProfileId,
      deletedAt: null,
      user: { is: { role: "TECHNICIAN", status: "ACTIVE", deletedAt: null } },
    },
    select: {
      id: true,
      isAvailable: true,
      availability: {
        select: { dayOfWeek: true, startMinute: true, endMinute: true, timezone: true },
        orderBy: [{ dayOfWeek: "asc" }, { startMinute: "asc" }],
      },
    },
  });
  if (!technician) throw notFound("technician");
  if (!technician.isAvailable) {
    throw conflict("The technician is not available for scheduling.", "TECHNICIAN_UNAVAILABLE");
  }
  if (technician.availability.length === 0) {
    throw conflict(
      "The technician has no configured availability windows.",
      "TECHNICIAN_AVAILABILITY_NOT_CONFIGURED",
    );
  }

  const availability = parseAvailabilityWindows(technician.availability);
  const timezones = [...new Set(availability.map((window) => window.timezone))];
  const matches = timezones.some((timezone) =>
    isCoveredByAvailability(startsAt, endsAt, timezone, availability),
  );
  if (!matches) {
    throw conflict(
      "The full appointment must fit within the technician's configured availability.",
      "TECHNICIAN_OUTSIDE_AVAILABILITY",
    );
  }
}

async function profileForUser(prisma: SchedulingPrisma, userId: string): Promise<string> {
  const profile = await prisma.technicianProfile.findFirst({
    where: {
      userId,
      deletedAt: null,
      user: { is: { role: "TECHNICIAN", status: "ACTIVE", deletedAt: null } },
    },
    select: { id: true },
  });
  if (!profile) throw notFound("technician");
  return profile.id;
}

async function requireSchedulableWorkOrder(
  transaction: Prisma.TransactionClient,
  workOrderId: string,
) {
  const workOrder = await transaction.workOrder.findFirst({
    where: { id: workOrderId, deletedAt: null },
    select: { id: true, status: true, workOrderNumber: true },
  });
  if (!workOrder) throw notFound("work order");
  if (
    !schedulableWorkOrderStatuses.includes(
      workOrder.status as (typeof schedulableWorkOrderStatuses)[number],
    )
  ) {
    throw conflict(
      "Only approved or scheduled work orders can be assigned or scheduled.",
      "INVALID_WORK_ORDER_TRANSITION",
    );
  }
  return workOrder;
}

async function ensureNoAppointmentOverlap(
  transaction: Prisma.TransactionClient,
  technicianProfileId: string,
  startsAt: Date,
  endsAt: Date,
  excludedAppointmentId?: string,
): Promise<void> {
  const overlap = await transaction.appointment.findFirst({
    where: {
      technicianProfileId,
      status: { in: [...activeAppointmentStatuses] },
      startsAt: { lt: endsAt },
      endsAt: { gt: startsAt },
      ...(excludedAppointmentId ? { id: { not: excludedAppointmentId } } : {}),
    },
    select: { id: true },
  });
  if (overlap) {
    throw conflict("The technician already has an overlapping appointment.", "APPOINTMENT_OVERLAP");
  }
}

export function createSchedulingService(dependencies: SchedulingDependencies) {
  const auditLogger = dependencies.auditLogger ?? auditService;
  const notificationWriter = dependencies.notificationWriter ?? notificationService;
  return {
    async listTechnicians(query: DiscoveryQuery) {
      const where: Prisma.TechnicianProfileWhereInput = {
        deletedAt: null,
        user: { is: { role: "TECHNICIAN", status: "ACTIVE", deletedAt: null } },
        ...(query.isAvailable === undefined ? {} : { isAvailable: query.isAvailable }),
        ...(query.skillId ? { skills: { some: { skillId: query.skillId } } } : {}),
        ...(query.search
          ? {
              user: {
                is: {
                  role: "TECHNICIAN",
                  status: "ACTIVE",
                  deletedAt: null,
                  OR: [
                    { firstName: { contains: query.search, mode: "insensitive" } },
                    { lastName: { contains: query.search, mode: "insensitive" } },
                  ],
                },
              },
            }
          : {}),
      };
      const orderBy: Prisma.TechnicianProfileOrderByWithRelationInput[] =
        query.sortBy === "experienceYears"
          ? [{ experienceYears: query.sortOrder }, { id: "asc" }]
          : [{ user: { firstName: query.sortOrder } }, { id: "asc" }];
      const prisma = dependencies.getPrismaClient();
      const [items, totalItems] = await Promise.all([
        prisma.technicianProfile.findMany({
          where,
          select: technicianAdminSelect,
          orderBy,
          skip: (query.page - 1) * query.pageSize,
          take: query.pageSize,
        }),
        prisma.technicianProfile.count({ where }),
      ]);
      return { items, page: query.page, pageSize: query.pageSize, totalItems };
    },
    async getTechnician(technicianProfileId: string) {
      const technician = await dependencies.getPrismaClient().technicianProfile.findFirst({
        where: {
          id: technicianProfileId,
          deletedAt: null,
          user: { is: { role: "TECHNICIAN", status: "ACTIVE", deletedAt: null } },
        },
        select: {
          ...technicianAdminSelect,
          availability: {
            select: {
              id: true,
              dayOfWeek: true,
              startMinute: true,
              endMinute: true,
              timezone: true,
            },
            orderBy: [{ dayOfWeek: "asc" }, { startMinute: "asc" }],
          },
        },
      });
      if (!technician) throw notFound("technician");
      parseAvailabilityWindows(technician.availability);
      return technician;
    },
    async getTechnicianAvailability(technicianProfileId: string) {
      const technician = await dependencies.getPrismaClient().technicianProfile.findFirst({
        where: {
          id: technicianProfileId,
          deletedAt: null,
          user: { is: { role: "TECHNICIAN", status: "ACTIVE", deletedAt: null } },
        },
        select: {
          id: true,
          availability: {
            select: {
              id: true,
              dayOfWeek: true,
              startMinute: true,
              endMinute: true,
              timezone: true,
            },
            orderBy: [{ dayOfWeek: "asc" }, { startMinute: "asc" }],
          },
        },
      });
      if (!technician) throw notFound("technician");
      parseAvailabilityWindows(technician.availability);
      return { technicianProfileId: technician.id, availability: technician.availability };
    },
    async createTechnicianAvailability(technicianProfileId: string, input: TechnicianAvailability) {
      const prisma = dependencies.getPrismaClient();
      const technician = await prisma.technicianProfile.findFirst({
        where: {
          id: technicianProfileId,
          deletedAt: null,
          user: { is: { role: "TECHNICIAN", status: "ACTIVE", deletedAt: null } },
        },
        select: {
          id: true,
          availability: {
            select: {
              id: true,
              dayOfWeek: true,
              startMinute: true,
              endMinute: true,
              timezone: true,
            },
          },
        },
      });
      if (!technician) throw notFound("technician");

      const duplicate = technician.availability.some(
        (existing) =>
          existing.dayOfWeek === input.dayOfWeek &&
          existing.timezone === input.timezone &&
          existing.startMinute === input.startMinute &&
          existing.endMinute === input.endMinute,
      );
      if (duplicate) {
        throw conflict(
          "An identical availability window already exists for this technician.",
          "TECHNICIAN_AVAILABILITY_DUPLICATE",
        );
      }

      const overlapping = technician.availability.some(
        (existing) =>
          existing.dayOfWeek === input.dayOfWeek &&
          existing.timezone === input.timezone &&
          input.startMinute < existing.endMinute &&
          input.endMinute > existing.startMinute,
      );
      if (overlapping) {
        throw conflict(
          "The availability window overlaps an existing window for this technician.",
          "TECHNICIAN_AVAILABILITY_OVERLAP",
        );
      }

      return prisma.technicianAvailability.create({
        data: {
          technicianProfileId: technician.id,
          dayOfWeek: input.dayOfWeek,
          startMinute: input.startMinute,
          endMinute: input.endMinute,
          timezone: input.timezone,
        },
        select: {
          id: true,
          technicianProfileId: true,
          dayOfWeek: true,
          startMinute: true,
          endMinute: true,
          timezone: true,
          createdAt: true,
          updatedAt: true,
        },
      });
    },
    async updateTechnicianAvailability(
      technicianProfileId: string,
      availabilityId: string,
      input: TechnicianAvailability,
    ) {
      const prisma = dependencies.getPrismaClient();
      const technician = await prisma.technicianProfile.findFirst({
        where: {
          id: technicianProfileId,
          deletedAt: null,
          user: { is: { role: "TECHNICIAN", status: "ACTIVE", deletedAt: null } },
        },
        select: {
          id: true,
          availability: {
            select: {
              id: true,
              dayOfWeek: true,
              startMinute: true,
              endMinute: true,
              timezone: true,
            },
          },
        },
      });
      if (!technician) throw notFound("technician");

      const current = technician.availability.find((row) => row.id === availabilityId);
      if (!current) {
        throw new AppError(
          "Availability window was not found.",
          404,
          "TECHNICIAN_AVAILABILITY_NOT_FOUND",
        );
      }

      const others = technician.availability.filter((row) => row.id !== availabilityId);
      const duplicate = others.some(
        (existing) =>
          existing.dayOfWeek === input.dayOfWeek &&
          existing.timezone === input.timezone &&
          existing.startMinute === input.startMinute &&
          existing.endMinute === input.endMinute,
      );
      if (duplicate) {
        throw conflict(
          "An identical availability window already exists for this technician.",
          "TECHNICIAN_AVAILABILITY_DUPLICATE",
        );
      }

      const overlapping = others.some(
        (existing) =>
          existing.dayOfWeek === input.dayOfWeek &&
          existing.timezone === input.timezone &&
          input.startMinute < existing.endMinute &&
          input.endMinute > existing.startMinute,
      );
      if (overlapping) {
        throw conflict(
          "The availability window overlaps an existing window for this technician.",
          "TECHNICIAN_AVAILABILITY_OVERLAP",
        );
      }

      return prisma.technicianAvailability.update({
        where: { id: availabilityId },
        data: {
          dayOfWeek: input.dayOfWeek,
          startMinute: input.startMinute,
          endMinute: input.endMinute,
          timezone: input.timezone,
        },
        select: {
          id: true,
          technicianProfileId: true,
          dayOfWeek: true,
          startMinute: true,
          endMinute: true,
          timezone: true,
          createdAt: true,
          updatedAt: true,
        },
      });
    },
    async deleteTechnicianAvailability(technicianProfileId: string, availabilityId: string) {
      const prisma = dependencies.getPrismaClient();
      const deleted = await prisma.technicianAvailability.deleteMany({
        where: {
          id: availabilityId,
          technicianProfileId,
          technician: {
            deletedAt: null,
            user: { is: { role: "TECHNICIAN", status: "ACTIVE", deletedAt: null } },
          },
        },
      });
      if (deleted.count !== 1) {
        throw new AppError(
          "Availability window was not found.",
          404,
          "TECHNICIAN_AVAILABILITY_NOT_FOUND",
        );
      }
      return { id: availabilityId, technicianProfileId, deleted: true };
    },
    async createAssignment(
      workOrderId: string,
      adminUserId: string,
      input: AssignmentInput,
      auditContext?: AuditContext,
    ) {
      const prisma = dependencies.getPrismaClient();
      try {
        const assignment = await withSerializableRetry(prisma, async (transaction) => {
          await requireSchedulableWorkOrder(transaction, workOrderId);
          await activeTechnician(transaction, input.technicianProfileId, true);
          const activeAssignment = await transaction.assignment.findFirst({
            where: { workOrderId, status: { in: [...activeAssignmentStatuses] } },
            select: { id: true },
          });
          if (activeAssignment) {
            throw conflict(
              "This work order already has an active assignment.",
              "ACTIVE_ASSIGNMENT_EXISTS",
            );
          }
          return transaction.assignment.create({
            data: {
              workOrderId,
              technicianProfileId: input.technicianProfileId,
              assignedById: adminUserId,
              status: "PENDING",
              ...(input.notes === undefined ? {} : { notes: input.notes }),
            },
            select: assignmentAdminSelect,
          });
        });
        await auditLogger.log(
          {
            actorId: auditContext?.actorId ?? adminUserId,
            action: "ASSIGNMENT_CREATED",
            entityType: "Assignment",
            entityId: assignment.id,
            metadata: {
              workOrderId,
              technicianProfileId: input.technicianProfileId,
              status: assignment.status,
            },
            requestId: auditContext?.requestId ?? null,
            ipAddress: auditContext?.ipAddress ?? null,
          },
          prisma,
        );
        const techUserId =
          assignment.technician?.user?.id ??
          (await resolveTechnicianUserId(prisma, input.technicianProfileId));
        if (techUserId) {
          await notificationWriter.notify(
            {
              userId: techUserId,
              type: "ASSIGNMENT",
              title: "New work order assigned",
              body: "A work order has been assigned to you and is awaiting your response.",
              eventKey: `ASSIGNMENT_CREATED:${assignment.id}`,
              data: { workOrderId, assignmentId: assignment.id },
            },
            prisma,
          );
        }
        return assignment;
      } catch (error) {
        if (isAssignmentConstraintError(error)) {
          throw conflict(
            "This work order already has an active assignment.",
            "ACTIVE_ASSIGNMENT_EXISTS",
          );
        }
        throw error;
      }
    },
    async listWorkOrderAssignments(workOrderId: string, query: AdminAssignmentQuery) {
      const prisma = dependencies.getPrismaClient();
      const workOrder = await prisma.workOrder.findFirst({
        where: { id: workOrderId, deletedAt: null },
        select: { id: true },
      });
      if (!workOrder) throw notFound("work order");
      const where: Prisma.AssignmentWhereInput = {
        workOrderId,
        ...(query.status ? { status: query.status } : {}),
      };
      const [items, totalItems] = await Promise.all([
        prisma.assignment.findMany({
          where,
          select: assignmentAdminSelect,
          orderBy: [{ assignedAt: "desc" }, { id: "asc" }],
          skip: (query.page - 1) * query.pageSize,
          take: query.pageSize,
        }),
        prisma.assignment.count({ where }),
      ]);
      return { items, page: query.page, pageSize: query.pageSize, totalItems };
    },
    async reassignAssignment(
      assignmentId: string,
      adminUserId: string,
      input: ReassignmentInput,
      auditContext?: AuditContext,
    ) {
      const prisma = dependencies.getPrismaClient();
      try {
        const outcome = await withSerializableRetry(prisma, async (transaction) => {
          const oldAssignment = await transaction.assignment.findFirst({
            where: { id: assignmentId, status: { in: [...activeAssignmentStatuses] } },
            select: {
              id: true,
              workOrderId: true,
              technicianProfileId: true,
              status: true,
              workOrder: { select: { status: true, deletedAt: true } },
            },
          });
          if (!oldAssignment || oldAssignment.workOrder.deletedAt !== null)
            throw notFound("assignment");
          if (
            !schedulableWorkOrderStatuses.includes(
              oldAssignment.workOrder.status as (typeof schedulableWorkOrderStatuses)[number],
            )
          ) {
            throw conflict(
              "This work order cannot be reassigned in its current status.",
              "INVALID_WORK_ORDER_TRANSITION",
            );
          }
          if (oldAssignment.technicianProfileId === input.technicianProfileId) {
            throw conflict(
              "Choose a different technician for reassignment.",
              "TECHNICIAN_UNCHANGED",
            );
          }
          await activeTechnician(transaction, input.technicianProfileId, true);

          const activeAppointments = await transaction.appointment.findMany({
            where: {
              assignmentId,
              status: { in: [...activeAppointmentStatuses] },
            },
            select: { id: true, status: true },
          });
          if (activeAppointments.some((appointment) => appointment.status === "IN_PROGRESS")) {
            throw conflict(
              "An in-progress appointment prevents reassignment.",
              "APPOINTMENT_IN_PROGRESS",
            );
          }

          const now = new Date();
          if (activeAppointments.length > 0) {
            await transaction.appointment.updateMany({
              where: { id: { in: activeAppointments.map((appointment) => appointment.id) } },
              data: {
                status: "CANCELLED",
                cancelledAt: now,
                cancellationReason: "Technician reassigned by administrator.",
              },
            });
          }
          const ended = await transaction.assignment.updateMany({
            where: { id: assignmentId, status: { in: [...activeAssignmentStatuses] } },
            data: { status: "CANCELLED", endedAt: now },
          });
          if (ended.count !== 1) {
            throw conflict("The assignment changed concurrently.", "ASSIGNMENT_CONFLICT");
          }
          const created = await transaction.assignment.create({
            data: {
              workOrderId: oldAssignment.workOrderId,
              technicianProfileId: input.technicianProfileId,
              assignedById: adminUserId,
              status: "PENDING",
              ...(input.notes === undefined ? {} : { notes: input.notes }),
            },
            select: assignmentAdminSelect,
          });
          return {
            created,
            workOrderId: oldAssignment.workOrderId,
            previousTechnicianProfileId: oldAssignment.technicianProfileId,
            cancelledAppointmentIds: activeAppointments.map((appointment) => appointment.id),
          };
        });
        const actorId = auditContext?.actorId ?? adminUserId;
        await auditLogger.log(
          {
            actorId,
            action: "ASSIGNMENT_REASSIGNED",
            entityType: "Assignment",
            entityId: outcome.created.id,
            metadata: {
              workOrderId: outcome.workOrderId,
              previousAssignmentId: assignmentId,
              previousTechnicianProfileId: outcome.previousTechnicianProfileId,
              newTechnicianProfileId: input.technicianProfileId,
              cancelledAppointmentsCount: outcome.cancelledAppointmentIds.length,
            },
            requestId: auditContext?.requestId ?? null,
            ipAddress: auditContext?.ipAddress ?? null,
          },
          prisma,
        );
        for (const appointmentId of outcome.cancelledAppointmentIds) {
          await auditLogger.log(
            {
              actorId,
              action: "APPOINTMENT_CANCELLED",
              entityType: "Appointment",
              entityId: appointmentId,
              metadata: {
                workOrderId: outcome.workOrderId,
                reason: "assignment_reassigned",
              },
              requestId: auditContext?.requestId ?? null,
              ipAddress: auditContext?.ipAddress ?? null,
            },
            prisma,
          );
        }
        const [newTechUserId, previousTechUserId, reassignedCustomerUserId] = await Promise.all([
          outcome.created.technician?.user?.id ??
            resolveTechnicianUserId(prisma, input.technicianProfileId),
          resolveTechnicianUserId(prisma, outcome.previousTechnicianProfileId),
          resolveWorkOrderCustomerUserId(prisma, outcome.workOrderId),
        ]);
        if (newTechUserId) {
          await notificationWriter.notify(
            {
              userId: newTechUserId,
              type: "ASSIGNMENT",
              title: "New work order assigned",
              body: "A work order has been reassigned to you and is awaiting your response.",
              eventKey: `ASSIGNMENT_CREATED:${outcome.created.id}`,
              data: { workOrderId: outcome.workOrderId, assignmentId: outcome.created.id },
            },
            prisma,
          );
        }
        if (previousTechUserId) {
          await notificationWriter.notify(
            {
              userId: previousTechUserId,
              type: "ASSIGNMENT",
              title: "Work order reassigned",
              body: "Your assignment for a work order has been reassigned to another technician.",
              eventKey: `ASSIGNMENT_REASSIGNED_AWAY:${assignmentId}`,
              data: { workOrderId: outcome.workOrderId, assignmentId },
            },
            prisma,
          );
        }
        for (const appointmentId of outcome.cancelledAppointmentIds) {
          for (const recipientId of [previousTechUserId, reassignedCustomerUserId]) {
            if (!recipientId) continue;
            await notificationWriter.notify(
              {
                userId: recipientId,
                type: "APPOINTMENT",
                title: "Appointment cancelled",
                body: "An appointment was cancelled because the technician assignment was reassigned.",
                eventKey: `APPOINTMENT_CANCELLED:${appointmentId}`,
                data: {
                  workOrderId: outcome.workOrderId,
                  appointmentId,
                  reason: "assignment_reassigned",
                },
              },
              prisma,
            );
          }
        }
        return outcome.created;
      } catch (error) {
        if (isAssignmentConstraintError(error)) {
          throw conflict(
            "This work order already has an active assignment.",
            "ACTIVE_ASSIGNMENT_EXISTS",
          );
        }
        throw error;
      }
    },
    async unassignAssignment(
      assignmentId: string,
      adminUserId: string,
      input: UnassignmentInput,
      auditContext?: AuditContext,
    ) {
      const prisma = dependencies.getPrismaClient();
      const outcome = await withSerializableRetry(prisma, async (transaction) => {
        const assignment = await transaction.assignment.findFirst({
          where: { id: assignmentId },
          select: {
            ...assignmentAdminSelect,
            workOrder: {
              select: {
                id: true,
                workOrderNumber: true,
                status: true,
                serviceNameSnapshot: true,
                deletedAt: true,
              },
            },
          },
        });
        if (!assignment || assignment.workOrder.deletedAt !== null) {
          throw notFound("assignment");
        }
        if (
          !activeAssignmentStatuses.includes(
            assignment.status as (typeof activeAssignmentStatuses)[number],
          )
        ) {
          throw conflict(
            "Only active pending or accepted assignments can be removed.",
            "ASSIGNMENT_NOT_REMOVABLE",
          );
        }
        if (
          !schedulableWorkOrderStatuses.includes(
            assignment.workOrder.status as (typeof schedulableWorkOrderStatuses)[number],
          )
        ) {
          throw conflict(
            "Assignments cannot be removed when work is in progress, completed, or cancelled.",
            "INVALID_WORK_ORDER_TRANSITION",
          );
        }

        const activeAppointments = await transaction.appointment.findMany({
          where: {
            assignmentId,
            status: { in: [...activeAppointmentStatuses] },
          },
          select: { id: true, status: true },
        });
        if (activeAppointments.some((appointment) => appointment.status === "IN_PROGRESS")) {
          throw conflict(
            "An in-progress appointment prevents removing this assignment.",
            "APPOINTMENT_IN_PROGRESS",
          );
        }

        const now = new Date();
        if (activeAppointments.length > 0) {
          await transaction.appointment.updateMany({
            where: { id: { in: activeAppointments.map((appointment) => appointment.id) } },
            data: {
              status: "CANCELLED",
              cancelledAt: now,
              cancellationReason: input.note ?? "Technician unassigned by administrator.",
            },
          });
        }
        const ended = await transaction.assignment.updateMany({
          where: { id: assignmentId, status: { in: [...activeAssignmentStatuses] } },
          data: { status: "CANCELLED", endedAt: now },
        });
        if (ended.count !== 1) {
          throw conflict("The assignment changed concurrently.", "ASSIGNMENT_CONFLICT");
        }
        const updated = await transaction.assignment.findUnique({
          where: { id: assignmentId },
          select: assignmentAdminSelect,
        });
        if (!updated) throw notFound("assignment");
        return {
          updated,
          previousStatus: assignment.status,
          workOrderId: assignment.workOrderId,
          technicianProfileId: assignment.technicianProfileId,
          cancelledAppointmentIds: activeAppointments.map((appointment) => appointment.id),
        };
      });

      const actorId = auditContext?.actorId ?? adminUserId;
      await auditLogger.log(
        {
          actorId,
          action: "ASSIGNMENT_UNASSIGNED",
          entityType: "Assignment",
          entityId: assignmentId,
          metadata: {
            workOrderId: outcome.workOrderId,
            technicianProfileId: outcome.technicianProfileId,
            previousStatus: outcome.previousStatus,
            note: input.note ?? null,
            cancelledAppointmentsCount: outcome.cancelledAppointmentIds.length,
          },
          requestId: auditContext?.requestId ?? null,
          ipAddress: auditContext?.ipAddress ?? null,
        },
        prisma,
      );
      for (const appointmentId of outcome.cancelledAppointmentIds) {
        await auditLogger.log(
          {
            actorId,
            action: "APPOINTMENT_CANCELLED",
            entityType: "Appointment",
            entityId: appointmentId,
            metadata: {
              workOrderId: outcome.workOrderId,
              reason: "assignment_unassigned",
            },
            requestId: auditContext?.requestId ?? null,
            ipAddress: auditContext?.ipAddress ?? null,
          },
          prisma,
        );
      }

      const techUserId =
        outcome.updated.technician?.user?.id ??
        (await resolveTechnicianUserId(prisma, outcome.technicianProfileId));
      if (techUserId) {
        await notificationWriter.notify(
          {
            userId: techUserId,
            type: "ASSIGNMENT",
            title: "Assignment removed",
            body: "An administrator removed you from a work order assignment.",
            eventKey: `ASSIGNMENT_UNASSIGNED:${assignmentId}`,
            data: { workOrderId: outcome.workOrderId, assignmentId },
          },
          prisma,
        );
      }
      return outcome.updated;
    },
    async listMyAssignments(userId: string, query: AssignmentQuery) {
      const technicianProfileId = await profileForUser(dependencies.getPrismaClient(), userId);
      const where: Prisma.AssignmentWhereInput = {
        technicianProfileId,
        ...(query.status ? { status: query.status } : {}),
      };
      const prisma = dependencies.getPrismaClient();
      const [items, totalItems] = await Promise.all([
        prisma.assignment.findMany({
          where,
          select: assignmentTechnicianSelect,
          orderBy: [{ assignedAt: "desc" }, { id: "asc" }],
          skip: (query.page - 1) * query.pageSize,
          take: query.pageSize,
        }),
        prisma.assignment.count({ where }),
      ]);
      return { items, page: query.page, pageSize: query.pageSize, totalItems };
    },
    async respondToAssignment(userId: string, assignmentId: string, accepted: boolean) {
      const prisma = dependencies.getPrismaClient();
      const technicianProfileId = await profileForUser(prisma, userId);
      return prisma.$transaction(async (transaction) => {
        const now = new Date();
        const update = await transaction.assignment.updateMany({
          where: {
            id: assignmentId,
            technicianProfileId,
            status: "PENDING",
          },
          data: {
            status: accepted ? "ACCEPTED" : "DECLINED",
            respondedAt: now,
            ...(accepted ? {} : { endedAt: now }),
          },
        });
        if (update.count !== 1) {
          const assignment = await transaction.assignment.findFirst({
            where: { id: assignmentId, technicianProfileId },
            select: { id: true },
          });
          if (!assignment) throw notFound("assignment");
          throw conflict(
            "Only pending assignments can be accepted or declined.",
            "INVALID_ASSIGNMENT_TRANSITION",
          );
        }
        return transaction.assignment.findUnique({
          where: { id: assignmentId },
          select: assignmentTechnicianSelect,
        });
      });
    },
    async createAppointment(
      workOrderId: string,
      adminUserId: string,
      input: AppointmentInput,
      auditContext?: AuditContext,
    ) {
      assertValidAppointmentDuration(input.startsAt, input.endsAt);
      const prisma = dependencies.getPrismaClient();
      try {
        const outcome = await withSerializableRetry(prisma, async (transaction) => {
          const workOrder = await requireSchedulableWorkOrder(transaction, workOrderId);
          const assignment = await transaction.assignment.findFirst({
            where: {
              id: input.assignmentId,
              workOrderId,
              status: "ACCEPTED",
            },
            select: { id: true, technicianProfileId: true },
          });
          if (!assignment) {
            throw conflict(
              "Appointment requires an accepted active assignment for this work order.",
              "INVALID_APPOINTMENT_ASSIGNMENT",
            );
          }
          await ensureTechnicianCanSchedule(
            transaction,
            assignment.technicianProfileId,
            input.startsAt,
            input.endsAt,
          );
          await ensureNoAppointmentOverlap(
            transaction,
            assignment.technicianProfileId,
            input.startsAt,
            input.endsAt,
          );

          const appointment = await transaction.appointment.create({
            data: {
              workOrderId,
              assignmentId: assignment.id,
              technicianProfileId: assignment.technicianProfileId,
              startsAt: input.startsAt,
              endsAt: input.endsAt,
              status: "SCHEDULED",
              ...(input.notes === undefined ? {} : { notes: input.notes }),
            },
            select: appointmentSelect,
          });
          const transitionedToScheduled = workOrder.status === "APPROVED";
          if (transitionedToScheduled) {
            const updated = await transaction.workOrder.updateMany({
              where: { id: workOrderId, status: "APPROVED", deletedAt: null },
              data: { status: "SCHEDULED" },
            });
            if (updated.count !== 1) {
              throw conflict("The work order changed concurrently.", "WORK_ORDER_CONFLICT");
            }
            await transaction.workOrderStatusHistory.create({
              data: {
                workOrderId,
                fromStatus: "APPROVED",
                toStatus: "SCHEDULED",
                changedById: adminUserId,
                note: "Appointment scheduled.",
              },
              select: { id: true },
            });
          }
          return { appointment, transitionedToScheduled };
        });
        const actorId = auditContext?.actorId ?? adminUserId;
        await auditLogger.log(
          {
            actorId,
            action: "APPOINTMENT_CREATED",
            entityType: "Appointment",
            entityId: outcome.appointment.id,
            metadata: {
              workOrderId,
              assignmentId: outcome.appointment.assignmentId,
              technicianProfileId: outcome.appointment.technicianProfileId,
              startsAt: outcome.appointment.startsAt.toISOString(),
              endsAt: outcome.appointment.endsAt.toISOString(),
              status: outcome.appointment.status,
            },
            requestId: auditContext?.requestId ?? null,
            ipAddress: auditContext?.ipAddress ?? null,
          },
          prisma,
        );
        if (outcome.transitionedToScheduled) {
          await auditLogger.log(
            {
              actorId,
              action: "WORK_ORDER_STATUS_CHANGED",
              entityType: "WorkOrder",
              entityId: workOrderId,
              metadata: {
                previousStatus: "APPROVED",
                newStatus: "SCHEDULED",
                appointmentId: outcome.appointment.id,
              },
              requestId: auditContext?.requestId ?? null,
              ipAddress: auditContext?.ipAddress ?? null,
            },
            prisma,
          );
        }
        const [apptTechUserId, apptCustomerUserId] = await Promise.all([
          resolveTechnicianUserId(prisma, outcome.appointment.technicianProfileId),
          resolveWorkOrderCustomerUserId(prisma, workOrderId),
        ]);
        for (const recipientId of [apptTechUserId, apptCustomerUserId]) {
          if (!recipientId) continue;
          await notificationWriter.notify(
            {
              userId: recipientId,
              type: "APPOINTMENT",
              title: "Appointment scheduled",
              body: "A service appointment has been scheduled.",
              eventKey: `APPOINTMENT_CREATED:${outcome.appointment.id}`,
              data: {
                workOrderId,
                appointmentId: outcome.appointment.id,
                startsAt: outcome.appointment.startsAt.toISOString(),
                endsAt: outcome.appointment.endsAt.toISOString(),
              },
            },
            prisma,
          );
        }
        return outcome.appointment;
      } catch (error) {
        if (isAppointmentConstraintError(error)) {
          throw conflict(
            "The technician already has an overlapping appointment.",
            "APPOINTMENT_OVERLAP",
          );
        }
        throw error;
      }
    },
    async cancelWorkOrder(
      workOrderId: string,
      adminUserId: string,
      input: CancelWorkOrderInput,
      auditContext?: AuditContext,
    ) {
      const prisma = dependencies.getPrismaClient();
      const outcome = await withSerializableRetry(prisma, async (transaction) => {
        const workOrder = await transaction.workOrder.findFirst({
          where: { id: workOrderId, deletedAt: null },
          select: { id: true, status: true },
        });
        if (!workOrder) throw notFound("work order");
        if (workOrder.status !== "SCHEDULED") {
          throw conflict(
            "Only scheduled work orders can be cancelled.",
            "INVALID_WORK_ORDER_TRANSITION",
          );
        }
        const now = new Date();
        const updated = await transaction.workOrder.updateMany({
          where: { id: workOrderId, status: "SCHEDULED", deletedAt: null },
          data: { status: "CANCELLED", cancelledAt: now },
        });
        if (updated.count !== 1)
          throw conflict("The work order changed concurrently.", "WORK_ORDER_CONFLICT");
        const cancelledAppointments = await transaction.appointment.updateMany({
          where: { workOrderId, status: { in: [...activeAppointmentStatuses] } },
          data: {
            status: "CANCELLED",
            cancelledAt: now,
            cancellationReason: "Work order cancelled by administrator.",
          },
        });
        const cancelledAssignments = await transaction.assignment.updateMany({
          where: { workOrderId, status: { in: [...activeAssignmentStatuses] } },
          data: { status: "CANCELLED", endedAt: now },
        });
        await transaction.workOrderStatusHistory.create({
          data: {
            workOrderId,
            fromStatus: "SCHEDULED",
            toStatus: "CANCELLED",
            changedById: adminUserId,
            note: input.note ?? "Work order cancelled by administrator.",
          },
          select: { id: true },
        });
        const result = await transaction.workOrder.findUnique({
          where: { id: workOrderId },
          select: { id: true, workOrderNumber: true, status: true, cancelledAt: true },
        });
        return {
          result,
          cancelledAppointmentsCount: cancelledAppointments.count,
          cancelledAssignmentsCount: cancelledAssignments.count,
        };
      });
      await auditLogger.log(
        {
          actorId: auditContext?.actorId ?? adminUserId,
          action: "WORK_ORDER_CANCELLED",
          entityType: "WorkOrder",
          entityId: workOrderId,
          metadata: {
            previousStatus: "SCHEDULED",
            newStatus: "CANCELLED",
            cancelledAppointmentsCount: outcome.cancelledAppointmentsCount,
            cancelledAssignmentsCount: outcome.cancelledAssignmentsCount,
          },
          requestId: auditContext?.requestId ?? null,
          ipAddress: auditContext?.ipAddress ?? null,
        },
        prisma,
      );
      const cancelCustomerUserId = await resolveWorkOrderCustomerUserId(prisma, workOrderId);
      if (cancelCustomerUserId) {
        await notificationWriter.notify(
          {
            userId: cancelCustomerUserId,
            type: "WORK_ORDER",
            title: "Work order cancelled",
            body: "Your scheduled work order has been cancelled by an administrator.",
            eventKey: `WORK_ORDER_CANCELLED:${workOrderId}`,
            data: {
              workOrderId,
              cancelledAppointmentsCount: outcome.cancelledAppointmentsCount,
            },
          },
          prisma,
        );
      }
      return outcome.result;
    },
    async listWorkOrderAppointments(workOrderId: string, query: AdminAppointmentQuery) {
      const prisma = dependencies.getPrismaClient();
      const workOrder = await prisma.workOrder.findFirst({
        where: { id: workOrderId, deletedAt: null },
        select: { id: true },
      });
      if (!workOrder) throw notFound("work order");
      const where: Prisma.AppointmentWhereInput = {
        workOrderId,
        ...(query.status ? { status: query.status } : {}),
      };
      const [items, totalItems] = await Promise.all([
        prisma.appointment.findMany({
          where,
          select: appointmentSelect,
          orderBy: [{ startsAt: query.sortOrder }, { id: "asc" }],
          skip: (query.page - 1) * query.pageSize,
          take: query.pageSize,
        }),
        prisma.appointment.count({ where }),
      ]);
      return { items, page: query.page, pageSize: query.pageSize, totalItems };
    },
    async rescheduleAppointment(
      appointmentId: string,
      adminUserId: string,
      input: AppointmentReschedule,
      auditContext?: AuditContext,
    ) {
      assertValidAppointmentDuration(input.startsAt, input.endsAt);
      const prisma = dependencies.getPrismaClient();
      try {
        const outcome = await withSerializableRetry(prisma, async (transaction) => {
          const current = await transaction.appointment.findFirst({
            where: { id: appointmentId, status: { in: [...reschedulableAppointmentStatuses] } },
            select: {
              id: true,
              workOrderId: true,
              assignmentId: true,
              technicianProfileId: true,
              status: true,
              notes: true,
            },
          });
          if (!current) throw notFound("appointment");
          const workOrder = await transaction.workOrder.findFirst({
            where: { id: current.workOrderId, status: "SCHEDULED", deletedAt: null },
            select: { id: true },
          });
          if (!workOrder) {
            throw conflict(
              "Only appointments for scheduled work orders can be rescheduled.",
              "INVALID_WORK_ORDER_TRANSITION",
            );
          }
          const assignment = await transaction.assignment.findFirst({
            where: {
              id: current.assignmentId,
              workOrderId: current.workOrderId,
              technicianProfileId: current.technicianProfileId,
              status: "ACCEPTED",
            },
            select: { id: true },
          });
          if (!assignment) {
            throw conflict(
              "Appointment no longer has a matching active assignment.",
              "INVALID_APPOINTMENT_ASSIGNMENT",
            );
          }
          await ensureTechnicianCanSchedule(
            transaction,
            current.technicianProfileId,
            input.startsAt,
            input.endsAt,
          );
          await ensureNoAppointmentOverlap(
            transaction,
            current.technicianProfileId,
            input.startsAt,
            input.endsAt,
            current.id,
          );

          const now = new Date();
          const cancelled = await transaction.appointment.updateMany({
            where: { id: current.id, status: { in: [...reschedulableAppointmentStatuses] } },
            data: {
              status: "CANCELLED",
              cancelledAt: now,
              cancellationReason: "Appointment rescheduled by administrator.",
            },
          });
          if (cancelled.count !== 1) {
            throw conflict("The appointment changed concurrently.", "APPOINTMENT_CONFLICT");
          }
          const created = await transaction.appointment.create({
            data: {
              workOrderId: current.workOrderId,
              assignmentId: current.assignmentId,
              technicianProfileId: current.technicianProfileId,
              startsAt: input.startsAt,
              endsAt: input.endsAt,
              status: "SCHEDULED",
              notes: input.notes === undefined ? current.notes : input.notes,
            },
            select: appointmentSelect,
          });
          return { current, created };
        });
        await auditLogger.log(
          {
            actorId: auditContext?.actorId ?? adminUserId,
            action: "APPOINTMENT_RESCHEDULED",
            entityType: "Appointment",
            entityId: outcome.created.id,
            metadata: {
              workOrderId: outcome.current.workOrderId,
              assignmentId: outcome.current.assignmentId,
              technicianProfileId: outcome.current.technicianProfileId,
              previousAppointmentId: outcome.current.id,
              startsAt: outcome.created.startsAt.toISOString(),
              endsAt: outcome.created.endsAt.toISOString(),
            },
            requestId: auditContext?.requestId ?? null,
            ipAddress: auditContext?.ipAddress ?? null,
          },
          prisma,
        );
        const [reschedTechUserId, reschedCustomerUserId] = await Promise.all([
          resolveTechnicianUserId(prisma, outcome.current.technicianProfileId),
          resolveWorkOrderCustomerUserId(prisma, outcome.current.workOrderId),
        ]);
        for (const recipientId of [reschedTechUserId, reschedCustomerUserId]) {
          if (!recipientId) continue;
          await notificationWriter.notify(
            {
              userId: recipientId,
              type: "APPOINTMENT",
              title: "Appointment rescheduled",
              body: "A service appointment has been rescheduled.",
              eventKey: `APPOINTMENT_RESCHEDULED:${outcome.created.id}`,
              data: {
                workOrderId: outcome.current.workOrderId,
                appointmentId: outcome.created.id,
                previousAppointmentId: outcome.current.id,
                startsAt: outcome.created.startsAt.toISOString(),
                endsAt: outcome.created.endsAt.toISOString(),
              },
            },
            prisma,
          );
        }
        return outcome.created;
      } catch (error) {
        if (isAppointmentConstraintError(error)) {
          throw conflict(
            "The technician already has an overlapping appointment.",
            "APPOINTMENT_OVERLAP",
          );
        }
        throw error;
      }
    },
    async listMyAppointments(userId: string, query: AppointmentQuery) {
      const technicianProfileId = await profileForUser(dependencies.getPrismaClient(), userId);
      const where: Prisma.AppointmentWhereInput = {
        technicianProfileId,
        ...(query.status ? { status: query.status } : {}),
      };
      const prisma = dependencies.getPrismaClient();
      const [items, totalItems] = await Promise.all([
        prisma.appointment.findMany({
          where,
          select: appointmentSelect,
          orderBy: [{ startsAt: "asc" }, { id: "asc" }],
          skip: (query.page - 1) * query.pageSize,
          take: query.pageSize,
        }),
        prisma.appointment.count({ where }),
      ]);
      return { items, page: query.page, pageSize: query.pageSize, totalItems };
    },
    async listAdminAppointments(query: AdminGlobalAppointmentQuery) {
      const prisma = dependencies.getPrismaClient();
      const searchFilter: Prisma.AppointmentWhereInput | undefined = query.search
        ? {
            OR: [
              {
                workOrder: {
                  serviceNameSnapshot: { contains: query.search, mode: "insensitive" },
                },
              },
              {
                workOrder: {
                  customer: {
                    user: {
                      OR: [
                        { firstName: { contains: query.search, mode: "insensitive" } },
                        { lastName: { contains: query.search, mode: "insensitive" } },
                        { email: { contains: query.search, mode: "insensitive" } },
                      ],
                    },
                  },
                },
              },
              {
                technician: {
                  user: {
                    OR: [
                      { firstName: { contains: query.search, mode: "insensitive" } },
                      { lastName: { contains: query.search, mode: "insensitive" } },
                      { email: { contains: query.search, mode: "insensitive" } },
                    ],
                  },
                },
              },
            ],
          }
        : undefined;

      const dateFilter: Prisma.AppointmentWhereInput | undefined = query.date
        ? {
            startsAt: {
              gte: new Date(`${query.date}T00:00:00.000Z`),
              lt: new Date(
                new Date(`${query.date}T00:00:00.000Z`).getTime() + 24 * 60 * 60 * 1_000,
              ),
            },
          }
        : undefined;

      const where: Prisma.AppointmentWhereInput = {
        workOrder: { deletedAt: null },
        ...(query.status ? { status: query.status } : {}),
        ...(dateFilter ?? {}),
        ...(searchFilter ?? {}),
      };

      const baseWhere: Prisma.AppointmentWhereInput = { workOrder: { deletedAt: null } };

      const [
        items,
        totalItems,
        totalAll,
        scheduledCount,
        confirmedCount,
        inProgressCount,
        completedCount,
        cancelledCount,
      ] = await Promise.all([
        prisma.appointment.findMany({
          where,
          select: adminAppointmentDetailSelect,
          orderBy: [{ startsAt: query.sortOrder }, { id: "asc" }],
          skip: (query.page - 1) * query.pageSize,
          take: query.pageSize,
        }),
        prisma.appointment.count({ where }),
        prisma.appointment.count({ where: baseWhere }),
        prisma.appointment.count({ where: { ...baseWhere, status: "SCHEDULED" } }),
        prisma.appointment.count({ where: { ...baseWhere, status: "CONFIRMED" } }),
        prisma.appointment.count({ where: { ...baseWhere, status: "IN_PROGRESS" } }),
        prisma.appointment.count({ where: { ...baseWhere, status: "COMPLETED" } }),
        prisma.appointment.count({ where: { ...baseWhere, status: "CANCELLED" } }),
      ]);

      return {
        items,
        page: query.page,
        pageSize: query.pageSize,
        totalItems,
        summary: {
          total: totalAll,
          scheduled: scheduledCount,
          confirmed: confirmedCount,
          inProgress: inProgressCount,
          completed: completedCount,
          cancelled: cancelledCount,
        },
      };
    },
    async listEligibleAssignmentsForAppointment() {
      const prisma = dependencies.getPrismaClient();
      return prisma.assignment.findMany({
        where: {
          status: "ACCEPTED",
          workOrder: {
            deletedAt: null,
            status: { in: [...schedulableWorkOrderStatuses] },
          },
          technician: {
            deletedAt: null,
            user: { is: { role: "TECHNICIAN", status: "ACTIVE", deletedAt: null } },
          },
        },
        select: {
          id: true,
          workOrderId: true,
          technicianProfileId: true,
          assignedAt: true,
          respondedAt: true,
          workOrder: {
            select: {
              id: true,
              serviceNameSnapshot: true,
              status: true,
              addressSnapshot: true,
              customer: {
                select: {
                  user: { select: { firstName: true, lastName: true, email: true } },
                },
              },
            },
          },
          technician: {
            select: {
              id: true,
              isAvailable: true,
              user: { select: { firstName: true, lastName: true, email: true } },
            },
          },
        },
        orderBy: [{ respondedAt: "desc" }, { assignedAt: "desc" }],
        take: 100,
      });
    },
    async cancelAppointment(
      appointmentId: string,
      adminUserId: string,
      input: CancelAppointmentInput,
      auditContext?: AuditContext,
    ) {
      const prisma = dependencies.getPrismaClient();
      const outcome = await withSerializableRetry(prisma, async (transaction) => {
        const current = await transaction.appointment.findFirst({
          where: { id: appointmentId },
          select: {
            id: true,
            workOrderId: true,
            technicianProfileId: true,
            status: true,
            workOrder: { select: { deletedAt: true } },
          },
        });
        if (!current || current.workOrder.deletedAt !== null) {
          throw notFound("appointment");
        }
        if (
          !reschedulableAppointmentStatuses.includes(
            current.status as (typeof reschedulableAppointmentStatuses)[number],
          )
        ) {
          throw conflict(
            "Only scheduled or confirmed appointments can be cancelled.",
            "INVALID_APPOINTMENT_TRANSITION",
          );
        }

        const now = new Date();
        const reason = input.reason ?? "Appointment cancelled by administrator.";
        const updated = await transaction.appointment.updateMany({
          where: {
            id: appointmentId,
            status: { in: [...reschedulableAppointmentStatuses] },
          },
          data: {
            status: "CANCELLED",
            cancelledAt: now,
            cancellationReason: reason,
          },
        });
        if (updated.count !== 1) {
          throw conflict("The appointment changed concurrently.", "APPOINTMENT_CONFLICT");
        }
        const appointment = await transaction.appointment.findUnique({
          where: { id: appointmentId },
          select: adminAppointmentDetailSelect,
        });
        if (!appointment) throw notFound("appointment");
        return { appointment, current, reason };
      });

      const actorId = auditContext?.actorId ?? adminUserId;
      await auditLogger.log(
        {
          actorId,
          action: "APPOINTMENT_CANCELLED",
          entityType: "Appointment",
          entityId: appointmentId,
          metadata: {
            workOrderId: outcome.current.workOrderId,
            previousStatus: outcome.current.status,
            newStatus: "CANCELLED",
            reason: outcome.reason,
          },
          requestId: auditContext?.requestId ?? null,
          ipAddress: auditContext?.ipAddress ?? null,
        },
        prisma,
      );

      const [techUserId, customerUserId] = await Promise.all([
        resolveTechnicianUserId(prisma, outcome.current.technicianProfileId),
        resolveWorkOrderCustomerUserId(prisma, outcome.current.workOrderId),
      ]);
      for (const recipientId of [techUserId, customerUserId]) {
        if (!recipientId) continue;
        await notificationWriter.notify(
          {
            userId: recipientId,
            type: "APPOINTMENT",
            title: "Appointment cancelled",
            body: "A scheduled service appointment has been cancelled by an administrator.",
            eventKey: `APPOINTMENT_CANCELLED:${appointmentId}`,
            data: {
              workOrderId: outcome.current.workOrderId,
              appointmentId,
            },
          },
          prisma,
        );
      }

      return outcome.appointment;
    },
  };
}

export const schedulingService = createSchedulingService({ getPrismaClient });
