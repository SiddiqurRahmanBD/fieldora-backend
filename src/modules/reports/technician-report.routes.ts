import { type RequestHandler, Router } from "express";
import { authenticate } from "../../middleware/authenticate.js";
import { authorizeRoles } from "../../middleware/authorize.js";
import { validate } from "../../middleware/validate.js";
import { createTechnicianSummaryReportController } from "./report.controller.js";
import { dateRangeQuerySchema } from "./report.schemas.js";
import { reportService } from "./report.service.js";

type ReportRoutesService = typeof reportService;

export function createTechnicianReportRoutes(
  dependencies: { authenticateMiddleware?: RequestHandler; service?: ReportRoutesService } = {},
): ReturnType<typeof Router> {
  const routes: ReturnType<typeof Router> = Router();
  const authenticated = dependencies.authenticateMiddleware ?? authenticate;
  const service = dependencies.service ?? reportService;
  const dateRangeValidation = validate({ query: dateRangeQuerySchema });

  routes.use("/me/reports", authenticated, authorizeRoles("TECHNICIAN"));
  routes.get(
    "/me/reports/summary",
    dateRangeValidation,
    createTechnicianSummaryReportController(dateRangeValidation, service),
  );
  return routes;
}

export const technicianReportRoutes: ReturnType<typeof Router> = createTechnicianReportRoutes();
