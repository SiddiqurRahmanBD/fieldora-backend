import type { RequestHandler } from "express";
import type { ValidationMiddleware } from "../../middleware/validate.js";
import { sendPaginated, sendSuccess } from "../../shared/utils/api-response.js";
import type { adminAuditLogListQuerySchema, auditLogIdParamsSchema } from "./audit.schemas.js";
import { auditService } from "./audit.service.js";

type AuditControllerService = typeof auditService;

type ListValidation = ValidationMiddleware<{ query: typeof adminAuditLogListQuerySchema }>;
type IdValidation = ValidationMiddleware<{ params: typeof auditLogIdParamsSchema }>;

export function createAdminAuditLogListController(
  validation: ListValidation,
  service: AuditControllerService = auditService,
): RequestHandler {
  return async (request, response) => {
    const result = await service.list(validation.getData(request).query);
    sendPaginated(response, "Audit logs retrieved.", result.items, result);
  };
}

export function createAdminAuditLogGetController(
  validation: IdValidation,
  service: AuditControllerService = auditService,
): RequestHandler {
  return async (request, response) => {
    const { auditLogId } = validation.getData(request).params;
    sendSuccess(response, "Audit log retrieved.", await service.getById(auditLogId));
  };
}
