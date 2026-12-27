import type { Request, RequestHandler } from "express";
import type { ValidationMiddleware } from "../../middleware/validate.js";
import { AppError } from "../../shared/errors/app-error.js";
import { sendSuccess } from "../../shared/utils/api-response.js";
import type {
  customerAnalyticsQuerySchema,
  dateRangeQuerySchema,
  operationalReportQuerySchema,
  paginatedDateRangeQuerySchema,
  revenueReportQuerySchema,
} from "./report.schemas.js";
import { reportService } from "./report.service.js";

type ReportControllerService = typeof reportService;

type DateRangeValidation = ValidationMiddleware<{ query: typeof dateRangeQuerySchema }>;
type RevenueValidation = ValidationMiddleware<{ query: typeof revenueReportQuerySchema }>;
type PaginatedDateRangeValidation = ValidationMiddleware<{
  query: typeof paginatedDateRangeQuerySchema;
}>;
type CustomerAnalyticsValidation = ValidationMiddleware<{
  query: typeof customerAnalyticsQuerySchema;
}>;
type OperationalValidation = ValidationMiddleware<{ query: typeof operationalReportQuerySchema }>;

function authenticatedUserId(request: Request): string {
  const userId = request.authenticatedUser?.id;
  if (!userId) throw new AppError("Authentication is required.", 401, "AUTHENTICATION_REQUIRED");
  return userId;
}

export function createAdminOverviewReportController(
  validation: DateRangeValidation,
  service: ReportControllerService = reportService,
): RequestHandler {
  return async (request, response) => {
    sendSuccess(
      response,
      "Dashboard overview retrieved.",
      await service.getAdminOverview(validation.getData(request).query),
    );
  };
}

export function createAdminRevenueReportController(
  validation: RevenueValidation,
  service: ReportControllerService = reportService,
): RequestHandler {
  return async (request, response) => {
    sendSuccess(
      response,
      "Revenue analytics retrieved.",
      await service.getRevenueAnalytics(validation.getData(request).query),
    );
  };
}

export function createAdminServiceReportController(
  validation: PaginatedDateRangeValidation,
  service: ReportControllerService = reportService,
): RequestHandler {
  return async (request, response) => {
    sendSuccess(
      response,
      "Service analytics retrieved.",
      await service.getServiceAnalytics(validation.getData(request).query),
    );
  };
}

export function createAdminTechnicianReportController(
  validation: PaginatedDateRangeValidation,
  service: ReportControllerService = reportService,
): RequestHandler {
  return async (request, response) => {
    sendSuccess(
      response,
      "Technician analytics retrieved.",
      await service.getTechnicianAnalytics(validation.getData(request).query),
    );
  };
}

export function createAdminCustomerReportController(
  validation: CustomerAnalyticsValidation,
  service: ReportControllerService = reportService,
): RequestHandler {
  return async (request, response) => {
    sendSuccess(
      response,
      "Customer analytics retrieved.",
      await service.getCustomerAnalytics(validation.getData(request).query),
    );
  };
}

export function createAdminReviewReportController(
  validation: DateRangeValidation,
  service: ReportControllerService = reportService,
): RequestHandler {
  return async (request, response) => {
    sendSuccess(
      response,
      "Review analytics retrieved.",
      await service.getReviewAnalytics(validation.getData(request).query),
    );
  };
}

export function createAdminOperationalReportController(
  validation: OperationalValidation,
  service: ReportControllerService = reportService,
): RequestHandler {
  return async (request, response) => {
    sendSuccess(
      response,
      "Operational analytics retrieved.",
      await service.getOperationalAnalytics(validation.getData(request).query),
    );
  };
}

export function createCustomerSummaryReportController(
  validation: DateRangeValidation,
  service: ReportControllerService = reportService,
): RequestHandler {
  return async (request, response) => {
    sendSuccess(
      response,
      "Customer report summary retrieved.",
      await service.getCustomerSummary(
        authenticatedUserId(request),
        validation.getData(request).query,
      ),
    );
  };
}

export function createTechnicianSummaryReportController(
  validation: DateRangeValidation,
  service: ReportControllerService = reportService,
): RequestHandler {
  return async (request, response) => {
    sendSuccess(
      response,
      "Technician report summary retrieved.",
      await service.getTechnicianSummary(
        authenticatedUserId(request),
        validation.getData(request).query,
      ),
    );
  };
}
