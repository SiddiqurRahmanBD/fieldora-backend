import assert from "node:assert/strict";
import { test } from "node:test";
import { openApiDocument } from "../dist/openapi/index.js";

function findUnresolvedReferences(value, root, path = "$") {
  if (Array.isArray(value)) {
    return value.flatMap((item, index) =>
      findUnresolvedReferences(item, root, `${path}[${index}]`),
    );
  }
  if (!value || typeof value !== "object") {
    return [];
  }

  const unresolved = [];
  if (typeof value.$ref === "string" && value.$ref.startsWith("#/")) {
    const target = value.$ref
      .slice(2)
      .split("/")
      .map((segment) => segment.replaceAll("~1", "/").replaceAll("~0", "~"));
    let current = root;
    for (const segment of target) {
      current = current?.[segment];
    }
    if (current === undefined) unresolved.push(`${path}: ${value.$ref}`);
  }

  for (const [key, child] of Object.entries(value)) {
    unresolved.push(...findUnresolvedReferences(child, root, `${path}.${key}`));
  }
  return unresolved;
}

function getOperations() {
  return Object.entries(openApiDocument.paths).flatMap(([path, pathItem]) =>
    Object.entries(pathItem)
      .filter(([method]) =>
        ["get", "post", "put", "patch", "delete", "options", "head"].includes(method),
      )
      .map(([method, operation]) => ({ method, path, operation })),
  );
}

const operationKey = ({ method, path }) => `${method.toUpperCase()} ${path}`;
const step175Operations = [
  "GET /api/v1/technicians/me/work-orders",
  "GET /api/v1/technicians/me/work-orders/{workOrderId}",
  "GET /api/v1/technicians/me/work-orders/{workOrderId}/reports",
  "POST /api/v1/technicians/me/work-orders/{workOrderId}/attachments",
  "GET /api/v1/technicians/me/work-orders/{workOrderId}/attachments",
  "DELETE /api/v1/technicians/me/work-orders/{workOrderId}/attachments/{attachmentId}",
  "POST /api/v1/technicians/me/work-orders/{workOrderId}/arrival",
  "PATCH /api/v1/technicians/me/work-orders/{workOrderId}/start",
  "PATCH /api/v1/technicians/me/work-orders/{workOrderId}/progress",
  "POST /api/v1/technicians/me/work-orders/{workOrderId}/report",
  "PATCH /api/v1/technicians/me/work-orders/{workOrderId}/complete",
  "GET /api/v1/customers/me/work-orders/{workOrderId}/attachments",
  "GET /api/v1/admin/work-orders/execution",
  "GET /api/v1/admin/work-orders/{workOrderId}/execution",
  "GET /api/v1/admin/work-orders/{workOrderId}/reports",
  "GET /api/v1/admin/work-orders/{workOrderId}/attachments",
  "DELETE /api/v1/admin/work-orders/{workOrderId}/attachments/{attachmentId}",
];
const step176Operations = [
  "POST /api/v1/admin/work-orders/{workOrderId}/invoice",
  "GET /api/v1/admin/invoices",
  "GET /api/v1/admin/invoices/{invoiceId}",
  "PATCH /api/v1/admin/invoices/{invoiceId}",
  "PATCH /api/v1/admin/invoices/{invoiceId}/finalize",
  "PATCH /api/v1/admin/invoices/{invoiceId}/cancel",
  "GET /api/v1/customers/me/invoices",
  "GET /api/v1/customers/me/invoices/{invoiceId}",
  "GET /api/v1/admin/payments",
  "GET /api/v1/admin/payments/{paymentId}",
  "POST /api/v1/customers/me/invoices/{invoiceId}/payments/checkout",
  "GET /api/v1/customers/me/payments",
  "GET /api/v1/customers/me/payments/{paymentId}",
  "POST /api/v1/payments/stripe/webhook",
];
const reviewOperations = [
  "POST /api/v1/customers/me/work-orders/{workOrderId}/reviews",
  "GET /api/v1/customers/me/reviews",
  "GET /api/v1/customers/me/reviews/{reviewId}",
  "GET /api/v1/admin/reviews",
  "GET /api/v1/admin/reviews/{reviewId}",
  "PATCH /api/v1/admin/reviews/{reviewId}/publication",
];
const addressOperations = [
  "POST /api/v1/customers/me/addresses",
  "GET /api/v1/customers/me/addresses",
  "GET /api/v1/customers/me/addresses/{addressId}",
  "PATCH /api/v1/customers/me/addresses/{addressId}",
  "DELETE /api/v1/customers/me/addresses/{addressId}",
];
const auditOperations = [
  "GET /api/v1/admin/audit-logs",
  "GET /api/v1/admin/audit-logs/{auditLogId}",
];
const notificationOperations = [
  "GET /api/v1/notifications",
  "PATCH /api/v1/notifications/read-all",
  "GET /api/v1/notifications/{notificationId}",
  "PATCH /api/v1/notifications/{notificationId}/read",
  "DELETE /api/v1/notifications/{notificationId}",
  "GET /api/v1/admin/notifications",
  "POST /api/v1/admin/notifications",
  "GET /api/v1/admin/notifications/{notificationId}",
  "DELETE /api/v1/admin/notifications/{notificationId}",
];
const reportOperations = [
  "GET /api/v1/admin/reports/overview",
  "GET /api/v1/admin/reports/revenue",
  "GET /api/v1/admin/reports/services",
  "GET /api/v1/admin/reports/technicians",
  "GET /api/v1/admin/reports/customers",
  "GET /api/v1/admin/reports/reviews",
  "GET /api/v1/admin/reports/operations",
  "GET /api/v1/customers/me/reports/summary",
  "GET /api/v1/technicians/me/reports/summary",
];

test("OpenAPI foundation has the expected document metadata", () => {
  assert.equal(openApiDocument.openapi, "3.1.0");
  assert.equal(openApiDocument.info.title, "Fieldora API");
  assert.equal(openApiDocument.info.version, "1.0.0");
  assert.equal(openApiDocument.servers[0].url, "http://localhost:3000");
  assert.equal(Object.keys(openApiDocument.paths).length, 97);
});

test("OpenAPI foundation registers security schemes", () => {
  const schemes = openApiDocument.components.securitySchemes;
  assert.equal(schemes.BearerAccessToken.type, "http");
  assert.equal(schemes.BearerAccessToken.scheme, "bearer");
  assert.equal(schemes.RefreshCookie.type, "apiKey");
  assert.equal(schemes.RefreshCookie.in, "cookie");
  assert.equal(schemes.RefreshCookie.name, "fieldora_refresh");
  assert.equal(schemes.StripeSignatureHeader.type, "apiKey");
  assert.equal(schemes.StripeSignatureHeader.in, "header");
  assert.equal(schemes.StripeSignatureHeader.name, "stripe-signature");
  assert.match(schemes.BearerAccessToken.description, /Authorization: Bearer/);
  assert.match(schemes.BearerAccessToken.description, /active, non-deleted account/);
  assert.match(schemes.BearerAccessToken.description, /does not enforce RBAC/);
  assert.match(schemes.RefreshCookie.description, /HttpOnly/);
  assert.match(schemes.RefreshCookie.description, /\/api\/v1\/auth/);
  assert.match(schemes.RefreshCookie.description, /default lax/);
  assert.match(
    schemes.RefreshCookie.description,
    /Secure is enabled only when NODE_ENV is production/,
  );
  assert.match(schemes.RefreshCookie.description, /rotates the cookie/);
  assert.match(schemes.RefreshCookie.description, /clears the cookie/);
  assert.match(schemes.StripeSignatureHeader.description, /raw application\/json request body/);
  assert.match(schemes.StripeSignatureHeader.description, /not Bearer authentication/);
});

test("shared response components use the standard success and error envelopes", () => {
  const schemas = openApiDocument.components.schemas;
  const successSchema = schemas.ApiSuccessEnvelope;
  const errorSchema = schemas.ApiErrorEnvelope;
  assert.deepEqual(Object.keys(successSchema.properties).sort(), ["data", "message", "success"]);
  assert.deepEqual(successSchema.required.sort(), ["data", "message", "success"]);
  assert.deepEqual(Object.keys(errorSchema.properties).sort(), ["errors", "message", "success"]);
  assert.deepEqual(errorSchema.required.sort(), ["errors", "message", "success"]);
  assert.deepEqual(schemas.ApiErrorDetail.required, ["message"]);
  assert.equal(schemas.ApiErrorDetail.properties.field.type, "string");
  assert.equal(schemas.ApiErrorDetail.properties.code.type, "string");
});

test("shared pagination and common identifier/date schemas match runtime shapes", () => {
  const schemas = openApiDocument.components.schemas;
  assert.deepEqual(Object.keys(schemas.Pagination.properties).sort(), [
    "page",
    "pageSize",
    "totalItems",
    "totalPages",
  ]);
  assert.deepEqual(Object.keys(schemas.PaginatedData.properties).sort(), ["items", "pagination"]);
  assert.equal(schemas.PaginatedData.properties.items.type, "array");
  assert.equal(schemas.PaginatedData.properties.pagination.type, "object");
  assert.deepEqual(Object.keys(schemas.PaginatedData.properties.pagination.properties).sort(), [
    "page",
    "pageSize",
    "totalItems",
    "totalPages",
  ]);
  assert.equal(schemas.Uuid.type, "string");
  assert.equal(schemas.Uuid.format, "uuid");
  assert.equal(schemas.DateTime.type, "string");
  assert.equal(schemas.DateTime.format, "date-time");
  assert.deepEqual(schemas.ApplicationRole.enum, ["CUSTOMER", "TECHNICIAN", "ADMIN"]);
});

test("supported reusable response components are registered with matching envelopes", () => {
  const responses = openApiDocument.components.responses;
  const expected = [
    "AdminCategoryListSuccess",
    "AdminCategorySuccess",
    "AdminOverviewReportSuccess",
    "AdminServiceListSuccess",
    "AdminServiceSuccess",
    "AuditLogListSuccess",
    "AuditLogSuccess",
    "CustomerAnalyticsReportSuccess",
    "CustomerSummaryReportSuccess",
    "DeletedNotificationSuccess",
    "MarkAllNotificationsReadSuccess",
    "NotificationCreated",
    "NotificationListSuccess",
    "NotificationSuccess",
    "OperationalAnalyticsReportSuccess",
    "RevenueReportSuccess",
    "ReviewAnalyticsReportSuccess",
    "ServiceAnalyticsReportSuccess",
    "TechnicianAnalyticsReportSuccess",
    "TechnicianSummaryReportSuccess",
    "AuthSessionSuccess",
    "Ok",
    "Created",
    "CreatedTechnicianSuccess",
    "CustomerAddressCreated",
    "CustomerAddressDeletedSuccess",
    "CustomerAddressListSuccess",
    "CustomerAddressSuccess",
    "CustomerProfileSuccess",
    "EmptySuccess",
    "NoContent",
    "GoogleLinkSuccess",
    "BadRequest",
    "Unauthorized",
    "Forbidden",
    "NotFound",
    "Conflict",
    "TooManyRequests",
    "PayloadTooLarge",
    "InternalServerError",
    "BadGateway",
    "ServiceUnavailable",
    "RegistrationCreated",
    "RefreshSuccess",
    "PublicCategoryListSuccess",
    "PublicServiceListSuccess",
    "PublicServiceSuccess",
    "SafeUserListSuccess",
    "SafeUserSuccess",
    "TechnicianProfileSuccess",
    "AdminExecutionWorkOrderListSuccess",
    "AdminExecutionWorkOrderSuccess",
    "AttachmentDeletedSuccess",
    "TechnicianAttachmentCreated",
    "TechnicianAttachmentListSuccess",
    "TechnicianExecutionWorkOrderListSuccess",
    "TechnicianExecutionWorkOrderSuccess",
    "WorkArrivalSuccess",
    "WorkCompletedSuccess",
    "WorkExecutionReportCreated",
    "WorkExecutionReportsSuccess",
    "WorkOrderAttachmentMetadataListSuccess",
    "WorkProgressUpdatedSuccess",
    "WorkStartedSuccess",
    "CheckoutSessionCreated",
    "InvoiceCreated",
    "InvoiceListSuccess",
    "InvoiceSuccess",
    "PaymentListSuccess",
    "PaymentSuccess",
    "StripeWebhookSuccess",
    "ReviewCreated",
    "ReviewSuccess",
    "ReviewListSuccess",
    "AdminServiceRequestListSuccess",
    "AdminServiceRequestSuccess",
    "AdminTechnicianDetailSuccess",
    "AdminTechnicianListSuccess",
    "AdminAssignmentCreated",
    "AdminAssignmentListSuccess",
    "AdminAssignmentSuccess",
    "AppointmentCreated",
    "AppointmentListSuccess",
    "AppointmentSuccess",
    "ApprovedServiceRequestSuccess",
    "CancelledWorkOrderSuccess",
    "CustomerServiceRequestCreated",
    "CustomerServiceRequestListSuccess",
    "CustomerServiceRequestSuccess",
    "TechnicianAssignmentListSuccess",
    "TechnicianAssignmentSuccess",
    "TechnicianAvailabilitySuccess",
  ];
  assert.deepEqual(Object.keys(responses).sort(), expected.sort());
  assert.equal(
    responses.Ok.content["application/json"].schema.$ref,
    "#/components/schemas/ApiSuccessEnvelope",
  );
  assert.equal(
    responses.Created.content["application/json"].schema.$ref,
    "#/components/schemas/ApiSuccessEnvelope",
  );
  assert.equal(responses.NoContent.content, undefined);
  for (const name of [
    "BadRequest",
    "Unauthorized",
    "Forbidden",
    "NotFound",
    "Conflict",
    "PayloadTooLarge",
    "InternalServerError",
    "BadGateway",
    "ServiceUnavailable",
  ]) {
    assert.equal(
      responses[name].content["application/json"].schema.$ref,
      "#/components/schemas/ApiErrorEnvelope",
      `${name} should use the actual error envelope`,
    );
  }
  assert.equal(responses.TooManyRequests.headers["Retry-After"].schema.type, "string");
  assert.match(JSON.stringify(responses.TooManyRequests), /RATE_LIMIT_EXCEEDED/);
  assert.equal(
    responses.ServiceUnavailable.content["application/json"].schema.$ref,
    "#/components/schemas/ApiErrorEnvelope",
  );
  assert.match(JSON.stringify(responses.ServiceUnavailable), /RATE_LIMIT_UNAVAILABLE/);
  assert.match(responses.PayloadTooLarge.description, /5 MB/);
  assert.equal(responses.UnprocessableEntity, undefined);
});

test("reusable parameters describe UUIDs, pagination, refresh cookies, and Stripe signatures", () => {
  const parameters = openApiDocument.components.parameters;
  assert.equal(parameters.UuidPathParameter.in, "path");
  assert.equal(parameters.UuidPathParameter.required, true);
  assert.equal(parameters.UuidPathParameter.schema.format, "uuid");
  assert.equal(parameters.PageQueryParameter.in, "query");
  assert.equal(parameters.PageQueryParameter.schema.default, "1");
  assert.equal(parameters.PageSizeQueryParameter.schema.default, "20");
  assert.equal(parameters.RefreshCookieHeader.in, "cookie");
  assert.equal(parameters.RefreshCookieHeader.name, "fieldora_refresh");
  assert.equal(parameters.StripeSignatureHeader.in, "header");
  assert.equal(parameters.StripeSignatureHeader.name, "stripe-signature");
  assert.match(parameters.StripeSignatureHeader.description, /raw application\/json request body/);
});

test("representative Zod schemas describe client-facing inputs", () => {
  const schemas = openApiDocument.components.schemas;
  assert.deepEqual(Object.keys(schemas.LoginRequest.properties).sort(), ["email", "password"]);
  assert.deepEqual(Object.keys(schemas.CustomerRegistrationRequest.properties).sort(), [
    "email",
    "name",
    "password",
  ]);
  assert.deepEqual(Object.keys(schemas.CreateTechnicianRequest.properties).sort(), [
    "bio",
    "email",
    "experienceYears",
    "firstName",
    "hourlyRate",
    "lastName",
    "password",
    "phone",
    "serviceArea",
  ]);
  assert.equal(schemas.CreateTechnicianRequest.additionalProperties, false);
  assert.equal(schemas.UserIdParams.properties.userId.format, "uuid");
  assert.equal(schemas.AdminUsersQuery.properties.page.type, "string");
  assert.equal(schemas.AdminUsersQuery.properties.pageSize.type, "string");
});

test("all registered authentication, user, and catalog operations remain documented", () => {
  const expectedOperations = [
    "POST /api/v1/auth/register",
    "POST /api/v1/auth/login",
    "POST /api/v1/auth/google",
    "POST /api/v1/auth/google/link",
    "POST /api/v1/auth/refresh",
    "POST /api/v1/auth/logout",
    "GET /api/v1/users/me",
    "PATCH /api/v1/users/me",
    "GET /api/v1/users/me/customer-profile",
    "PATCH /api/v1/users/me/customer-profile",
    "GET /api/v1/users/me/technician-profile",
    "PATCH /api/v1/users/me/technician-profile",
    "POST /api/v1/users/change-password",
    "GET /api/v1/admin/users",
    "POST /api/v1/admin/users/technicians",
    "GET /api/v1/admin/users/{userId}",
    "PATCH /api/v1/admin/users/{userId}/status",
    "PATCH /api/v1/admin/users/{userId}/technician-profile",
    "GET /api/v1/service-categories",
    "GET /api/v1/services",
    "GET /api/v1/services/{serviceId}",
    "POST /api/v1/admin/service-categories",
    "GET /api/v1/admin/service-categories",
    "GET /api/v1/admin/service-categories/{categoryId}",
    "PATCH /api/v1/admin/service-categories/{categoryId}",
    "DELETE /api/v1/admin/service-categories/{categoryId}",
    "POST /api/v1/admin/services",
    "GET /api/v1/admin/services",
    "GET /api/v1/admin/services/{serviceId}",
    "PATCH /api/v1/admin/services/{serviceId}",
    "PATCH /api/v1/admin/services/{serviceId}/status",
    "DELETE /api/v1/admin/services/{serviceId}",
  ];
  const actualOperations = getOperations()
    .map(operationKey)
    .filter(
      (key) =>
        !key.includes("/service-requests") &&
        !key.includes("/technicians/") &&
        !key.includes("/customers/") &&
        !key.includes("/admin/technicians") &&
        !key.includes("/admin/work-orders/") &&
        !key.includes("/admin/assignments/") &&
        !key.includes("/admin/appointments/") &&
        !key.includes("/invoices") &&
        !key.includes("/payments/") &&
        !key.includes("/admin/payments") &&
        !key.includes("/reviews") &&
        !key.includes("/audit-logs") &&
        !key.includes("/notifications") &&
        !key.includes("/reports/"),
    )
    .sort();
  assert.equal(actualOperations.length, 32);
  assert.deepEqual(actualOperations, expectedOperations.sort());
});

test("all service request and scheduling operations for Step 17.4 are documented exactly", () => {
  const expectedOperations = [
    "POST /api/v1/service-requests",
    "GET /api/v1/service-requests/my",
    "GET /api/v1/service-requests/{requestId}",
    "PATCH /api/v1/service-requests/{requestId}/cancel",
    "GET /api/v1/admin/service-requests",
    "GET /api/v1/admin/service-requests/{requestId}",
    "PATCH /api/v1/admin/service-requests/{requestId}/approve",
    "PATCH /api/v1/admin/service-requests/{requestId}/reject",
    "GET /api/v1/admin/technicians",
    "GET /api/v1/admin/technicians/{technicianProfileId}",
    "GET /api/v1/admin/technicians/{technicianProfileId}/availability",
    "POST /api/v1/admin/work-orders/{workOrderId}/assignments",
    "PATCH /api/v1/admin/work-orders/{workOrderId}/cancel",
    "GET /api/v1/admin/work-orders/{workOrderId}/assignments",
    "POST /api/v1/admin/work-orders/{workOrderId}/appointments",
    "GET /api/v1/admin/work-orders/{workOrderId}/appointments",
    "PATCH /api/v1/admin/assignments/{assignmentId}/reassign",
    "PATCH /api/v1/admin/appointments/{appointmentId}/reschedule",
    "GET /api/v1/technicians/me/assignments",
    "PATCH /api/v1/technicians/me/assignments/{assignmentId}/accept",
    "PATCH /api/v1/technicians/me/assignments/{assignmentId}/decline",
    "GET /api/v1/technicians/me/appointments",
  ];
  const actualOperations = getOperations()
    .map(operationKey)
    .filter(
      (key) =>
        !step175Operations.includes(key) &&
        !step176Operations.includes(key) &&
        !reviewOperations.includes(key) &&
        !addressOperations.includes(key) &&
        !auditOperations.includes(key) &&
        !notificationOperations.includes(key) &&
        !reportOperations.includes(key),
    )
    .sort();
  assert.equal(actualOperations.length, 54);
  assert.deepEqual(
    actualOperations,
    [
      ...expectedOperations,
      ...[
        "POST /api/v1/auth/register",
        "POST /api/v1/auth/login",
        "POST /api/v1/auth/google",
        "POST /api/v1/auth/google/link",
        "POST /api/v1/auth/refresh",
        "POST /api/v1/auth/logout",
        "GET /api/v1/users/me",
        "PATCH /api/v1/users/me",
        "GET /api/v1/users/me/customer-profile",
        "PATCH /api/v1/users/me/customer-profile",
        "GET /api/v1/users/me/technician-profile",
        "PATCH /api/v1/users/me/technician-profile",
        "POST /api/v1/users/change-password",
        "GET /api/v1/admin/users",
        "POST /api/v1/admin/users/technicians",
        "GET /api/v1/admin/users/{userId}",
        "PATCH /api/v1/admin/users/{userId}/status",
        "PATCH /api/v1/admin/users/{userId}/technician-profile",
        "GET /api/v1/service-categories",
        "GET /api/v1/services",
        "GET /api/v1/services/{serviceId}",
        "POST /api/v1/admin/service-categories",
        "GET /api/v1/admin/service-categories",
        "GET /api/v1/admin/service-categories/{categoryId}",
        "PATCH /api/v1/admin/service-categories/{categoryId}",
        "DELETE /api/v1/admin/service-categories/{categoryId}",
        "POST /api/v1/admin/services",
        "GET /api/v1/admin/services",
        "GET /api/v1/admin/services/{serviceId}",
        "PATCH /api/v1/admin/services/{serviceId}",
        "PATCH /api/v1/admin/services/{serviceId}/status",
        "DELETE /api/v1/admin/services/{serviceId}",
      ],
    ].sort(),
  );
});

test("all Step 17.5 work execution and attachment routes are documented exactly", () => {
  const actual = getOperations()
    .map(operationKey)
    .filter(
      (key) =>
        !step176Operations.includes(key) &&
        !reviewOperations.includes(key) &&
        !addressOperations.includes(key) &&
        !auditOperations.includes(key) &&
        !notificationOperations.includes(key) &&
        !reportOperations.includes(key),
    )
    .sort();
  assert.equal(actual.length, 71);
  assert.deepEqual(
    actual.filter((key) => step175Operations.includes(key)),
    [...step175Operations].sort(),
  );
});

test("Step 18 review routes are documented with the existing API operations", () => {
  const actual = getOperations().map(operationKey).sort();
  assert.equal(actual.length, 116);
  assert.deepEqual(
    actual.filter((key) => step176Operations.includes(key)),
    [...step176Operations].sort(),
  );
  assert.deepEqual(
    actual.filter((key) => reviewOperations.includes(key)),
    [...reviewOperations].sort(),
  );
  assert.deepEqual(
    actual.filter((key) => addressOperations.includes(key)),
    [...addressOperations].sort(),
  );
  assert.deepEqual(
    actual.filter((key) => auditOperations.includes(key)),
    [...auditOperations].sort(),
  );
  assert.deepEqual(
    actual.filter((key) => notificationOperations.includes(key)),
    [...notificationOperations].sort(),
  );
  assert.deepEqual(
    actual.filter((key) => reportOperations.includes(key)),
    [...reportOperations].sort(),
  );
});

test("notification operations document schemas, referenced parameters, roles, and errors", () => {
  const schemas = openApiDocument.components.schemas;
  const responses = openApiDocument.components.responses;
  const paths = openApiDocument.paths;

  assert.equal(schemas.Notification.properties.id.format, "uuid");
  assert.equal(schemas.Notification.properties.userId.format, "uuid");
  assert.equal(schemas.Notification.additionalProperties, false);
  assert.equal(schemas.CreateAdminNotificationRequest.additionalProperties, false);
  assert.deepEqual(schemas.CreateAdminNotificationRequest.required, ["userId", "title", "body"]);

  const listData = schemas.NotificationListSuccessBody.properties.data;
  assert.deepEqual(listData.required.sort(), ["items", "pagination"]);
  assert.deepEqual(listData.properties.items.items, schemas.Notification);
  assert.equal(
    responses.NotificationListSuccess.content["application/json"].schema.$ref,
    "#/components/schemas/NotificationListSuccessBody",
  );

  for (const op of [
    paths["/api/v1/notifications"].get,
    paths["/api/v1/notifications/read-all"].patch,
    paths["/api/v1/notifications/{notificationId}"].get,
    paths["/api/v1/notifications/{notificationId}/read"].patch,
    paths["/api/v1/notifications/{notificationId}"].delete,
  ]) {
    assert.deepEqual(op.security, [{ BearerAccessToken: [] }]);
    assert.deepEqual(op["x-required-roles"], ["CUSTOMER", "TECHNICIAN", "ADMIN"]);
    assert.ok(op.responses["401"]);
    assert.ok(op.responses["403"]);
    assert.ok(op.responses["500"]);
  }

  for (const op of [
    paths["/api/v1/admin/notifications"].get,
    paths["/api/v1/admin/notifications"].post,
    paths["/api/v1/admin/notifications/{notificationId}"].get,
    paths["/api/v1/admin/notifications/{notificationId}"].delete,
  ]) {
    assert.deepEqual(op.security, [{ BearerAccessToken: [] }]);
    assert.deepEqual(op["x-required-roles"], ["ADMIN"]);
    assert.ok(op.responses["400"]);
    assert.ok(op.responses["401"]);
    assert.ok(op.responses["403"]);
    assert.ok(op.responses["500"]);
  }
  assert.equal(
    paths["/api/v1/admin/notifications"].post.responses["409"].$ref,
    "#/components/responses/Conflict",
  );
});

test("audit log operations document paginated schema, referenced parameters, roles, and errors", () => {
  const schemas = openApiDocument.components.schemas;
  const responses = openApiDocument.components.responses;
  const paths = openApiDocument.paths;

  assert.equal(schemas.AuditLog.properties.id.format, "uuid");
  assert.equal(schemas.AuditLog.properties.actorId.format, "uuid");
  assert.equal(schemas.AuditLog.additionalProperties, false);

  assert.equal(
    responses.AuditLogListSuccess.content["application/json"].schema.$ref,
    "#/components/schemas/AuditLogListSuccessBody",
  );
  const listData = schemas.AuditLogListSuccessBody.properties.data;
  assert.deepEqual(listData.required.sort(), ["items", "pagination"]);
  assert.deepEqual(listData.properties.items.items, schemas.AuditLog);
  assert.deepEqual(listData.properties.pagination.required.sort(), [
    "page",
    "pageSize",
    "totalItems",
    "totalPages",
  ]);

  const list = paths["/api/v1/admin/audit-logs"].get;
  const item = paths["/api/v1/admin/audit-logs/{auditLogId}"].get;
  for (const operation of [list, item]) {
    assert.deepEqual(operation.security, [{ BearerAccessToken: [] }]);
    assert.deepEqual(operation["x-required-roles"], ["ADMIN"]);
    assert.ok(operation.responses["400"]);
    assert.ok(operation.responses["401"]);
    assert.ok(operation.responses["403"]);
    assert.ok(operation.responses["500"]);
  }
  assert.equal(list.responses["200"].$ref, "#/components/responses/AuditLogListSuccess");
  assert.equal(item.responses["200"].$ref, "#/components/responses/AuditLogSuccess");
  assert.equal(item.responses["404"].$ref, "#/components/responses/NotFound");

  const listParamRefs = list.parameters.map((parameter) => parameter.$ref);
  for (const ref of [
    "#/components/parameters/PageQueryParameter",
    "#/components/parameters/PageSizeQueryParameter",
    "#/components/parameters/AuditLogActorIdQueryParameter",
    "#/components/parameters/AuditLogActionQueryParameter",
    "#/components/parameters/AuditLogEntityTypeQueryParameter",
    "#/components/parameters/AuditLogEntityIdQueryParameter",
    "#/components/parameters/AuditLogStartDateQueryParameter",
    "#/components/parameters/AuditLogEndDateQueryParameter",
    "#/components/parameters/AuditLogSortByQueryParameter",
    "#/components/parameters/DescendingSortOrderQueryParameter",
  ]) {
    assert.ok(listParamRefs.includes(ref), `Missing audit list parameter ${ref}`);
  }
  assert.deepEqual(item.parameters, [{ $ref: "#/components/parameters/AuditLogIdPathParameter" }]);
});

test("customer address operations document strict schemas, roles, and error responses", () => {
  const schemas = openApiDocument.components.schemas;
  const paths = openApiDocument.paths;
  assert.deepEqual(schemas.CreateCustomerAddressRequest.required, ["line1", "city", "countryCode"]);
  assert.equal(schemas.CreateCustomerAddressRequest.additionalProperties, false);
  assert.equal(schemas.UpdateCustomerAddressRequest.additionalProperties, false);
  assert.equal(schemas.CustomerAddress.properties.id.format, "uuid");
  assert.equal(schemas.CustomerAddress.properties.customerId, undefined);
  assert.equal(schemas.CustomerAddress.properties.deletedAt, undefined);

  const collection = paths["/api/v1/customers/me/addresses"];
  const item = paths["/api/v1/customers/me/addresses/{addressId}"];
  for (const operation of [collection.post, collection.get, item.get, item.patch, item.delete]) {
    assert.deepEqual(operation.security, [{ BearerAccessToken: [] }]);
    assert.deepEqual(operation["x-required-roles"], ["CUSTOMER"]);
    assert.ok(operation.responses["400"] || operation.responses["401"]);
    assert.ok(operation.responses["500"]);
  }
  assert.equal(
    collection.post.responses["201"].$ref,
    "#/components/responses/CustomerAddressCreated",
  );
  assert.equal(collection.post.responses["409"].$ref, "#/components/responses/Conflict");
  assert.equal(
    item.get.parameters[0].$ref,
    "#/components/parameters/CustomerAddressIdPathParameter",
  );
  assert.equal(item.patch.responses["409"].$ref, "#/components/responses/Conflict");
});

test("security requirements and role metadata match route middleware", () => {
  const operations = getOperations();
  const byId = Object.fromEntries(
    operations.map(({ operation }) => [operation.operationId, operation]),
  );
  const publicIds = [
    "registerCustomer",
    "login",
    "googleLogin",
    "discoverServiceCategories",
    "discoverServices",
    "discoverService",
  ];
  for (const id of publicIds) assert.deepEqual(byId[id].security, [], `${id} should be public`);

  assert.deepEqual(byId.linkGoogleAccount.security, [{ BearerAccessToken: [] }]);
  assert.deepEqual(byId.linkGoogleAccount["x-required-roles"], ["CUSTOMER", "TECHNICIAN", "ADMIN"]);
  assert.deepEqual(byId.refreshSession.security, [{ RefreshCookie: [] }]);
  assert.deepEqual(byId.logout.security, [{ RefreshCookie: [] }, {}]);
  for (const id of ["createMyWorkOrderReview", "listMyReviews", "getMyReview"]) {
    assert.deepEqual(byId[id].security, [{ BearerAccessToken: [] }]);
    assert.deepEqual(byId[id]["x-required-roles"], ["CUSTOMER"]);
  }
  for (const id of ["adminListReviews", "adminGetReview", "adminSetReviewPublication"]) {
    assert.deepEqual(byId[id].security, [{ BearerAccessToken: [] }]);
    assert.deepEqual(byId[id]["x-required-roles"], ["ADMIN"]);
  }

  const allRoles = ["CUSTOMER", "TECHNICIAN", "ADMIN"];
  for (const id of ["getCurrentUser", "updateCurrentUser", "changePassword"]) {
    assert.deepEqual(byId[id].security, [{ BearerAccessToken: [] }]);
    assert.deepEqual(byId[id]["x-required-roles"], allRoles);
  }
  for (const id of ["getCurrentCustomerProfile", "updateCurrentCustomerProfile"]) {
    assert.deepEqual(byId[id]["x-required-roles"], ["CUSTOMER"]);
  }
  for (const id of ["getCurrentTechnicianProfile", "updateCurrentTechnicianProfile"]) {
    assert.deepEqual(byId[id]["x-required-roles"], ["TECHNICIAN"]);
  }
  for (const { operation } of operations.filter(({ path }) => path.startsWith("/api/v1/admin/"))) {
    assert.deepEqual(operation.security, [{ BearerAccessToken: [] }]);
    assert.deepEqual(operation["x-required-roles"], ["ADMIN"]);
  }

  for (const { operation, path } of operations.filter(({ path }) =>
    path.startsWith("/api/v1/service-requests"),
  )) {
    const expectedRoles = path.startsWith("/api/v1/admin/") ? ["ADMIN"] : ["CUSTOMER"];
    assert.deepEqual(operation.security, [{ BearerAccessToken: [] }]);
    assert.deepEqual(operation["x-required-roles"], expectedRoles);
  }
  for (const { operation } of operations.filter(({ path }) =>
    path.startsWith("/api/v1/technicians/me/"),
  )) {
    assert.deepEqual(operation.security, [{ BearerAccessToken: [] }]);
    assert.deepEqual(operation["x-required-roles"], ["TECHNICIAN"]);
  }
  for (const id of [
    "adminDiscoverTechnicians",
    "adminGetTechnician",
    "adminGetTechnicianAvailability",
    "adminScheduleAppointment",
    "adminRescheduleAppointment",
    "adminAssignTechnician",
    "adminReassignTechnician",
    "adminCancelWorkOrder",
    "adminListWorkOrderAssignments",
    "adminListWorkOrderAppointments",
  ]) {
    assert.deepEqual(byId[id].security, [{ BearerAccessToken: [] }]);
    assert.deepEqual(byId[id]["x-required-roles"], ["ADMIN"]);
  }
  assert.deepEqual(byId.listCustomerWorkOrderAttachments.security, [{ BearerAccessToken: [] }]);
  assert.deepEqual(byId.listCustomerWorkOrderAttachments["x-required-roles"], ["CUSTOMER"]);
  for (const { operation } of operations.filter(
    ({ path }) =>
      path.startsWith("/api/v1/customers/me/invoices") ||
      path.startsWith("/api/v1/customers/me/payments"),
  )) {
    assert.deepEqual(operation.security, [{ BearerAccessToken: [] }]);
    assert.deepEqual(operation["x-required-roles"], ["CUSTOMER"]);
  }
  assert.deepEqual(byId.receiveStripeWebhook.security, [{ StripeSignatureHeader: [] }]);
  assert.equal(byId.receiveStripeWebhook["x-required-roles"], undefined);
  assert.equal(byId.receiveStripeWebhook.security[0].BearerAccessToken, undefined);
});

test("request bodies, parameters, and operation responses reference registered components", () => {
  for (const { operation, path } of getOperations()) {
    if (operation.requestBody) {
      const mediaType = operation.requestBody.content["application/json"]
        ? "application/json"
        : "multipart/form-data";
      assert.match(
        operation.requestBody.content[mediaType].schema.$ref,
        /^#\/components\/schemas\//,
      );
    }
    for (const parameter of operation.parameters ?? []) {
      assert.match(parameter.$ref, /^#\/components\/parameters\//);
    }
    const pathParameterNames = [...path.matchAll(/\{([^}]+)\}/g)].map((match) => match[1]);
    const documentedPathParameterNames = (operation.parameters ?? [])
      .map((parameter) => openApiDocument.components.parameters[parameter.$ref.split("/").at(-1)])
      .filter((parameter) => parameter.in === "path")
      .map((parameter) => parameter.name);
    for (const name of pathParameterNames) {
      assert.ok(documentedPathParameterNames.includes(name), `Missing path parameter ${name}`);
    }
    for (const [status, response] of Object.entries(operation.responses)) {
      assert.match(
        response.$ref,
        /^#\/components\/responses\//,
        `${status} should use a response component`,
      );
    }
  }
});

test("work execution and attachment contracts reflect the registered API and storage privacy", () => {
  const schemas = openApiDocument.components.schemas;
  const paths = openApiDocument.paths;
  const upload = paths["/api/v1/technicians/me/work-orders/{workOrderId}/attachments"].post;
  assert.deepEqual(Object.keys(upload.requestBody.content), ["multipart/form-data"]);
  assert.equal(
    upload.requestBody.content["multipart/form-data"].schema.$ref,
    "#/components/schemas/WorkOrderAttachmentUploadRequest",
  );
  assert.deepEqual(schemas.WorkOrderAttachmentUploadRequest.required, ["file"]);
  assert.equal(schemas.WorkOrderAttachmentUploadRequest.properties.file.type, "string");
  assert.equal(schemas.WorkOrderAttachmentUploadRequest.properties.file.format, "binary");
  assert.match(upload.description, /JPEG, PNG, or WEBP/);
  assert.match(upload.description, /5 MiB/);
  assert.match(upload.description, /five minutes/);

  const privateAttachment = schemas.PrivateWorkOrderAttachment.properties;
  assert.match(privateAttachment.deliveryUrl.description, /five-minute expiry/);
  assert.equal(privateAttachment.storageKey, undefined);
  const customerAttachments =
    paths["/api/v1/customers/me/work-orders/{workOrderId}/attachments"].get;
  assert.equal(
    customerAttachments.responses[200].$ref,
    "#/components/responses/WorkOrderAttachmentMetadataListSuccess",
  );
  assert.match(customerAttachments.description, /authenticated database user/);
  assert.equal(schemas.WorkOrderAttachmentMetadata.properties.deliveryUrl, undefined);
  assert.equal(schemas.WorkOrderAttachmentMetadata.properties.storageKey, undefined);
  assert.equal(schemas.WorkExecutionAttachmentMetadata.properties.storageKey, undefined);
  assert.equal(
    schemas.AdminExecutionWorkOrder.properties.attachments.items.properties.storageKey,
    undefined,
  );

  assert.deepEqual(Object.keys(schemas.WorkProgressRequest.properties).sort(), [
    "note",
    "progress",
  ]);
  assert.equal(schemas.WorkProgressRequest.properties.progress.minimum, 0);
  assert.equal(schemas.WorkProgressRequest.properties.progress.maximum, 99);
  assert.deepEqual(Object.keys(schemas.ServiceReportRequest.properties).sort(), [
    "findings",
    "materialsUsed",
    "recommendations",
    "summary",
  ]);
  assert.equal(schemas.TechnicianExecutionWorkOrder.properties.customerId, undefined);
  assert.equal(schemas.AdminExecutionWorkOrder.properties.customerId.format, "uuid");
});

test("invoice and payment schemas match serialized money and checkout responses", () => {
  const schemas = openApiDocument.components.schemas;
  for (const name of ["subtotal", "tax", "discountAmount", "total", "paidAmount"]) {
    assert.equal(schemas.Invoice.properties[name].type, "string", `${name} is a money string`);
  }
  assert.equal(schemas.Invoice.properties.currency.pattern, "^[A-Z]{3}$");
  assert.equal(schemas.InvoiceLine.properties.quantity.type, "string");
  assert.equal(schemas.InvoiceLine.properties.unitPrice.type, "string");
  assert.equal(schemas.InvoiceLine.properties.lineTotal.type, "string");
  assert.equal(schemas.Payment.properties.amount.type, "string");
  assert.deepEqual(schemas.Payment.properties.provider.enum, ["STRIPE"]);
  assert.equal(schemas.Payment.properties.providerSessionId, undefined);
  assert.equal(schemas.Payment.properties.providerPaymentId, undefined);
  assert.deepEqual(Object.keys(schemas.CheckoutSessionResult.properties).sort(), [
    "amount",
    "checkoutUrl",
    "currency",
    "paymentId",
    "status",
  ]);
  assert.deepEqual(schemas.CheckoutSessionResult.properties.checkoutUrl.type, ["string", "null"]);
  assert.equal(schemas.GenerateInvoiceRequest.properties.tax.default, "0.00");
  assert.deepEqual(schemas.GenerateInvoiceRequest.properties.additionalLines.default, []);
  assert.equal(schemas.GenerateInvoiceRequest.properties.dueAt.format, "date-time");
  assert.deepEqual(schemas.UpdateDraftInvoiceRequest.properties.dueAt.type, ["string", "null"]);
});

test("Stripe webhook documents raw-body verification without Bearer authentication", () => {
  const operation = openApiDocument.paths["/api/v1/payments/stripe/webhook"].post;
  assert.deepEqual(operation.security, [{ StripeSignatureHeader: [] }]);
  assert.equal(openApiDocument.components.securitySchemes.StripeSignatureHeader.in, "header");
  assert.equal(
    openApiDocument.components.securitySchemes.StripeSignatureHeader.name,
    "stripe-signature",
  );
  assert.deepEqual(Object.keys(operation.requestBody.content), ["application/json"]);
  assert.match(operation.description, /exact raw request bytes/);
  assert.match(operation.description, /before ordinary JSON parsing/);
  assert.match(operation.requestBody.description, /unparsed raw body bytes/);
  assert.equal(operation.responses[200].$ref, "#/components/responses/StripeWebhookSuccess");
  assert.equal(openApiDocument.components.schemas.StripeWebhookResult.anyOf.length, 2);
});

test("all operation IDs are unique and authentication request contracts are explicit", () => {
  const operations = getOperations();
  const operationIds = operations.map(({ operation }) => operation.operationId);
  assert.equal(new Set(operationIds).size, operationIds.length);

  const schemas = openApiDocument.components.schemas;
  assert.deepEqual(Object.keys(schemas.GoogleLoginRequest.properties), ["idToken"]);
  assert.deepEqual(Object.keys(schemas.GoogleLinkRequest.properties).sort(), [
    "currentPassword",
    "idToken",
  ]);
  assert.deepEqual(Object.keys(schemas.AuthSessionSuccessBody.properties.data.properties).sort(), [
    "accessToken",
    "user",
  ]);
  assert.equal(schemas.SafeUser.properties.passwordHash, undefined);
  assert.equal(schemas.SafeUser.properties.refreshToken, undefined);
  assert.equal(schemas.SafeUser.properties.refreshTokenHash, undefined);
});

test("catalog parameters and public Decimal fields match the wire contract", () => {
  const paths = openApiDocument.paths;
  const publicCategoryQuery = paths["/api/v1/service-categories"].get.parameters.map(
    (parameter) => parameter.$ref,
  );
  assert.ok(publicCategoryQuery.includes("#/components/parameters/PageQueryParameter"));
  assert.ok(publicCategoryQuery.includes("#/components/parameters/CategorySearchQueryParameter"));
  const publicServiceQuery = paths["/api/v1/services"].get.parameters.map(
    (parameter) => parameter.$ref,
  );
  assert.ok(publicServiceQuery.includes("#/components/parameters/CategoryIdQueryParameter"));
  assert.ok(publicServiceQuery.includes("#/components/parameters/ServiceSearchQueryParameter"));
  const adminCategoryQuery = paths["/api/v1/admin/service-categories"].get.parameters.map(
    (parameter) => parameter.$ref,
  );
  assert.ok(adminCategoryQuery.includes("#/components/parameters/ActiveStateQueryParameter"));
  const adminServiceQuery = paths["/api/v1/admin/services"].get.parameters.map(
    (parameter) => parameter.$ref,
  );
  assert.ok(adminServiceQuery.includes("#/components/parameters/CategoryIdQueryParameter"));
  assert.ok(adminServiceQuery.includes("#/components/parameters/ActiveStateQueryParameter"));
  const serviceDetail = paths["/api/v1/services/{serviceId}"].get;
  assert.ok(
    serviceDetail.parameters.some(
      (parameter) => parameter.$ref === "#/components/parameters/ServiceIdPathParameter",
    ),
  );

  const schemas = openApiDocument.components.schemas;
  assert.equal(schemas.CreateServiceRequest.properties.basePrice.type, "string");
  assert.equal(schemas.CreateServiceRequest.properties.currency.default, "USD");
  assert.equal(schemas.CreateServiceRequest.properties.estimatedDurationMinutes.minimum, 1);
  assert.equal(schemas.AdminService.properties.basePrice.type, "string");
  assert.equal(schemas.PublicService.properties.basePrice.type, "string");
  assert.equal(schemas.AdminService.properties.category.type, "object");
  assert.equal(schemas.AdminService.properties.category.properties.id.format, "uuid");
});

test("initial OpenAPI document has no unresolved component references", () => {
  assert.deepEqual(findUnresolvedReferences(openApiDocument, openApiDocument), []);
});

test("Step 17.4 request contracts, response data, and route parameter names are accurate", () => {
  const schemas = openApiDocument.components.schemas;
  assert.deepEqual(Object.keys(schemas.CreateServiceRequestBody.properties).sort(), [
    "addressId",
    "description",
    "priority",
    "requestedFor",
    "serviceId",
  ]);
  assert.deepEqual(schemas.CreateServiceRequestBody.properties.priority.default, "NORMAL");
  assert.equal(schemas.RejectServiceRequestBody.properties.reason.maxLength, 2000);
  assert.equal(schemas.CreateAppointmentBody.properties.startsAt.format, "date-time");
  assert.match(schemas.CreateAppointmentBody.properties.startsAt.pattern, /Z/);
  assert.equal(schemas.CreateAppointmentBody.properties.startsAt.type, "string");
  assert.equal(schemas.AdminServiceRequest.properties.servicePriceSnapshot.type, "string");
  assert.equal(
    schemas.AdminServiceRequest.properties.customer.properties.user.properties.email.format,
    "email",
  );
  assert.deepEqual(schemas.AdminAssignment.properties.status.enum, [
    "PENDING",
    "ACCEPTED",
    "DECLINED",
    "COMPLETED",
    "CANCELLED",
  ]);
  assert.deepEqual(schemas.Appointment.properties.status.enum, [
    "SCHEDULED",
    "CONFIRMED",
    "IN_PROGRESS",
    "COMPLETED",
    "CANCELLED",
  ]);
  assert.equal(schemas.AdminTechnician.properties.hourlyRate.type, "string");

  const paths = openApiDocument.paths;
  assert.equal(
    paths["/api/v1/service-requests/{requestId}"].get.parameters[0].$ref,
    "#/components/parameters/ServiceRequestIdPathParameter",
  );
  assert.equal(
    paths["/api/v1/admin/technicians/{technicianProfileId}"].get.parameters[0].$ref,
    "#/components/parameters/TechnicianProfileIdPathParameter",
  );
  assert.equal(
    paths["/api/v1/admin/work-orders/{workOrderId}/appointments"].get.parameters[0].$ref,
    "#/components/parameters/WorkOrderIdPathParameter",
  );
  assert.equal(
    paths["/api/v1/admin/assignments/{assignmentId}/reassign"].patch.parameters[0].$ref,
    "#/components/parameters/AssignmentIdPathParameter",
  );
  assert.equal(
    paths["/api/v1/admin/appointments/{appointmentId}/reschedule"].patch.parameters[0].$ref,
    "#/components/parameters/AppointmentIdPathParameter",
  );
  assert.equal(
    paths["/api/v1/admin/service-requests/{requestId}/approve"].patch.responses[200].$ref,
    "#/components/responses/ApprovedServiceRequestSuccess",
  );
  assert.equal(
    paths["/api/v1/admin/work-orders/{workOrderId}/assignments"].post.responses[201].$ref,
    "#/components/responses/AdminAssignmentCreated",
  );
});
