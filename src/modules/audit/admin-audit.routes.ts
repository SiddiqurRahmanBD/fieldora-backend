import { type RequestHandler, Router } from "express";
import { authenticate } from "../../middleware/authenticate.js";
import { authorizeRoles } from "../../middleware/authorize.js";
import { validate } from "../../middleware/validate.js";
import {
  createAdminAuditLogGetController,
  createAdminAuditLogListController,
} from "./audit.controller.js";
import { adminAuditLogListQuerySchema, auditLogIdParamsSchema } from "./audit.schemas.js";
import { auditService } from "./audit.service.js";

type AuditRoutesService = typeof auditService;

export function createAdminAuditRoutes(
  dependencies: { authenticateMiddleware?: RequestHandler; service?: AuditRoutesService } = {},
): ReturnType<typeof Router> {
  const routes: ReturnType<typeof Router> = Router();
  const authenticated = dependencies.authenticateMiddleware ?? authenticate;
  const service = dependencies.service ?? auditService;
  const listValidation = validate({ query: adminAuditLogListQuerySchema });
  const idValidation = validate({ params: auditLogIdParamsSchema });

  routes.use("/audit-logs", authenticated, authorizeRoles("ADMIN"));
  routes.get(
    "/audit-logs",
    listValidation,
    createAdminAuditLogListController(listValidation, service),
  );
  routes.get(
    "/audit-logs/:auditLogId",
    idValidation,
    createAdminAuditLogGetController(idValidation, service),
  );
  return routes;
}

export const adminAuditRoutes: ReturnType<typeof Router> = createAdminAuditRoutes();
