import { z } from "zod";
import {
  applicationRoleSchema,
  dateTimeSchema,
  jsonValueSchema,
  paginationSchema,
} from "./common.js";

const nullableStringSchema = z.string().nullable();

export const authUserSchema = z
  .object({
    id: z.string().uuid(),
    name: z.string(),
    email: z.string().email(),
    role: applicationRoleSchema,
  })
  .strict();

export const registeredCustomerSchema = authUserSchema.extend({ role: z.literal("CUSTOMER") });

export const safeUserSchema = z
  .object({
    id: z.string().uuid(),
    email: z.string().email(),
    emailVerified: z.boolean(),
    firstName: z.string(),
    lastName: z.string(),
    phone: nullableStringSchema,
    role: applicationRoleSchema,
    status: z.enum(["ACTIVE", "SUSPENDED", "INACTIVE"]),
    createdAt: dateTimeSchema,
    updatedAt: dateTimeSchema,
  })
  .strict();

export const customerProfileSchema = z
  .object({
    id: z.string().uuid(),
    phone: nullableStringSchema,
    profileImage: nullableStringSchema,
    createdAt: dateTimeSchema,
    updatedAt: dateTimeSchema,
  })
  .strict();

export const customerAddressSchema = z
  .object({
    id: z.string().uuid(),
    label: nullableStringSchema,
    line1: z.string(),
    line2: nullableStringSchema,
    city: z.string(),
    region: nullableStringSchema,
    postalCode: nullableStringSchema,
    countryCode: z.string().length(2),
    latitude: z.string().nullable(),
    longitude: z.string().nullable(),
    isDefault: z.boolean(),
    createdAt: dateTimeSchema,
    updatedAt: dateTimeSchema,
  })
  .strict();

export const deletedCustomerAddressSchema = z.object({ id: z.string().uuid() }).strict();

export const technicianProfileSchema = z
  .object({
    id: z.string().uuid(),
    bio: nullableStringSchema,
    experienceYears: z.number().int(),
    hourlyRate: z.string().describe("Prisma Decimal serialized as a JSON string."),
    serviceArea: jsonValueSchema.nullable(),
    isAvailable: z.boolean(),
    createdAt: dateTimeSchema,
    updatedAt: dateTimeSchema,
  })
  .strict();

export const createdTechnicianSchema = safeUserSchema
  .extend({
    role: z.literal("TECHNICIAN"),
    technicianProfile: technicianProfileSchema,
  })
  .strict();

export const publicCategorySchema = z
  .object({
    id: z.string().uuid(),
    name: z.string(),
    slug: z.string(),
    description: nullableStringSchema,
  })
  .strict();

export const adminCategorySchema = publicCategorySchema
  .extend({
    isActive: z.boolean(),
    createdAt: dateTimeSchema,
    updatedAt: dateTimeSchema,
  })
  .strict();

const publicServiceFieldsSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  slug: z.string(),
  description: nullableStringSchema,
  basePrice: z.string().describe("Prisma Decimal serialized as a JSON string."),
  currency: z.string().length(3),
  estimatedDurationMinutes: z.number().int(),
  category: publicCategorySchema,
});

export const publicServiceSchema = publicServiceFieldsSchema.strict();

export const adminServiceSchema = publicServiceFieldsSchema
  .extend({
    categoryId: z.string().uuid(),
    isActive: z.boolean(),
    createdAt: dateTimeSchema,
    updatedAt: dateTimeSchema,
  })
  .strict();

const serviceRequestStatusSchema = z.enum(["REQUESTED", "APPROVED", "REJECTED", "CANCELLED"]);
const prioritySchema = z.enum(["LOW", "NORMAL", "HIGH", "URGENT"]);
const assignmentStatusSchema = z.enum([
  "PENDING",
  "ACCEPTED",
  "DECLINED",
  "COMPLETED",
  "CANCELLED",
]);
const appointmentStatusSchema = z.enum([
  "SCHEDULED",
  "CONFIRMED",
  "IN_PROGRESS",
  "COMPLETED",
  "CANCELLED",
]);
const workOrderStatusSchema = z.enum([
  "APPROVED",
  "SCHEDULED",
  "IN_PROGRESS",
  "ON_HOLD",
  "COMPLETED",
  "CANCELLED",
]);

export const serviceRequestServiceSummarySchema = z
  .object({
    id: z.string().uuid(),
    name: z.string(),
    slug: z.string(),
  })
  .strict();

export const serviceRequestHistorySchema = z
  .object({
    id: z.string().uuid(),
    fromStatus: serviceRequestStatusSchema.nullable(),
    toStatus: serviceRequestStatusSchema,
    note: nullableStringSchema,
    createdAt: dateTimeSchema,
    changedBy: z
      .object({ id: z.string().uuid(), firstName: z.string(), lastName: z.string() })
      .strict(),
  })
  .strict();

export const serviceRequestWorkOrderSummarySchema = z
  .object({
    id: z.string().uuid(),
    workOrderNumber: z.string(),
    serviceNameSnapshot: z.string(),
    agreedPrice: z.string().describe("Prisma Decimal serialized as a JSON string."),
    currency: z.string(),
    status: workOrderStatusSchema,
    createdAt: dateTimeSchema,
  })
  .strict();

const addressSnapshotSchema = z
  .object({
    label: nullableStringSchema,
    line1: z.string(),
    line2: nullableStringSchema,
    city: z.string(),
    region: nullableStringSchema,
    postalCode: nullableStringSchema,
    countryCode: z.string(),
    latitude: nullableStringSchema,
    longitude: nullableStringSchema,
  })
  .strict();

const customerServiceRequestFieldsSchema = z.object({
  id: z.string().uuid(),
  serviceId: z.string().uuid(),
  addressId: z.string().uuid(),
  serviceNameSnapshot: z.string(),
  servicePriceSnapshot: z.string().describe("Prisma Decimal serialized as a JSON string."),
  currencySnapshot: nullableStringSchema,
  estimatedPrice: z
    .string()
    .nullable()
    .describe("Prisma Decimal serialized as a JSON string, or null."),
  addressSnapshot: addressSnapshotSchema,
  description: nullableStringSchema,
  priority: prioritySchema,
  status: serviceRequestStatusSchema,
  requestedFor: dateTimeSchema.nullable(),
  rejectionReason: nullableStringSchema,
  reviewedAt: dateTimeSchema.nullable(),
  createdAt: dateTimeSchema,
  updatedAt: dateTimeSchema,
  service: serviceRequestServiceSummarySchema,
  statusHistory: z.array(serviceRequestHistorySchema),
  workOrder: serviceRequestWorkOrderSummarySchema.nullable(),
});

export const customerServiceRequestSchema = customerServiceRequestFieldsSchema.strict();
export const adminServiceRequestSchema = customerServiceRequestFieldsSchema
  .extend({
    customer: z
      .object({
        id: z.string().uuid(),
        user: z
          .object({
            id: z.string().uuid(),
            firstName: z.string(),
            lastName: z.string(),
            email: z.string().email(),
          })
          .strict(),
      })
      .strict(),
  })
  .strict();

export const technicianSkillSchema = z
  .object({
    proficiency: nullableStringSchema,
    skill: z
      .object({ id: z.string().uuid(), name: z.string(), description: nullableStringSchema })
      .strict(),
  })
  .strict();

export const technicianAvailabilitySchema = z
  .object({
    id: z.string().uuid(),
    dayOfWeek: z.number().int(),
    startMinute: z.number().int(),
    endMinute: z.number().int(),
    timezone: z.string(),
  })
  .strict();

const technicianFieldsSchema = z.object({
  id: z.string().uuid(),
  bio: nullableStringSchema,
  experienceYears: z.number().int(),
  hourlyRate: z.string().describe("Prisma Decimal serialized as a JSON string."),
  isAvailable: z.boolean(),
  createdAt: dateTimeSchema,
  updatedAt: dateTimeSchema,
  user: z
    .object({
      id: z.string().uuid(),
      firstName: z.string(),
      lastName: z.string(),
      email: z.string().email(),
    })
    .strict(),
  skills: z.array(technicianSkillSchema),
});

export const adminTechnicianSchema = technicianFieldsSchema.strict();
export const adminTechnicianDetailSchema = technicianFieldsSchema
  .extend({ availability: z.array(technicianAvailabilitySchema) })
  .strict();
export const technicianAvailabilityResultSchema = z
  .object({
    technicianProfileId: z.string().uuid(),
    availability: z.array(technicianAvailabilitySchema),
  })
  .strict();

const workOrderMiniSchema = z
  .object({
    id: z.string().uuid(),
    workOrderNumber: z.string(),
    status: workOrderStatusSchema,
    serviceNameSnapshot: z.string(),
  })
  .strict();

export const adminAssignmentSchema = z
  .object({
    id: z.string().uuid(),
    workOrderId: z.string().uuid(),
    technicianProfileId: z.string().uuid(),
    assignedById: z.string().uuid(),
    status: assignmentStatusSchema,
    assignedAt: dateTimeSchema,
    respondedAt: dateTimeSchema.nullable(),
    completedAt: dateTimeSchema.nullable(),
    endedAt: dateTimeSchema.nullable(),
    notes: nullableStringSchema,
    technician: z
      .object({
        id: z.string().uuid(),
        user: z
          .object({
            id: z.string().uuid(),
            firstName: z.string(),
            lastName: z.string(),
            email: z.string().email(),
          })
          .strict(),
      })
      .strict(),
    workOrder: workOrderMiniSchema,
  })
  .strict();

export const technicianAssignmentSchema = z
  .object({
    id: z.string().uuid(),
    workOrderId: z.string().uuid(),
    technicianProfileId: z.string().uuid(),
    status: assignmentStatusSchema,
    assignedAt: dateTimeSchema,
    respondedAt: dateTimeSchema.nullable(),
    completedAt: dateTimeSchema.nullable(),
    endedAt: dateTimeSchema.nullable(),
    notes: nullableStringSchema,
    workOrder: workOrderMiniSchema,
  })
  .strict();

export const appointmentSchema = z
  .object({
    id: z.string().uuid(),
    workOrderId: z.string().uuid(),
    assignmentId: z.string().uuid(),
    technicianProfileId: z.string().uuid(),
    startsAt: dateTimeSchema,
    endsAt: dateTimeSchema,
    status: appointmentStatusSchema,
    notes: nullableStringSchema,
    cancelledAt: dateTimeSchema.nullable(),
    cancellationReason: nullableStringSchema,
    createdAt: dateTimeSchema,
    workOrder: workOrderMiniSchema,
    assignment: z.object({ id: z.string().uuid(), status: assignmentStatusSchema }).strict(),
  })
  .strict();

export const cancelledWorkOrderSchema = z
  .object({
    id: z.string().uuid(),
    workOrderNumber: z.string(),
    status: workOrderStatusSchema,
    cancelledAt: dateTimeSchema,
  })
  .strict();

const executionPrioritySchema = z.enum(["LOW", "NORMAL", "HIGH", "URGENT"]);
const executionWorkOrderStatusSchema = z.enum([
  "APPROVED",
  "SCHEDULED",
  "IN_PROGRESS",
  "ON_HOLD",
  "COMPLETED",
  "CANCELLED",
]);
const executionAssignmentStatusSchema = z.enum([
  "PENDING",
  "ACCEPTED",
  "DECLINED",
  "COMPLETED",
  "CANCELLED",
]);
const executionAppointmentStatusSchema = z.enum([
  "SCHEDULED",
  "CONFIRMED",
  "IN_PROGRESS",
  "COMPLETED",
  "CANCELLED",
]);

export const workExecutionServiceReportSchema = z
  .object({
    id: z.string().uuid(),
    workOrderId: z.string().uuid(),
    technicianProfileId: z.string().uuid(),
    createdById: z.string().uuid(),
    summary: z.string(),
    findings: jsonValueSchema.nullable(),
    recommendations: nullableStringSchema,
    materialsUsed: jsonValueSchema.nullable(),
    createdAt: dateTimeSchema,
    updatedAt: dateTimeSchema,
    technician: z
      .object({
        id: z.string().uuid(),
        user: z
          .object({ id: z.string().uuid(), firstName: z.string(), lastName: z.string() })
          .strict(),
      })
      .strict(),
  })
  .strict();

export const workExecutionAttachmentMetadataSchema = z
  .object({
    id: z.string().uuid(),
    fileName: z.string(),
    contentType: z.enum(["image/jpeg", "image/png", "image/webp"]),
    sizeBytes: z.string().describe("BigInt byte count serialized as a JSON string."),
    createdAt: dateTimeSchema,
    uploadedById: z.string().uuid().nullable(),
  })
  .strict();

const executionAssignmentSummarySchema = z
  .object({
    id: z.string().uuid(),
    technicianProfileId: z.string().uuid(),
    status: executionAssignmentStatusSchema,
    assignedAt: dateTimeSchema,
    respondedAt: dateTimeSchema.nullable(),
    completedAt: dateTimeSchema.nullable(),
  })
  .strict();

const executionAppointmentSummarySchema = z
  .object({
    id: z.string().uuid(),
    assignmentId: z.string().uuid(),
    technicianProfileId: z.string().uuid(),
    startsAt: dateTimeSchema,
    endsAt: dateTimeSchema,
    status: executionAppointmentStatusSchema,
  })
  .strict();

const technicianExecutionHistorySchema = z
  .object({
    id: z.string().uuid(),
    fromStatus: executionWorkOrderStatusSchema.nullable(),
    toStatus: executionWorkOrderStatusSchema,
    note: nullableStringSchema,
    metadata: jsonValueSchema.nullable(),
    createdAt: dateTimeSchema,
  })
  .strict();

export const technicianExecutionWorkOrderSchema = z
  .object({
    id: z.string().uuid(),
    workOrderNumber: z.string(),
    serviceRequestId: z.string().uuid(),
    serviceNameSnapshot: z.string(),
    addressSnapshot: jsonValueSchema,
    priority: executionPrioritySchema,
    status: executionWorkOrderStatusSchema,
    scheduledStart: dateTimeSchema.nullable(),
    scheduledEnd: dateTimeSchema.nullable(),
    startedAt: dateTimeSchema.nullable(),
    completedAt: dateTimeSchema.nullable(),
    cancelledAt: dateTimeSchema.nullable(),
    createdAt: dateTimeSchema,
    assignments: z.array(executionAssignmentSummarySchema),
    appointments: z.array(executionAppointmentSummarySchema),
    reports: z.array(workExecutionServiceReportSchema),
    statusHistory: z.array(technicianExecutionHistorySchema),
  })
  .strict();

const adminExecutionHistorySchema = z
  .object({
    id: z.string().uuid(),
    fromStatus: executionWorkOrderStatusSchema.nullable(),
    toStatus: executionWorkOrderStatusSchema,
    changedById: z.string().uuid().nullable(),
    note: nullableStringSchema,
    metadata: jsonValueSchema.nullable(),
    createdAt: dateTimeSchema,
    changedBy: z
      .object({
        id: z.string().uuid(),
        firstName: z.string(),
        lastName: z.string(),
        role: applicationRoleSchema,
      })
      .strict()
      .nullable(),
  })
  .strict();

export const adminExecutionWorkOrderSchema = z
  .object({
    id: z.string().uuid(),
    workOrderNumber: z.string(),
    serviceRequestId: z.string().uuid(),
    customerId: z.string().uuid(),
    serviceNameSnapshot: z.string(),
    addressSnapshot: jsonValueSchema,
    priority: executionPrioritySchema,
    status: executionWorkOrderStatusSchema,
    scheduledStart: dateTimeSchema.nullable(),
    scheduledEnd: dateTimeSchema.nullable(),
    startedAt: dateTimeSchema.nullable(),
    completedAt: dateTimeSchema.nullable(),
    cancelledAt: dateTimeSchema.nullable(),
    createdAt: dateTimeSchema,
    assignments: z.array(executionAssignmentSummarySchema),
    appointments: z.array(executionAppointmentSummarySchema),
    reports: z.array(workExecutionServiceReportSchema),
    statusHistory: z.array(adminExecutionHistorySchema),
    attachments: z.array(workExecutionAttachmentMetadataSchema),
  })
  .strict();

export const attachmentMetadataSchema = z
  .object({
    id: z.string().uuid(),
    workOrderId: z.string().uuid(),
    uploadedById: z.string().uuid().nullable(),
    fileName: z.string(),
    contentType: z.enum(["image/jpeg", "image/png", "image/webp"]),
    sizeBytes: z.string().describe("BigInt byte count serialized as a JSON string."),
    createdAt: dateTimeSchema,
  })
  .strict();

export const privateAttachmentSchema = attachmentMetadataSchema
  .extend({
    deliveryUrl: z
      .string()
      .url()
      .describe("Short-lived signed private download URL with a five-minute expiry."),
  })
  .strict();

export const attachmentDeletedSchema = z
  .object({ id: z.string().uuid(), deleted: z.literal(true) })
  .strict();

export const arrivalResultSchema = z
  .object({
    workOrderId: z.string().uuid(),
    status: z.literal("SCHEDULED"),
    arrived: z.literal(true),
  })
  .strict();

export const workStartedResultSchema = z
  .object({
    workOrderId: z.string().uuid(),
    status: z.literal("IN_PROGRESS"),
    startedAt: dateTimeSchema,
  })
  .strict();

export const workProgressResultSchema = z
  .object({
    workOrderId: z.string().uuid(),
    status: z.literal("IN_PROGRESS"),
    progress: z.number().int().min(0).max(99),
  })
  .strict();

export const workCompletedResultSchema = z
  .object({
    workOrderId: z.string().uuid(),
    status: z.literal("COMPLETED"),
    completedAt: dateTimeSchema,
  })
  .strict();

const invoiceStatusSchema = z.enum([
  "DRAFT",
  "UNPAID",
  "PARTIALLY_PAID",
  "PAID",
  "OVERDUE",
  "CANCELLED",
]);
const paymentStatusSchema = z.enum([
  "PENDING",
  "PROCESSING",
  "SUCCEEDED",
  "FAILED",
  "CANCELLED",
  "REFUNDED",
  "PARTIALLY_REFUNDED",
]);
const isoCurrencySchema = z
  .string()
  .regex(/^[A-Z]{3}$/)
  .describe("Three uppercase letters, as stored on the invoice.");

export const invoiceLineSchema = z
  .object({
    id: z.string().uuid(),
    description: z.string(),
    quantity: z
      .string()
      .describe("Prisma Decimal serialized as a string with three decimal places."),
    unitPrice: z
      .string()
      .describe("Prisma Decimal serialized as a string with two decimal places."),
    lineTotal: z
      .string()
      .describe("Prisma Decimal serialized as a string with two decimal places."),
    createdAt: dateTimeSchema,
  })
  .strict();

export const invoiceSchema = z
  .object({
    id: z.string().uuid(),
    workOrderId: z.string().uuid(),
    customerProfileId: z.string().uuid(),
    invoiceNumber: z.string(),
    status: invoiceStatusSchema,
    subtotal: z.string().describe("Prisma Decimal serialized as a string with two decimal places."),
    tax: z.string().describe("Prisma Decimal serialized as a string with two decimal places."),
    discountAmount: z
      .string()
      .describe("Prisma Decimal serialized as a string with two decimal places."),
    total: z.string().describe("Prisma Decimal serialized as a string with two decimal places."),
    paidAmount: z
      .string()
      .describe("Prisma Decimal serialized as a string with two decimal places."),
    currency: isoCurrencySchema,
    issuedAt: dateTimeSchema.nullable(),
    dueAt: dateTimeSchema.nullable(),
    paidAt: dateTimeSchema.nullable(),
    createdAt: dateTimeSchema,
    updatedAt: dateTimeSchema,
    lines: z.array(invoiceLineSchema),
    workOrder: z
      .object({
        id: z.string().uuid(),
        workOrderNumber: z.string(),
        serviceNameSnapshot: z.string(),
        status: executionWorkOrderStatusSchema,
      })
      .strict(),
    customer: z
      .object({
        id: z.string().uuid(),
        user: z
          .object({
            id: z.string().uuid(),
            firstName: z.string(),
            lastName: z.string(),
            email: z.string().email(),
          })
          .strict(),
      })
      .strict(),
  })
  .strict();

export const reviewSchema = z
  .object({
    id: z.string().uuid(),
    workOrderId: z.string().uuid(),
    rating: z.number().int().min(1).max(5),
    comment: z.string().nullable(),
    isPublished: z.boolean(),
    createdAt: dateTimeSchema,
    updatedAt: dateTimeSchema,
  })
  .strict();

export const auditLogSchema = z
  .object({
    id: z.string().uuid(),
    actorId: z.string().uuid().nullable(),
    action: z.string(),
    entityType: z.string(),
    entityId: nullableStringSchema,
    metadata: jsonValueSchema.nullable(),
    requestId: nullableStringSchema,
    ipAddress: nullableStringSchema,
    createdAt: dateTimeSchema,
  })
  .strict();

export const notificationTypeOpenApiSchema = z.enum([
  "REQUEST",
  "ASSIGNMENT",
  "APPOINTMENT",
  "WORK_ORDER",
  "INVOICE",
  "PAYMENT",
  "REVIEW",
  "SYSTEM",
]);

export const notificationSchema = z
  .object({
    id: z.string().uuid(),
    userId: z.string().uuid(),
    type: notificationTypeOpenApiSchema,
    title: z.string(),
    body: z.string(),
    data: jsonValueSchema.nullable(),
    readAt: dateTimeSchema.nullable(),
    createdAt: dateTimeSchema,
  })
  .strict();

export const markAllNotificationsReadSchema = z
  .object({ updatedCount: z.number().int().min(0) })
  .strict();

export const deletedNotificationSchema = z.object({ id: z.string().uuid() }).strict();

const currencyTotalSchema = z
  .object({
    currency: isoCurrencySchema,
    amount: z.string(),
    paymentCount: z.number().int().min(0),
  })
  .strict();

export const adminOverviewReportSchema = z
  .object({
    totalCustomers: z.number().int().min(0),
    totalTechnicians: z.number().int().min(0),
    serviceRequests: z
      .object({
        total: z.number().int().min(0),
        pending: z.number().int().min(0),
        approved: z.number().int().min(0),
        rejected: z.number().int().min(0),
        cancelled: z.number().int().min(0),
      })
      .strict(),
    workOrders: z
      .object({
        total: z.number().int().min(0),
        active: z.number().int().min(0),
        completed: z.number().int().min(0),
        cancelled: z.number().int().min(0),
      })
      .strict(),
    totalAppointments: z.number().int().min(0),
    invoices: z
      .object({
        total: z.number().int().min(0),
        pending: z.number().int().min(0),
        partiallyPaid: z.number().int().min(0),
        paid: z.number().int().min(0),
        cancelled: z.number().int().min(0),
      })
      .strict(),
    payments: z
      .object({
        total: z.number().int().min(0),
        pending: z.number().int().min(0),
        succeeded: z.number().int().min(0),
        failed: z.number().int().min(0),
        cancelled: z.number().int().min(0),
        refunded: z.number().int().min(0),
      })
      .strict(),
    revenueByCurrency: z.array(currencyTotalSchema),
  })
  .strict();

export const revenueReportSchema = z
  .object({
    groupBy: z.enum(["day", "week", "month", "year"]),
    totalsByCurrency: z.array(currencyTotalSchema),
    series: z.array(
      z
        .object({
          period: z.string(),
          currency: isoCurrencySchema,
          amount: z.string(),
          paymentCount: z.number().int().min(0),
        })
        .strict(),
    ),
  })
  .strict();

export const serviceAnalyticsReportSchema = z
  .object({
    statusDistribution: z
      .object({
        REQUESTED: z.number().int().min(0),
        APPROVED: z.number().int().min(0),
        REJECTED: z.number().int().min(0),
        CANCELLED: z.number().int().min(0),
      })
      .strict(),
    completedServices: z.number().int().min(0),
    cancelledServices: z.number().int().min(0),
    items: z.array(
      z
        .object({
          serviceId: z.string().uuid(),
          serviceName: z.string(),
          slug: z.string(),
          requestCount: z.number().int().min(0),
          completedCount: z.number().int().min(0),
          cancelledCount: z.number().int().min(0),
        })
        .strict(),
    ),
    page: z.number().int().min(1),
    pageSize: z.number().int().min(1),
    totalItems: z.number().int().min(0),
  })
  .strict();

export const technicianAnalyticsReportSchema = z
  .object({
    items: z.array(
      z
        .object({
          technicianProfileId: z.string().uuid(),
          userId: z.string().uuid(),
          name: z.string(),
          isAvailable: z.boolean(),
          activeAssignments: z.number().int().min(0),
          completedWorkOrders: z.number().int().min(0),
          declinedAssignments: z.number().int().min(0),
          appointments: z
            .object({
              total: z.number().int().min(0),
              scheduled: z.number().int().min(0),
              inProgress: z.number().int().min(0),
              completed: z.number().int().min(0),
              cancelled: z.number().int().min(0),
            })
            .strict(),
        })
        .strict(),
    ),
    page: z.number().int().min(1),
    pageSize: z.number().int().min(1),
    totalItems: z.number().int().min(0),
  })
  .strict();

export const customerAnalyticsReportSchema = z
  .object({
    groupBy: z.enum(["day", "week", "month", "year"]),
    totalCustomers: z.number().int().min(0),
    registrationTrends: z.array(
      z.object({ period: z.string(), count: z.number().int().min(0) }).strict(),
    ),
    items: z.array(
      z
        .object({
          customerProfileId: z.string().uuid(),
          userId: z.string().uuid(),
          name: z.string(),
          totalRequests: z.number().int().min(0),
          approvedRequests: z.number().int().min(0),
          rejectedRequests: z.number().int().min(0),
          cancelledRequests: z.number().int().min(0),
        })
        .strict(),
    ),
    page: z.number().int().min(1),
    pageSize: z.number().int().min(1),
    totalItems: z.number().int().min(0),
  })
  .strict();

export const reviewAnalyticsReportSchema = z
  .object({
    totalReviews: z.number().int().min(0),
    publishedReviews: z.number().int().min(0),
    unpublishedReviews: z.number().int().min(0),
    averageRating: z.number().min(1).max(5).nullable(),
    ratingDistribution: z
      .object({
        "1": z.number().int().min(0),
        "2": z.number().int().min(0),
        "3": z.number().int().min(0),
        "4": z.number().int().min(0),
        "5": z.number().int().min(0),
      })
      .strict(),
  })
  .strict();

export const operationalAnalyticsReportSchema = z
  .object({
    groupBy: z.enum(["day", "week", "month", "year"]),
    workOrderCompletionTrends: z.array(
      z.object({ period: z.string(), completedCount: z.number().int().min(0) }).strict(),
    ),
    appointmentTrends: z.array(
      z
        .object({
          period: z.string(),
          total: z.number().int().min(0),
          completed: z.number().int().min(0),
          cancelled: z.number().int().min(0),
        })
        .strict(),
    ),
    requestDecisionTrends: z.array(
      z
        .object({
          period: z.string(),
          approved: z.number().int().min(0),
          rejected: z.number().int().min(0),
        })
        .strict(),
    ),
  })
  .strict();

export const customerSummaryReportSchema = z
  .object({
    serviceRequests: z
      .object({
        total: z.number().int().min(0),
        requested: z.number().int().min(0),
        approved: z.number().int().min(0),
        rejected: z.number().int().min(0),
        cancelled: z.number().int().min(0),
      })
      .strict(),
    workOrders: z
      .object({
        total: z.number().int().min(0),
        active: z.number().int().min(0),
        completed: z.number().int().min(0),
        cancelled: z.number().int().min(0),
      })
      .strict(),
    invoices: z
      .object({
        total: z.number().int().min(0),
        unpaid: z.number().int().min(0),
        partiallyPaid: z.number().int().min(0),
        paid: z.number().int().min(0),
        cancelled: z.number().int().min(0),
      })
      .strict(),
    totalPaidByCurrency: z.array(currencyTotalSchema),
    reviews: z
      .object({
        total: z.number().int().min(0),
        averageRating: z.number().min(1).max(5).nullable(),
      })
      .strict(),
  })
  .strict();

export const technicianSummaryReportSchema = z
  .object({
    isAvailable: z.boolean(),
    assignments: z
      .object({
        total: z.number().int().min(0),
        pending: z.number().int().min(0),
        accepted: z.number().int().min(0),
        declined: z.number().int().min(0),
        completed: z.number().int().min(0),
        cancelled: z.number().int().min(0),
      })
      .strict(),
    completedWorkOrders: z.number().int().min(0),
    appointments: z
      .object({
        total: z.number().int().min(0),
        scheduled: z.number().int().min(0),
        inProgress: z.number().int().min(0),
        completed: z.number().int().min(0),
        cancelled: z.number().int().min(0),
      })
      .strict(),
    workload: z
      .object({
        activeAssignments: z.number().int().min(0),
        upcomingAppointments: z.number().int().min(0),
        inProgressAppointments: z.number().int().min(0),
      })
      .strict(),
  })
  .strict();

export const paymentSchema = z
  .object({
    id: z.string().uuid(),
    invoiceId: z.string().uuid(),
    customerProfileId: z.string().uuid(),
    provider: z.literal("STRIPE"),
    status: paymentStatusSchema,
    amount: z.string().describe("Prisma Decimal serialized as a string with two decimal places."),
    currency: isoCurrencySchema,
    createdAt: dateTimeSchema,
    updatedAt: dateTimeSchema,
    paidAt: dateTimeSchema.nullable(),
  })
  .strict();

export const checkoutSessionResultSchema = z
  .object({
    paymentId: z.string().uuid(),
    status: paymentStatusSchema,
    amount: z.string().describe("Prisma Decimal serialized as a string with two decimal places."),
    currency: isoCurrencySchema,
    checkoutUrl: z.string().url().nullable(),
  })
  .strict();

export const stripeWebhookResultSchema = z.union([
  z.object({ received: z.literal(true), ignored: z.literal(true) }).strict(),
  z.object({ received: z.literal(true), duplicate: z.boolean() }).strict(),
]);

export function paginatedItemsSchema<T extends z.ZodTypeAny>(itemSchema: T) {
  return z
    .object({
      items: z.array(itemSchema),
      pagination: paginationSchema,
    })
    .strict();
}
