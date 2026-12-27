import type { RequestHandler } from "express";
import type { ValidationMiddleware } from "../../middleware/validate.js";
import { AppError } from "../../shared/errors/app-error.js";
import { sendCreated, sendPaginated, sendSuccess } from "../../shared/utils/api-response.js";
import { extractAuditContext } from "../audit/audit.service.js";
import type {
  adminServiceRequestListQuerySchema,
  createServiceRequestSchema,
  customerServiceRequestListQuerySchema,
  rejectServiceRequestSchema,
  serviceRequestIdParamsSchema,
} from "./service-request.schemas.js";
import { serviceRequestService } from "./service-request.service.js";

type CreateValidation = ValidationMiddleware<{ body: typeof createServiceRequestSchema }>;
type CustomerListValidation = ValidationMiddleware<{
  query: typeof customerServiceRequestListQuerySchema;
}>;
type AdminListValidation = ValidationMiddleware<{
  query: typeof adminServiceRequestListQuerySchema;
}>;
type ParamsValidation = ValidationMiddleware<{ params: typeof serviceRequestIdParamsSchema }>;
type RejectValidation = ValidationMiddleware<{
  params: typeof serviceRequestIdParamsSchema;
  body: typeof rejectServiceRequestSchema;
}>;

function authenticatedUserId(request: Parameters<RequestHandler>[0]): string {
  const userId = request.authenticatedUser?.id;
  if (!userId) throw new AppError("Authentication is required.", 401, "AUTHENTICATION_REQUIRED");
  return userId;
}

export function createServiceRequestController(
  validation: CreateValidation,
  service = serviceRequestService,
): RequestHandler {
  return async (request, response) => {
    const { body } = validation.getData(request);
    const result = await service.create(authenticatedUserId(request), body);
    sendCreated(response, "Service request created successfully.", result);
  };
}

export function createMyServiceRequestListController(
  validation: CustomerListValidation,
  service = serviceRequestService,
): RequestHandler {
  return async (request, response) => {
    const result = await service.listMine(
      authenticatedUserId(request),
      validation.getData(request).query,
    );
    sendPaginated(response, "Service requests retrieved successfully.", result.items, result);
  };
}

export function createMyServiceRequestGetController(
  validation: ParamsValidation,
  service = serviceRequestService,
): RequestHandler {
  return async (request, response) => {
    const { requestId } = validation.getData(request).params;
    sendSuccess(
      response,
      "Service request retrieved successfully.",
      await service.getMine(authenticatedUserId(request), requestId),
    );
  };
}

export function createCancelServiceRequestController(
  validation: ParamsValidation,
  service = serviceRequestService,
): RequestHandler {
  return async (request, response) => {
    const { requestId } = validation.getData(request).params;
    sendSuccess(
      response,
      "Service request cancelled successfully.",
      await service.cancel(authenticatedUserId(request), requestId),
    );
  };
}

export function createAdminServiceRequestListController(
  validation: AdminListValidation,
  service = serviceRequestService,
): RequestHandler {
  return async (request, response) => {
    const result = await service.listAdmin(validation.getData(request).query);
    sendPaginated(response, "Service requests retrieved successfully.", result.items, result);
  };
}

export function createAdminServiceRequestGetController(
  validation: ParamsValidation,
  service = serviceRequestService,
): RequestHandler {
  return async (request, response) => {
    const { requestId } = validation.getData(request).params;
    sendSuccess(
      response,
      "Service request retrieved successfully.",
      await service.getAdmin(requestId),
    );
  };
}

export function createApproveServiceRequestController(
  validation: ParamsValidation,
  service = serviceRequestService,
): RequestHandler {
  return async (request, response) => {
    const { requestId } = validation.getData(request).params;
    const workOrder = await service.approve(
      requestId,
      authenticatedUserId(request),
      extractAuditContext(request),
    );
    sendSuccess(response, "Service request approved and work order created.", { workOrder });
  };
}

export function createRejectServiceRequestController(
  validation: RejectValidation,
  service = serviceRequestService,
): RequestHandler {
  return async (request, response) => {
    const { requestId } = validation.getData(request).params;
    const { body } = validation.getData(request);
    sendSuccess(
      response,
      "Service request rejected successfully.",
      await service.reject(
        requestId,
        authenticatedUserId(request),
        body,
        extractAuditContext(request),
      ),
    );
  };
}
