import { type RequestHandler, Router } from "express";
import { authenticate } from "../../middleware/authenticate.js";
import { authorizeRoles } from "../../middleware/authorize.js";
import { validate } from "../../middleware/validate.js";
import { createCustomerSummaryReportController } from "./report.controller.js";
import { dateRangeQuerySchema } from "./report.schemas.js";
import { reportService } from "./report.service.js";

type ReportRoutesService = typeof reportService;

export function createCustomerReportRoutes(
  dependencies: { authenticateMiddleware?: RequestHandler; service?: ReportRoutesService } = {},
): ReturnType<typeof Router> {
  const routes: ReturnType<typeof Router> = Router();
  const authenticated = dependencies.authenticateMiddleware ?? authenticate;
  const service = dependencies.service ?? reportService;
  const dateRangeValidation = validate({ query: dateRangeQuerySchema });

  routes.use("/me/reports", authenticated, authorizeRoles("CUSTOMER"));
  routes.get(
    "/me/reports/summary",
    dateRangeValidation,
    createCustomerSummaryReportController(dateRangeValidation, service),
  );
  return routes;
}

export const customerReportRoutes: ReturnType<typeof Router> = createCustomerReportRoutes();
