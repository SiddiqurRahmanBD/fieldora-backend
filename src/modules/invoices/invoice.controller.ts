import type { Request, RequestHandler } from "express";
import type { ValidationMiddleware } from "../../middleware/validate.js";
import { AppError } from "../../shared/errors/app-error.js";
import { sendCreated, sendPaginated, sendSuccess } from "../../shared/utils/api-response.js";
import { extractAuditContext } from "../audit/audit.service.js";
import type {
  adminInvoiceListQuerySchema,
  customerInvoiceListQuerySchema,
  emptyInvoiceBodySchema,
  generateInvoiceSchema,
  invoiceIdParamsSchema,
  updateDraftInvoiceSchema,
  workOrderInvoiceParamsSchema,
} from "./invoice.schemas.js";
import { invoiceService } from "./invoice.service.js";

type InvoiceValidation = ValidationMiddleware<{ params: typeof invoiceIdParamsSchema }>;
type GenerateValidation = ValidationMiddleware<{
  params: typeof workOrderInvoiceParamsSchema;
  body: typeof generateInvoiceSchema;
}>;
type UpdateValidation = ValidationMiddleware<{
  params: typeof invoiceIdParamsSchema;
  body: typeof updateDraftInvoiceSchema;
}>;
type EmptyValidation = ValidationMiddleware<{
  params: typeof invoiceIdParamsSchema;
  body: typeof emptyInvoiceBodySchema;
}>;
type AdminListValidation = ValidationMiddleware<{ query: typeof adminInvoiceListQuerySchema }>;
type CustomerListValidation = ValidationMiddleware<{
  query: typeof customerInvoiceListQuerySchema;
}>;

function authenticatedUserId(request: Request): string {
  const userId = request.authenticatedUser?.id;
  if (!userId) throw new AppError("Authentication is required.", 401, "AUTHENTICATION_REQUIRED");
  return userId;
}

export function createGenerateInvoiceController(validation: GenerateValidation): RequestHandler {
  return async (request, response) => {
    const { params, body } = validation.getData(request);
    sendCreated(
      response,
      "Draft invoice generated.",
      await invoiceService.generate(params.workOrderId, body, extractAuditContext(request)),
    );
  };
}

export function createAdminInvoiceListController(validation: AdminListValidation): RequestHandler {
  return async (request, response) => {
    const result = await invoiceService.listAdmin(validation.getData(request).query);
    sendPaginated(response, "Invoices retrieved.", result.items, result);
  };
}

export function createAdminInvoiceGetController(validation: InvoiceValidation): RequestHandler {
  return async (request, response) => {
    const { invoiceId } = validation.getData(request).params;
    sendSuccess(response, "Invoice retrieved.", await invoiceService.getAdmin(invoiceId));
  };
}

export function createUpdateDraftInvoiceController(validation: UpdateValidation): RequestHandler {
  return async (request, response) => {
    const { params, body } = validation.getData(request);
    sendSuccess(
      response,
      "Draft invoice updated.",
      await invoiceService.updateDraft(params.invoiceId, body),
    );
  };
}

export function createFinalizeInvoiceController(validation: EmptyValidation): RequestHandler {
  return async (request, response) => {
    const { invoiceId } = validation.getData(request).params;
    sendSuccess(
      response,
      "Invoice finalized.",
      await invoiceService.finalize(invoiceId, extractAuditContext(request)),
    );
  };
}

export function createCancelInvoiceController(validation: EmptyValidation): RequestHandler {
  return async (request, response) => {
    const { invoiceId } = validation.getData(request).params;
    sendSuccess(
      response,
      "Invoice cancelled.",
      await invoiceService.cancel(invoiceId, extractAuditContext(request)),
    );
  };
}

export function createCustomerInvoiceListController(
  validation: CustomerListValidation,
): RequestHandler {
  return async (request, response) => {
    const result = await invoiceService.listMine(
      authenticatedUserId(request),
      validation.getData(request).query,
    );
    sendPaginated(response, "Your invoices were retrieved.", result.items, result);
  };
}

export function createCustomerInvoiceGetController(validation: InvoiceValidation): RequestHandler {
  return async (request, response) => {
    const { invoiceId } = validation.getData(request).params;
    sendSuccess(
      response,
      "Invoice retrieved.",
      await invoiceService.getMine(authenticatedUserId(request), invoiceId),
    );
  };
}
