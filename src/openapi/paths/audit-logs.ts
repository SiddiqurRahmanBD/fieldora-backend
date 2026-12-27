import { openApiRegistry } from "../registry.js";
import { bearerRoles, operationResponses, parameterRef } from "./helpers.js";

const adminOnly = bearerRoles(["ADMIN"]);

openApiRegistry.registerPath({
  method: "get",
  path: "/api/v1/admin/audit-logs",
  operationId: "listAuditLogs",
  tags: ["Audit Logs"],
  summary: "List audit logs with filtering and pagination",
  description:
    "Returns paginated audit log records accessible only to ADMIN users. Sensitive metadata fields are redacted. When both startDate and endDate are provided, endDate must be on or after startDate.",
  ...adminOnly,
  parameters: [
    parameterRef("PageQueryParameter"),
    parameterRef("PageSizeQueryParameter"),
    parameterRef("AuditLogActorIdQueryParameter"),
    parameterRef("AuditLogActionQueryParameter"),
    parameterRef("AuditLogEntityTypeQueryParameter"),
    parameterRef("AuditLogEntityIdQueryParameter"),
    parameterRef("AuditLogStartDateQueryParameter"),
    parameterRef("AuditLogEndDateQueryParameter"),
    parameterRef("AuditLogSortByQueryParameter"),
    parameterRef("DescendingSortOrderQueryParameter"),
  ],
  responses: operationResponses("AuditLogListSuccess", 200, [400, 401, 403, 500]),
});

openApiRegistry.registerPath({
  method: "get",
  path: "/api/v1/admin/audit-logs/{auditLogId}",
  operationId: "getAuditLog",
  tags: ["Audit Logs"],
  summary: "Get an audit log by ID",
  description: "Returns a single audit log record with sensitive metadata fields redacted.",
  ...adminOnly,
  parameters: [parameterRef("AuditLogIdPathParameter")],
  responses: operationResponses("AuditLogSuccess", 200, [400, 401, 403, 404, 500]),
});
