import type { Request, RequestHandler } from "express";
import type { ValidationMiddleware } from "../../middleware/validate.js";
import { AppError } from "../../shared/errors/app-error.js";
import { sendCreated, sendPaginated, sendSuccess } from "../../shared/utils/api-response.js";
import { extractAuditContext } from "../audit/audit.service.js";
import type {
  adminWorkOrderExecutionQuerySchema,
  serviceReportSchema,
  technicianWorkOrderQuerySchema,
  workOrderIdParamsSchema,
  workProgressSchema,
} from "./work-execution.schemas.js";
import { workExecutionService } from "./work-execution.service.js";

type WorkOrderParamsValidation = ValidationMiddleware<{ params: typeof workOrderIdParamsSchema }>;
type TechnicianListValidation = ValidationMiddleware<{
  query: typeof technicianWorkOrderQuerySchema;
}>;
type AdminListValidation = ValidationMiddleware<{
  query: typeof adminWorkOrderExecutionQuerySchema;
}>;
type ProgressValidation = ValidationMiddleware<{
  params: typeof workOrderIdParamsSchema;
  body: typeof workProgressSchema;
}>;
type ReportValidation = ValidationMiddleware<{
  params: typeof workOrderIdParamsSchema;
  body: typeof serviceReportSchema;
}>;
type EmptyBodyValidation = ValidationMiddleware<{
  params: typeof workOrderIdParamsSchema;
}>;

function authenticatedUserId(request: Request): string {
  const userId = request.authenticatedUser?.id;
  if (!userId) throw new AppError("Authentication is required.", 401, "AUTHENTICATION_REQUIRED");
  return userId;
}

export function createTechnicianWorkOrderListController(
  validation: TechnicianListValidation,
): RequestHandler {
  return async (request, response) => {
    const result = await workExecutionService.listMine(
      authenticatedUserId(request),
      validation.getData(request).query,
    );
    sendPaginated(response, "Your assigned work orders were retrieved.", result.items, result);
  };
}

export function createTechnicianWorkOrderGetController(
  validation: WorkOrderParamsValidation,
): RequestHandler {
  return async (request, response) => {
    const { workOrderId } = validation.getData(request).params;
    sendSuccess(
      response,
      "Work order execution details were retrieved.",
      await workExecutionService.getMine(authenticatedUserId(request), workOrderId),
    );
  };
}

export function createArrivalController(validation: EmptyBodyValidation): RequestHandler {
  return async (request, response) => {
    const { workOrderId } = validation.getData(request).params;
    sendSuccess(
      response,
      "Technician arrival recorded.",
      await workExecutionService.arrive(authenticatedUserId(request), workOrderId),
    );
  };
}

export function createStartWorkController(validation: EmptyBodyValidation): RequestHandler {
  return async (request, response) => {
    const { workOrderId } = validation.getData(request).params;
    sendSuccess(
      response,
      "Work started.",
      await workExecutionService.start(
        authenticatedUserId(request),
        workOrderId,
        extractAuditContext(request),
      ),
    );
  };
}

export function createProgressController(validation: ProgressValidation): RequestHandler {
  return async (request, response) => {
    const { params, body } = validation.getData(request);
    sendSuccess(
      response,
      "Work progress updated.",
      await workExecutionService.updateProgress(
        authenticatedUserId(request),
        params.workOrderId,
        body,
      ),
    );
  };
}

export function createServiceReportController(validation: ReportValidation): RequestHandler {
  return async (request, response) => {
    const { params, body } = validation.getData(request);
    sendCreated(
      response,
      "Service report submitted.",
      await workExecutionService.submitReport(
        authenticatedUserId(request),
        params.workOrderId,
        body,
      ),
    );
  };
}

export function createCompleteWorkController(validation: EmptyBodyValidation): RequestHandler {
  return async (request, response) => {
    const { workOrderId } = validation.getData(request).params;
    sendSuccess(
      response,
      "Work order completed.",
      await workExecutionService.complete(
        authenticatedUserId(request),
        workOrderId,
        extractAuditContext(request),
      ),
    );
  };
}

export function createTechnicianReportsController(
  validation: WorkOrderParamsValidation,
): RequestHandler {
  return async (request, response) => {
    const { workOrderId } = validation.getData(request).params;
    sendSuccess(
      response,
      "Service reports were retrieved.",
      await workExecutionService.listReportsMine(authenticatedUserId(request), workOrderId),
    );
  };
}

export function createAdminWorkOrderListController(
  validation: AdminListValidation,
): RequestHandler {
  return async (request, response) => {
    const result = await workExecutionService.listAdmin(validation.getData(request).query);
    sendPaginated(response, "Work order execution list retrieved.", result.items, result);
  };
}

export function createAdminWorkOrderGetController(
  validation: WorkOrderParamsValidation,
): RequestHandler {
  return async (request, response) => {
    const { workOrderId } = validation.getData(request).params;
    sendSuccess(
      response,
      "Work order execution details were retrieved.",
      await workExecutionService.getAdmin(workOrderId),
    );
  };
}

export function createAdminReportsController(
  validation: WorkOrderParamsValidation,
): RequestHandler {
  return async (request, response) => {
    const { workOrderId } = validation.getData(request).params;
    sendSuccess(
      response,
      "Service reports were retrieved.",
      await workExecutionService.listReportsAdmin(workOrderId),
    );
  };
}

export function createAdminAttachmentsController(
  validation: WorkOrderParamsValidation,
): RequestHandler {
  return async (request, response) => {
    const { workOrderId } = validation.getData(request).params;
    sendSuccess(
      response,
      "Work order attachment metadata was retrieved.",
      await workExecutionService.listAttachmentsAdmin(workOrderId),
    );
  };
}
