import type { Request, RequestHandler } from "express";
import type { ValidationMiddleware } from "../../middleware/validate.js";
import { AppError } from "../../shared/errors/app-error.js";
import { sendCreated, sendSuccess } from "../../shared/utils/api-response.js";
import { attachmentService } from "./attachment.service.js";
import type {
  workOrderAttachmentParamsSchema,
  workOrderIdParamsSchema,
} from "./work-execution.schemas.js";

type WorkOrderValidation = ValidationMiddleware<{ params: typeof workOrderIdParamsSchema }>;
type AttachmentValidation = ValidationMiddleware<{
  params: typeof workOrderAttachmentParamsSchema;
}>;

function userId(request: Request): string {
  const id = request.authenticatedUser?.id;
  if (!id) throw new AppError("Authentication is required.", 401, "AUTHENTICATION_REQUIRED");
  return id;
}

export function createTechnicianAttachmentUploadController(
  validation: WorkOrderValidation,
): RequestHandler {
  return async (request, response) => {
    const file = request.file;
    if (!file) throw new AppError("An image file is required.", 400, "FILE_REQUIRED");
    const { workOrderId } = validation.getData(request).params;
    sendCreated(
      response,
      "Work order attachment uploaded.",
      await attachmentService.upload(userId(request), workOrderId, file),
    );
  };
}

export function createTechnicianAttachmentListController(
  validation: WorkOrderValidation,
): RequestHandler {
  return async (request, response) => {
    const { workOrderId } = validation.getData(request).params;
    sendSuccess(
      response,
      "Work order attachments were retrieved.",
      await attachmentService.listTechnician(userId(request), workOrderId),
    );
  };
}

export function createTechnicianAttachmentDeleteController(
  validation: AttachmentValidation,
): RequestHandler {
  return async (request, response) => {
    const { workOrderId, attachmentId } = validation.getData(request).params;
    sendSuccess(
      response,
      "Work order attachment deleted.",
      await attachmentService.deleteTechnician(userId(request), workOrderId, attachmentId),
    );
  };
}

export function createAdminAttachmentListController(
  validation: WorkOrderValidation,
): RequestHandler {
  return async (request, response) => {
    const { workOrderId } = validation.getData(request).params;
    sendSuccess(
      response,
      "Work order attachments were retrieved.",
      await attachmentService.listAdmin(workOrderId),
    );
  };
}

export function createAdminAttachmentDeleteController(
  validation: AttachmentValidation,
): RequestHandler {
  return async (request, response) => {
    const { workOrderId, attachmentId } = validation.getData(request).params;
    sendSuccess(
      response,
      "Work order attachment deleted.",
      await attachmentService.deleteAdmin(workOrderId, attachmentId),
    );
  };
}

export function createCustomerAttachmentListController(
  validation: WorkOrderValidation,
): RequestHandler {
  return async (request, response) => {
    const { workOrderId } = validation.getData(request).params;
    sendSuccess(
      response,
      "Work order attachment metadata was retrieved.",
      await attachmentService.listCustomer(userId(request), workOrderId),
    );
  };
}
