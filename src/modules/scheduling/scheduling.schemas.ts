import { AppointmentStatus, AssignmentStatus, WorkOrderStatus } from "@prisma/client";
import { z } from "zod";

export const MAX_APPOINTMENT_DURATION_MS = 24 * 60 * 60 * 1_000;
export const MAX_APPOINTMENT_DURATION_HOURS = 24;

const uuidSchema = z.string().uuid();
const pageSchema = z.coerce.number().int().min(1).default(1);
const pageSizeSchema = z.coerce.number().int().min(1).max(100).default(20);
const utcDateTimeSchema = z
  .string()
  .datetime({ offset: false })
  .refine((value) => value.endsWith("Z"), "Timestamp must be a UTC ISO string ending in Z.")
  .transform((value) => new Date(value));

function isCanonicalIanaTimeZone(value: string): boolean {
  try {
    const resolved = new Intl.DateTimeFormat("en-US", { timeZone: value }).resolvedOptions()
      .timeZone;
    return resolved === value || value === "UTC";
  } catch {
    return false;
  }
}

export const technicianAvailabilitySchema = z
  .object({
    dayOfWeek: z.number().int().min(0).max(6),
    startMinute: z.number().int().min(0).max(1439),
    endMinute: z.number().int().min(1).max(1440),
    timezone: z
      .string()
      .trim()
      .min(1)
      .max(64)
      .refine(isCanonicalIanaTimeZone, "Timezone must be a valid IANA timezone identifier."),
  })
  .strict()
  .refine((value) => value.endMinute > value.startMinute, {
    path: ["endMinute"],
    message: "Availability end time must be later than its start time.",
  });

export const workOrderIdParamsSchema = z.object({ workOrderId: uuidSchema }).strict();
export const assignmentIdParamsSchema = z.object({ assignmentId: uuidSchema }).strict();
export const appointmentIdParamsSchema = z.object({ appointmentId: uuidSchema }).strict();
export const technicianProfileIdParamsSchema = z
  .object({ technicianProfileId: uuidSchema })
  .strict();
export const technicianAvailabilityParamsSchema = z
  .object({
    technicianProfileId: uuidSchema,
    availabilityId: uuidSchema,
  })
  .strict();

export const technicianDiscoveryQuerySchema = z
  .object({
    page: pageSchema,
    pageSize: pageSizeSchema,
    skillId: uuidSchema.optional(),
    isAvailable: z
      .enum(["true", "false"])
      .transform((value) => value === "true")
      .optional(),
    search: z.string().trim().max(160).optional(),
    sortBy: z.enum(["name", "experienceYears"]).default("name"),
    sortOrder: z.enum(["asc", "desc"]).default("asc"),
  })
  .strict();

export const technicianAssignmentQuerySchema = z
  .object({
    page: pageSchema,
    pageSize: pageSizeSchema,
    status: z.nativeEnum(AssignmentStatus).optional(),
  })
  .strict();

export const technicianAppointmentQuerySchema = z
  .object({
    page: pageSchema,
    pageSize: pageSizeSchema,
    status: z.nativeEnum(AppointmentStatus).optional(),
  })
  .strict();

export const createAssignmentSchema = z
  .object({
    technicianProfileId: uuidSchema,
    notes: z.string().trim().max(2_000).nullable().optional(),
  })
  .strict();

export const reassignAssignmentSchema = createAssignmentSchema;
export const unassignAssignmentSchema = z
  .object({ note: z.string().trim().min(1).max(2_000).optional() })
  .strict()
  .optional()
  .default({});
export const emptySchedulingBodySchema = z.object({}).strict().optional().default({});
export const cancelWorkOrderSchema = z
  .object({ note: z.string().trim().min(1).max(2_000).optional() })
  .strict();

export const createAppointmentSchema = z
  .object({
    assignmentId: uuidSchema,
    startsAt: utcDateTimeSchema,
    endsAt: utcDateTimeSchema,
    notes: z.string().trim().max(2_000).nullable().optional(),
  })
  .strict()
  .refine((data) => data.endsAt.getTime() > data.startsAt.getTime(), {
    path: ["endsAt"],
    message: "Appointment end time must be later than start time.",
  })
  .refine(
    (data) => data.endsAt.getTime() - data.startsAt.getTime() <= MAX_APPOINTMENT_DURATION_MS,
    {
      path: ["endsAt"],
      message: `Appointment duration cannot exceed ${MAX_APPOINTMENT_DURATION_HOURS} hours.`,
    },
  );

export const rescheduleAppointmentSchema = z
  .object({
    startsAt: utcDateTimeSchema,
    endsAt: utcDateTimeSchema,
    notes: z.string().trim().max(2_000).nullable().optional(),
  })
  .strict()
  .refine((data) => data.endsAt.getTime() > data.startsAt.getTime(), {
    path: ["endsAt"],
    message: "Appointment end time must be later than start time.",
  })
  .refine(
    (data) => data.endsAt.getTime() - data.startsAt.getTime() <= MAX_APPOINTMENT_DURATION_MS,
    {
      path: ["endsAt"],
      message: `Appointment duration cannot exceed ${MAX_APPOINTMENT_DURATION_HOURS} hours.`,
    },
  );

export const adminAssignmentQuerySchema = z
  .object({
    page: pageSchema,
    pageSize: pageSizeSchema,
    status: z.nativeEnum(AssignmentStatus).optional(),
  })
  .strict();

export const adminAppointmentQuerySchema = z
  .object({
    page: pageSchema,
    pageSize: pageSizeSchema,
    status: z.nativeEnum(AppointmentStatus).optional(),
    sortOrder: z.enum(["asc", "desc"]).default("asc"),
  })
  .strict();

export const adminGlobalAppointmentQuerySchema = z
  .object({
    page: pageSchema,
    pageSize: pageSizeSchema,
    status: z.nativeEnum(AppointmentStatus).optional(),
    date: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, "Date must be in YYYY-MM-DD format.")
      .optional(),
    search: z.string().trim().max(160).optional(),
    sortOrder: z.enum(["asc", "desc"]).default("desc"),
  })
  .strict();

export const cancelAppointmentSchema = z
  .object({
    reason: z.string().trim().min(1).max(2_000).optional(),
  })
  .strict()
  .optional()
  .default({});

export const assignableWorkOrderStatusSchema = z.enum([
  WorkOrderStatus.APPROVED,
  WorkOrderStatus.SCHEDULED,
]);
