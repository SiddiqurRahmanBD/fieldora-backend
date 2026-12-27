import { OpenApiGeneratorV31 } from "@asteasolutions/zod-to-openapi";
import { z } from "zod";
import {
  createCustomerAddressSchema,
  customerAddressIdParamsSchema,
  updateCustomerAddressSchema,
} from "../modules/addresses/address.schemas.js";
import { googleLinkSchema, googleLoginSchema } from "../modules/auth/google.schema.js";
import { loginSchema } from "../modules/auth/login.schema.js";
import { registerCustomerSchema } from "../modules/auth/registration.schema.js";
import {
  generateInvoiceSchema,
  updateDraftInvoiceSchema,
} from "../modules/invoices/invoice.schemas.js";
import { createAdminNotificationSchema } from "../modules/notifications/notification.schemas.js";
import {
  createReviewSchema,
  moderateReviewSchema,
  reviewIdParamsSchema,
  workOrderReviewParamsSchema,
} from "../modules/reviews/review.schemas.js";
import {
  cancelWorkOrderSchema,
  createAssignmentSchema,
} from "../modules/scheduling/scheduling.schemas.js";
import {
  createServiceRequestSchema,
  rejectServiceRequestSchema,
} from "../modules/service-requests/service-request.schemas.js";
import {
  categoryIdParamsSchema,
  createCategorySchema,
  createServiceSchema,
  serviceIdParamsSchema,
  updateCategorySchema,
  updateServiceSchema,
  updateServiceStatusSchema,
} from "../modules/services/service.schemas.js";
import {
  adminTechnicianRateSchema,
  adminUsersQuerySchema,
  changePasswordSchema,
  createTechnicianSchema,
  customerProfileUpdateSchema,
  technicianProfileUpdateSchema,
  updateUserStatusSchema,
  userIdParamsSchema,
  userProfileUpdateSchema,
} from "../modules/users/user.schemas.js";
import {
  serviceReportSchema,
  workProgressSchema,
} from "../modules/work-execution/work-execution.schemas.js";
import {
  apiErrorDetailSchema,
  apiErrorEnvelopeSchema,
  apiSuccessEnvelopeSchema,
  apiSuccessEnvelopeWithData,
  applicationRoleSchema,
  dateTimeSchema,
  paginatedDataSchema,
  paginationSchema,
  publicPaginationQuerySchema,
  uuidSchema,
} from "./components/common.js";
import {
  adminAssignmentSchema,
  adminCategorySchema,
  adminExecutionWorkOrderSchema,
  adminOverviewReportSchema,
  adminServiceRequestSchema,
  adminServiceSchema,
  adminTechnicianDetailSchema,
  adminTechnicianSchema,
  appointmentSchema,
  arrivalResultSchema,
  attachmentDeletedSchema,
  attachmentMetadataSchema,
  auditLogSchema,
  authUserSchema,
  cancelledWorkOrderSchema,
  checkoutSessionResultSchema,
  createdTechnicianSchema,
  customerAddressSchema,
  customerAnalyticsReportSchema,
  customerProfileSchema,
  customerServiceRequestSchema,
  customerSummaryReportSchema,
  deletedCustomerAddressSchema,
  deletedNotificationSchema,
  invoiceLineSchema,
  invoiceSchema,
  markAllNotificationsReadSchema,
  notificationSchema,
  operationalAnalyticsReportSchema,
  paginatedItemsSchema,
  paymentSchema,
  privateAttachmentSchema,
  publicCategorySchema,
  publicServiceSchema,
  registeredCustomerSchema,
  revenueReportSchema,
  reviewAnalyticsReportSchema,
  reviewSchema,
  safeUserSchema,
  serviceAnalyticsReportSchema,
  serviceRequestWorkOrderSummarySchema,
  stripeWebhookResultSchema,
  technicianAnalyticsReportSchema,
  technicianAssignmentSchema,
  technicianAvailabilityResultSchema,
  technicianExecutionWorkOrderSchema,
  technicianProfileSchema,
  technicianSummaryReportSchema,
  workCompletedResultSchema,
  workExecutionAttachmentMetadataSchema,
  workExecutionServiceReportSchema,
  workProgressResultSchema,
  workStartedResultSchema,
} from "./components/domain.js";
import { openApiParameters } from "./components/parameters.js";
import { securitySchemes } from "./components/security.js";
import { openApiRegistry } from "./registry.js";
import "./paths/auth.js";
import "./paths/users.js";
import "./paths/catalog.js";
import "./paths/service-requests.js";
import "./paths/scheduling.js";
import "./paths/work-execution.js";
import "./paths/addresses.js";
import "./paths/attachments.js";
import "./paths/audit-logs.js";
import "./paths/invoices.js";
import "./paths/notifications.js";
import "./paths/payments.js";
import "./paths/reports.js";
import "./paths/reviews.js";

openApiRegistry.register("LoginRequest", loginSchema);
openApiRegistry.register("CustomerRegistrationRequest", registerCustomerSchema.innerType());
openApiRegistry.register("GoogleLoginRequest", googleLoginSchema);
openApiRegistry.register("GoogleLinkRequest", googleLinkSchema);
openApiRegistry.register("UserIdParams", userIdParamsSchema);
openApiRegistry.register("CategoryIdParams", categoryIdParamsSchema);
openApiRegistry.register("ServiceIdParams", serviceIdParamsSchema);
// Query parameters arrive as strings. These representations avoid publishing Zod's coerced number output.
openApiRegistry.register(
  "AdminUsersQuery",
  publicPaginationQuerySchema.extend({
    role: adminUsersQuerySchema.shape.role,
    status: adminUsersQuerySchema.shape.status,
  }),
);
openApiRegistry.register("UserProfileUpdateRequest", userProfileUpdateSchema);
openApiRegistry.register("CustomerProfileUpdateRequest", customerProfileUpdateSchema);
openApiRegistry.register("CreateCustomerAddressRequest", createCustomerAddressSchema);
// Publish the validated wire object while runtime refinement requires a non-empty patch.
openApiRegistry.register("UpdateCustomerAddressRequest", updateCustomerAddressSchema.innerType());
openApiRegistry.register("CustomerAddressIdParams", customerAddressIdParamsSchema);
openApiRegistry.register("TechnicianProfileUpdateRequest", technicianProfileUpdateSchema);
openApiRegistry.register("ChangePasswordRequest", changePasswordSchema);
openApiRegistry.register("UpdateUserStatusRequest", updateUserStatusSchema);
openApiRegistry.register("AdminTechnicianRateRequest", adminTechnicianRateSchema);
openApiRegistry.register("CreateTechnicianRequest", createTechnicianSchema);
openApiRegistry.register("CreateCategoryRequest", createCategorySchema);
openApiRegistry.register("UpdateCategoryRequest", updateCategorySchema);
openApiRegistry.register("CreateServiceRequest", createServiceSchema);
openApiRegistry.register("UpdateServiceRequest", updateServiceSchema);
openApiRegistry.register("UpdateServiceStatusRequest", updateServiceStatusSchema);
openApiRegistry.register("CreateServiceRequestBody", createServiceRequestSchema);
openApiRegistry.register("RejectServiceRequestBody", rejectServiceRequestSchema);
openApiRegistry.register("CreateAssignmentBody", createAssignmentSchema);
openApiRegistry.register("CancelWorkOrderBody", cancelWorkOrderSchema);
openApiRegistry.register("WorkProgressRequest", workProgressSchema);
openApiRegistry.register("ServiceReportRequest", serviceReportSchema);
openApiRegistry.register("GenerateInvoiceRequest", generateInvoiceSchema);
// The runtime refinement enforces at least one field; innerType preserves the client-visible object.
openApiRegistry.register("UpdateDraftInvoiceRequest", updateDraftInvoiceSchema.innerType());
openApiRegistry.register("CreateReviewRequest", createReviewSchema);
openApiRegistry.register("ModerateReviewRequest", moderateReviewSchema);
openApiRegistry.register("ReviewIdParams", reviewIdParamsSchema);
openApiRegistry.register("WorkOrderReviewParams", workOrderReviewParamsSchema);
// Query values arrive as strings; document those wire values rather than coerced outputs.
openApiRegistry.register(
  "CustomerReviewListQuery",
  z
    .object({
      page: z
        .string()
        .regex(/^[1-9][0-9]*$/)
        .optional(),
      pageSize: z
        .string()
        .regex(/^(?:[1-9]|[1-9][0-9]|100)$/)
        .optional(),
      rating: z
        .string()
        .regex(/^[1-5]$/)
        .optional(),
      sortBy: z.enum(["createdAt", "rating"]).optional(),
      sortOrder: z.enum(["asc", "desc"]).optional(),
    })
    .strict(),
);
openApiRegistry.register(
  "AdminReviewListQuery",
  z
    .object({
      page: z
        .string()
        .regex(/^[1-9][0-9]*$/)
        .optional(),
      pageSize: z
        .string()
        .regex(/^(?:[1-9]|[1-9][0-9]|100)$/)
        .optional(),
      rating: z
        .string()
        .regex(/^[1-5]$/)
        .optional(),
      isPublished: z.enum(["true", "false"]).optional(),
      workOrderId: z.string().uuid().optional(),
      sortBy: z.enum(["createdAt", "rating"]).optional(),
      sortOrder: z.enum(["asc", "desc"]).optional(),
    })
    .strict(),
);
openApiRegistry.registerComponent("schemas", "WorkOrderAttachmentUploadRequest", {
  type: "object",
  required: ["file"],
  properties: {
    file: {
      type: "string",
      format: "binary",
      description: "One JPEG, PNG, or WEBP image, up to 5 MiB.",
    },
  },
  additionalProperties: false,
});
openApiRegistry.registerComponent("schemas", "StripeWebhookPayload", {
  type: "object",
  description:
    "Stripe event JSON. The webhook verifies its signature against the exact unparsed application/json request bytes.",
  additionalProperties: true,
});
// The runtime schemas transform these validated UTC strings into Date objects. Publish their wire form.
const utcWireDateTimeSchema = z.string().datetime({ offset: false }).regex(/Z$/);
openApiRegistry.register(
  "CreateAppointmentBody",
  z
    .object({
      assignmentId: z.string().uuid(),
      startsAt: utcWireDateTimeSchema,
      endsAt: utcWireDateTimeSchema,
      notes: z.string().trim().max(2_000).nullable().optional(),
    })
    .strict(),
);
openApiRegistry.register(
  "RescheduleAppointmentBody",
  z
    .object({
      startsAt: utcWireDateTimeSchema,
      endsAt: utcWireDateTimeSchema,
      notes: z.string().trim().max(2_000).nullable().optional(),
    })
    .strict(),
);

openApiRegistry.register("ApiErrorDetail", apiErrorDetailSchema);
openApiRegistry.register("ApiSuccessEnvelope", apiSuccessEnvelopeSchema);
openApiRegistry.register("ApiErrorEnvelope", apiErrorEnvelopeSchema);
openApiRegistry.register("Pagination", paginationSchema);
openApiRegistry.register("PaginatedData", paginatedDataSchema);
openApiRegistry.register("Uuid", uuidSchema);
openApiRegistry.register("DateTime", dateTimeSchema);
openApiRegistry.register("ApplicationRole", applicationRoleSchema);

openApiRegistry.register("AuthUser", authUserSchema);
openApiRegistry.register("RegisteredCustomer", registeredCustomerSchema);
openApiRegistry.register("SafeUser", safeUserSchema);
openApiRegistry.register("CustomerProfile", customerProfileSchema);
openApiRegistry.register("CustomerAddress", customerAddressSchema);
openApiRegistry.register("DeletedCustomerAddress", deletedCustomerAddressSchema);
openApiRegistry.register("CreateAdminNotificationRequest", createAdminNotificationSchema);
openApiRegistry.register("AuditLog", auditLogSchema);
openApiRegistry.register("Notification", notificationSchema);
openApiRegistry.register("MarkAllNotificationsRead", markAllNotificationsReadSchema);
openApiRegistry.register("DeletedNotification", deletedNotificationSchema);
openApiRegistry.register("AdminOverviewReport", adminOverviewReportSchema);
openApiRegistry.register("RevenueReport", revenueReportSchema);
openApiRegistry.register("ServiceAnalyticsReport", serviceAnalyticsReportSchema);
openApiRegistry.register("TechnicianAnalyticsReport", technicianAnalyticsReportSchema);
openApiRegistry.register("CustomerAnalyticsReport", customerAnalyticsReportSchema);
openApiRegistry.register("ReviewAnalyticsReport", reviewAnalyticsReportSchema);
openApiRegistry.register("OperationalAnalyticsReport", operationalAnalyticsReportSchema);
openApiRegistry.register("CustomerSummaryReport", customerSummaryReportSchema);
openApiRegistry.register("TechnicianSummaryReport", technicianSummaryReportSchema);
openApiRegistry.register("TechnicianProfile", technicianProfileSchema);
openApiRegistry.register("PublicServiceCategory", publicCategorySchema);
openApiRegistry.register("AdminServiceCategory", adminCategorySchema);
openApiRegistry.register("PublicService", publicServiceSchema);
openApiRegistry.register("AdminService", adminServiceSchema);
openApiRegistry.register("CustomerServiceRequest", customerServiceRequestSchema);
openApiRegistry.register("AdminServiceRequest", adminServiceRequestSchema);
openApiRegistry.register("AdminTechnician", adminTechnicianSchema);
openApiRegistry.register("AdminTechnicianDetail", adminTechnicianDetailSchema);
openApiRegistry.register("TechnicianAvailabilityResult", technicianAvailabilityResultSchema);
openApiRegistry.register("AdminAssignment", adminAssignmentSchema);
openApiRegistry.register("TechnicianAssignment", technicianAssignmentSchema);
openApiRegistry.register("Appointment", appointmentSchema);
openApiRegistry.register("CancelledWorkOrder", cancelledWorkOrderSchema);
openApiRegistry.register("TechnicianExecutionWorkOrder", technicianExecutionWorkOrderSchema);
openApiRegistry.register("AdminExecutionWorkOrder", adminExecutionWorkOrderSchema);
openApiRegistry.register("WorkExecutionServiceReport", workExecutionServiceReportSchema);
openApiRegistry.register("WorkExecutionAttachmentMetadata", workExecutionAttachmentMetadataSchema);
openApiRegistry.register("WorkOrderAttachmentMetadata", attachmentMetadataSchema);
openApiRegistry.register("PrivateWorkOrderAttachment", privateAttachmentSchema);
openApiRegistry.register("AttachmentDeleted", attachmentDeletedSchema);
openApiRegistry.register("WorkArrivalResult", arrivalResultSchema);
openApiRegistry.register("WorkStartedResult", workStartedResultSchema);
openApiRegistry.register("WorkProgressResult", workProgressResultSchema);
openApiRegistry.register("WorkCompletedResult", workCompletedResultSchema);
openApiRegistry.register("Invoice", invoiceSchema);
openApiRegistry.register("Review", reviewSchema);
openApiRegistry.register("InvoiceLine", invoiceLineSchema);
openApiRegistry.register("Payment", paymentSchema);
openApiRegistry.register("CheckoutSessionResult", checkoutSessionResultSchema);
openApiRegistry.register("StripeWebhookResult", stripeWebhookResultSchema);

const emptyDataSchema = z.object({}).strict();
const loginDataSchema = z.object({ user: authUserSchema, accessToken: z.string() }).strict();
const googleLinkDataSchema = z.object({ user: authUserSchema, linked: z.boolean() }).strict();
const refreshDataSchema = z.object({ accessToken: z.string() }).strict();

const successResponse = (name: string, data: z.ZodTypeAny, description: string) => {
  const schemaName = `${name}Body`;
  openApiRegistry.register(schemaName, apiSuccessEnvelopeWithData(data));
  openApiRegistry.registerComponent("responses", name, {
    description,
    content: {
      "application/json": { schema: { $ref: `#/components/schemas/${schemaName}` } },
    },
  });
};

successResponse(
  "RegistrationCreated",
  registeredCustomerSchema,
  "Customer created. The response contains only public customer identity fields.",
);
successResponse(
  "AuthSessionSuccess",
  loginDataSchema,
  "Authentication succeeded. An HttpOnly fieldora_refresh cookie is set; the access token is returned in data.",
);
successResponse(
  "GoogleLinkSuccess",
  googleLinkDataSchema,
  "Google identity linked to the authenticated account.",
);
successResponse(
  "RefreshSuccess",
  refreshDataSchema,
  "Access token returned and refresh cookie rotated.",
);
successResponse("EmptySuccess", emptyDataSchema, "Operation completed successfully.");
successResponse(
  "SafeUserSuccess",
  safeUserSchema,
  "User data returned without password or token fields.",
);
successResponse(
  "CreatedTechnicianSuccess",
  createdTechnicianSchema,
  "Technician account and profile created without authentication secrets.",
);
successResponse("CustomerProfileSuccess", customerProfileSchema, "Customer profile returned.");
successResponse("CustomerAddressCreated", customerAddressSchema, "Customer address created.");
successResponse("CustomerAddressSuccess", customerAddressSchema, "Customer address returned.");
successResponse(
  "CustomerAddressListSuccess",
  z.array(customerAddressSchema),
  "Customer addresses returned.",
);
successResponse(
  "CustomerAddressDeletedSuccess",
  deletedCustomerAddressSchema,
  "Customer address soft-deleted.",
);
successResponse("AuditLogSuccess", auditLogSchema, "Audit log returned.");
successResponse(
  "AuditLogListSuccess",
  paginatedItemsSchema(auditLogSchema),
  "Paginated audit logs returned.",
);
successResponse("NotificationCreated", notificationSchema, "Notification created.");
successResponse("NotificationSuccess", notificationSchema, "Notification returned.");
successResponse(
  "NotificationListSuccess",
  paginatedItemsSchema(notificationSchema),
  "Paginated notifications returned.",
);
successResponse(
  "MarkAllNotificationsReadSuccess",
  markAllNotificationsReadSchema,
  "All unread notifications marked as read.",
);
successResponse("DeletedNotificationSuccess", deletedNotificationSchema, "Notification deleted.");
successResponse(
  "AdminOverviewReportSuccess",
  adminOverviewReportSchema,
  "Dashboard overview returned.",
);
successResponse("RevenueReportSuccess", revenueReportSchema, "Revenue analytics returned.");
successResponse(
  "ServiceAnalyticsReportSuccess",
  serviceAnalyticsReportSchema,
  "Service analytics returned.",
);
successResponse(
  "TechnicianAnalyticsReportSuccess",
  technicianAnalyticsReportSchema,
  "Technician analytics returned.",
);
successResponse(
  "CustomerAnalyticsReportSuccess",
  customerAnalyticsReportSchema,
  "Customer analytics returned.",
);
successResponse(
  "ReviewAnalyticsReportSuccess",
  reviewAnalyticsReportSchema,
  "Review analytics returned.",
);
successResponse(
  "OperationalAnalyticsReportSuccess",
  operationalAnalyticsReportSchema,
  "Operational analytics returned.",
);
successResponse(
  "CustomerSummaryReportSuccess",
  customerSummaryReportSchema,
  "Customer report summary returned.",
);
successResponse(
  "TechnicianSummaryReportSuccess",
  technicianSummaryReportSchema,
  "Technician report summary returned.",
);
successResponse(
  "TechnicianProfileSuccess",
  technicianProfileSchema,
  "Technician profile returned.",
);
successResponse(
  "SafeUserListSuccess",
  paginatedItemsSchema(safeUserSchema),
  "Paginated users returned.",
);
successResponse(
  "PublicCategoryListSuccess",
  paginatedItemsSchema(publicCategorySchema),
  "Paginated active service categories returned.",
);
successResponse(
  "AdminCategoryListSuccess",
  paginatedItemsSchema(adminCategorySchema),
  "Paginated service categories returned.",
);
successResponse("AdminCategorySuccess", adminCategorySchema, "Service category returned.");
successResponse(
  "PublicServiceListSuccess",
  paginatedItemsSchema(publicServiceSchema),
  "Paginated active services returned.",
);
successResponse("PublicServiceSuccess", publicServiceSchema, "Active service returned.");
successResponse(
  "AdminServiceListSuccess",
  paginatedItemsSchema(adminServiceSchema),
  "Paginated services returned.",
);
successResponse("AdminServiceSuccess", adminServiceSchema, "Service returned.");
successResponse(
  "CustomerServiceRequestCreated",
  customerServiceRequestSchema,
  "Service request created.",
);
successResponse(
  "CustomerServiceRequestSuccess",
  customerServiceRequestSchema,
  "Customer service request returned.",
);
successResponse(
  "CustomerServiceRequestListSuccess",
  paginatedItemsSchema(customerServiceRequestSchema),
  "Paginated customer service requests returned.",
);
successResponse(
  "AdminServiceRequestSuccess",
  adminServiceRequestSchema,
  "Administrative service request returned.",
);
successResponse(
  "AdminServiceRequestListSuccess",
  paginatedItemsSchema(adminServiceRequestSchema),
  "Paginated service requests returned.",
);
successResponse(
  "ApprovedServiceRequestSuccess",
  z.object({ workOrder: serviceRequestWorkOrderSummarySchema }).strict(),
  "Service request approved and work order created.",
);
successResponse(
  "AdminTechnicianListSuccess",
  paginatedItemsSchema(adminTechnicianSchema),
  "Paginated eligible technicians returned.",
);
successResponse(
  "AdminTechnicianDetailSuccess",
  adminTechnicianDetailSchema,
  "Technician details and availability returned.",
);
successResponse(
  "TechnicianAvailabilitySuccess",
  technicianAvailabilityResultSchema,
  "Technician availability returned.",
);
successResponse("AdminAssignmentCreated", adminAssignmentSchema, "Technician assignment created.");
successResponse("AdminAssignmentSuccess", adminAssignmentSchema, "Technician assignment returned.");
successResponse(
  "AdminAssignmentListSuccess",
  paginatedItemsSchema(adminAssignmentSchema),
  "Paginated work order assignments returned.",
);
successResponse(
  "TechnicianAssignmentSuccess",
  technicianAssignmentSchema,
  "Technician assignment returned.",
);
successResponse(
  "TechnicianAssignmentListSuccess",
  paginatedItemsSchema(technicianAssignmentSchema),
  "Paginated technician assignments returned.",
);
successResponse("AppointmentCreated", appointmentSchema, "Appointment scheduled.");
successResponse("AppointmentSuccess", appointmentSchema, "Appointment returned.");
successResponse(
  "AppointmentListSuccess",
  paginatedItemsSchema(appointmentSchema),
  "Paginated appointments returned.",
);
successResponse("CancelledWorkOrderSuccess", cancelledWorkOrderSchema, "Work order cancelled.");
successResponse(
  "TechnicianExecutionWorkOrderListSuccess",
  paginatedItemsSchema(technicianExecutionWorkOrderSchema),
  "Paginated work orders assigned to the authenticated technician.",
);
successResponse(
  "TechnicianExecutionWorkOrderSuccess",
  technicianExecutionWorkOrderSchema,
  "Technician work order execution details returned.",
);
successResponse(
  "WorkExecutionReportsSuccess",
  z.array(workExecutionServiceReportSchema),
  "Service reports returned.",
);
successResponse("WorkArrivalSuccess", arrivalResultSchema, "Technician arrival recorded.");
successResponse("WorkStartedSuccess", workStartedResultSchema, "Work started.");
successResponse("WorkProgressUpdatedSuccess", workProgressResultSchema, "Work progress updated.");
successResponse("WorkCompletedSuccess", workCompletedResultSchema, "Work order completed.");
successResponse(
  "WorkExecutionReportCreated",
  workExecutionServiceReportSchema,
  "Service report submitted.",
);
successResponse(
  "AdminExecutionWorkOrderListSuccess",
  paginatedItemsSchema(adminExecutionWorkOrderSchema),
  "Paginated work order execution records returned.",
);
successResponse(
  "AdminExecutionWorkOrderSuccess",
  adminExecutionWorkOrderSchema,
  "Work order execution details returned.",
);
successResponse(
  "TechnicianAttachmentCreated",
  privateAttachmentSchema,
  "Attachment uploaded with a short-lived signed private delivery URL.",
);
successResponse(
  "TechnicianAttachmentListSuccess",
  z.array(privateAttachmentSchema),
  "Attachment metadata and short-lived signed private delivery URLs returned.",
);
successResponse(
  "WorkOrderAttachmentMetadataListSuccess",
  z.array(attachmentMetadataSchema),
  "Work order attachment metadata returned without signed delivery URLs.",
);
successResponse(
  "AttachmentDeletedSuccess",
  attachmentDeletedSchema,
  "Work order attachment deleted.",
);
successResponse("InvoiceCreated", invoiceSchema, "Draft invoice generated.");
successResponse("InvoiceSuccess", invoiceSchema, "Invoice returned.");
successResponse(
  "InvoiceListSuccess",
  paginatedItemsSchema(invoiceSchema),
  "Paginated invoices returned.",
);
successResponse("PaymentSuccess", paymentSchema, "Payment returned.");
successResponse(
  "PaymentListSuccess",
  paginatedItemsSchema(paymentSchema),
  "Paginated payments returned.",
);
successResponse(
  "CheckoutSessionCreated",
  checkoutSessionResultSchema,
  "Stripe Checkout session created or retrieved.",
);
successResponse(
  "StripeWebhookSuccess",
  stripeWebhookResultSchema,
  "Stripe webhook event acknowledged.",
);
successResponse("ReviewCreated", reviewSchema, "Customer review created and awaiting moderation.");
successResponse("ReviewSuccess", reviewSchema, "Review returned or moderated.");
successResponse("ReviewListSuccess", paginatedItemsSchema(reviewSchema), "Reviews returned.");

for (const [name, scheme] of Object.entries(securitySchemes)) {
  openApiRegistry.registerComponent("securitySchemes", name, scheme);
}

for (const [name, parameter] of Object.entries(openApiParameters)) {
  openApiRegistry.registerComponent("parameters", name, parameter);
}

const envelopeSuccess = {
  "application/json": { schema: { $ref: "#/components/schemas/ApiSuccessEnvelope" } },
};
const envelopeError = {
  "application/json": { schema: { $ref: "#/components/schemas/ApiErrorEnvelope" } },
};

const reusableResponses = {
  Ok: { description: "Request completed successfully.", content: envelopeSuccess },
  Created: { description: "Resource created successfully.", content: envelopeSuccess },
  NoContent: { description: "Request completed successfully with no response body." },
  BadRequest: {
    description: "The request is malformed or failed validation.",
    content: envelopeError,
  },
  Unauthorized: {
    description: "Authentication is missing, invalid, expired, or the account is inactive.",
    content: envelopeError,
  },
  Forbidden: {
    description: "The authenticated user does not have permission for this operation.",
    content: envelopeError,
  },
  NotFound: {
    description: "The requested resource was not found.",
    content: envelopeError,
  },
  Conflict: {
    description: "The request conflicts with the current resource state.",
    content: envelopeError,
  },
  TooManyRequests: {
    description: "The request rate limit was exceeded. Retry after the indicated delay.",
    headers: {
      "Retry-After": {
        description: "Seconds to wait before retrying the request.",
        schema: { type: "string" },
      },
    },
    content: {
      "application/json": {
        schema: { $ref: "#/components/schemas/ApiErrorEnvelope" },
        examples: {
          rateLimitExceeded: {
            value: {
              success: false,
              message: "Too many requests. Please try again later.",
              errors: [
                {
                  code: "RATE_LIMIT_EXCEEDED",
                  message: "Too many requests. Please try again later.",
                },
              ],
            },
          },
        },
      },
    },
  },
  PayloadTooLarge: {
    description: "The uploaded file exceeds the 5 MB limit.",
    content: envelopeError,
  },
  InternalServerError: {
    description: "An unexpected server error occurred. Internal details are not returned.",
    content: envelopeError,
  },
  BadGateway: {
    description: "An external provider operation failed.",
    content: envelopeError,
  },
  ServiceUnavailable: {
    description: "A required service or provider, including rate limiting, is unavailable.",
    content: {
      "application/json": {
        schema: { $ref: "#/components/schemas/ApiErrorEnvelope" },
        examples: {
          rateLimitUnavailable: {
            value: {
              success: false,
              message: "Service is temporarily unavailable.",
              errors: [
                {
                  code: "RATE_LIMIT_UNAVAILABLE",
                  message: "Service is temporarily unavailable.",
                },
              ],
            },
          },
        },
      },
    },
  },
} as const;

for (const [name, response] of Object.entries(reusableResponses)) {
  openApiRegistry.registerComponent("responses", name, response);
}

const generator = new OpenApiGeneratorV31(openApiRegistry.definitions);

export const openApiDocument: ReturnType<OpenApiGeneratorV31["generateDocument"]> =
  generator.generateDocument({
    openapi: "3.1.0",
    info: {
      title: "Fieldora API",
      version: "1.0.0",
      description:
        "Fieldora is a Field Service Management System supporting customer service requests, technician assignment, appointment scheduling, work execution, invoicing, and Stripe payments.",
    },
    servers: [{ url: "http://localhost:3000", description: "Local development" }],
    tags: [
      { name: "Authentication", description: "Registration, sign-in, and token lifecycle." },
      {
        name: "Users",
        description: "Current-user, customer, technician, and admin user operations.",
      },
      { name: "Customer Addresses", description: "Customer-owned address management." },
      {
        name: "Public Catalog",
        description: "Public discovery of active service categories and services.",
      },
      { name: "Admin Categories", description: "Administrative service-category management." },
      { name: "Admin Services", description: "Administrative service management." },
      { name: "Service Requests", description: "Customer requests and administrative review." },
      { name: "Scheduling", description: "Technician assignments and appointments." },
      { name: "Work Execution", description: "Technician work orders, reports, and attachments." },
      { name: "Invoices", description: "Invoice management and customer invoice access." },
      { name: "Payments", description: "Stripe checkout, payment records, and webhooks." },
      { name: "Reviews", description: "Customer work-order reviews and admin moderation." },
      { name: "Audit Logs", description: "Administrative audit logging and security trails." },
      { name: "Notifications", description: "In-app user notifications and admin management." },
      { name: "Reports", description: "Role-scoped analytics and reporting summaries." },
      { name: "Health", description: "Application health and readiness." },
    ],
  });
