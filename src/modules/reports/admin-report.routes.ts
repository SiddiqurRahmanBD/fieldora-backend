import { type RequestHandler, Router } from "express";
import { authenticate } from "../../middleware/authenticate.js";
import { authorizeRoles } from "../../middleware/authorize.js";
import { validate } from "../../middleware/validate.js";
import {
  createAdminCustomerReportController,
  createAdminOperationalReportController,
  createAdminOverviewReportController,
  createAdminRevenueReportController,
  createAdminReviewReportController,
  createAdminServiceReportController,
  createAdminTechnicianReportController,
} from "./report.controller.js";
import {
  customerAnalyticsQuerySchema,
  dateRangeQuerySchema,
  operationalReportQuerySchema,
  paginatedDateRangeQuerySchema,
  revenueReportQuerySchema,
} from "./report.schemas.js";
import { reportService } from "./report.service.js";

type ReportRoutesService = typeof reportService;

export function createAdminReportRoutes(
  dependencies: { authenticateMiddleware?: RequestHandler; service?: ReportRoutesService } = {},
): ReturnType<typeof Router> {
  const routes: ReturnType<typeof Router> = Router();
  const authenticated = dependencies.authenticateMiddleware ?? authenticate;
  const service = dependencies.service ?? reportService;

  const dateRangeValidation = validate({ query: dateRangeQuerySchema });
  const revenueValidation = validate({ query: revenueReportQuerySchema });
  const paginatedValidation = validate({ query: paginatedDateRangeQuerySchema });
  const customerValidation = validate({ query: customerAnalyticsQuerySchema });
  const operationalValidation = validate({ query: operationalReportQuerySchema });

  routes.use("/reports", authenticated, authorizeRoles("ADMIN"));
  routes.get(
    "/reports/overview",
    dateRangeValidation,
    createAdminOverviewReportController(dateRangeValidation, service),
  );
  routes.get(
    "/reports/revenue",
    revenueValidation,
    createAdminRevenueReportController(revenueValidation, service),
  );
  routes.get(
    "/reports/services",
    paginatedValidation,
    createAdminServiceReportController(paginatedValidation, service),
  );
  routes.get(
    "/reports/technicians",
    paginatedValidation,
    createAdminTechnicianReportController(paginatedValidation, service),
  );
  routes.get(
    "/reports/customers",
    customerValidation,
    createAdminCustomerReportController(customerValidation, service),
  );
  routes.get(
    "/reports/reviews",
    dateRangeValidation,
    createAdminReviewReportController(dateRangeValidation, service),
  );
  routes.get(
    "/reports/operations",
    operationalValidation,
    createAdminOperationalReportController(operationalValidation, service),
  );
  return routes;
}

export const adminReportRoutes: ReturnType<typeof Router> = createAdminReportRoutes();
