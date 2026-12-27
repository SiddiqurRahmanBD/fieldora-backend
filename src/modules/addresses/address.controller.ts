import type { Request, RequestHandler } from "express";
import type { ValidationMiddleware } from "../../middleware/validate.js";
import { AppError } from "../../shared/errors/app-error.js";
import { sendCreated, sendSuccess } from "../../shared/utils/api-response.js";
import { extractAuditContext } from "../audit/audit.service.js";
import type {
  createCustomerAddressSchema,
  customerAddressIdParamsSchema,
  updateCustomerAddressSchema,
} from "./address.schemas.js";
import { customerAddressService } from "./address.service.js";

type CustomerAddressControllerService = typeof customerAddressService;
type AddressIdValidation = ValidationMiddleware<{ params: typeof customerAddressIdParamsSchema }>;
type CreateValidation = ValidationMiddleware<{ body: typeof createCustomerAddressSchema }>;
type UpdateValidation = ValidationMiddleware<{
  params: typeof customerAddressIdParamsSchema;
  body: typeof updateCustomerAddressSchema;
}>;

function authenticatedUserId(request: Request): string {
  const userId = request.authenticatedUser?.id;
  if (!userId) throw new AppError("Authentication is required.", 401, "AUTHENTICATION_REQUIRED");
  return userId;
}

export function createCustomerAddressCreateController(
  validation: CreateValidation,
  service: CustomerAddressControllerService = customerAddressService,
): RequestHandler {
  return async (request, response) => {
    sendCreated(
      response,
      "Address created successfully.",
      await service.create(
        authenticatedUserId(request),
        validation.getData(request).body,
        extractAuditContext(request),
      ),
    );
  };
}

export function createCustomerAddressListController(
  service: CustomerAddressControllerService = customerAddressService,
): RequestHandler {
  return async (request, response) => {
    sendSuccess(
      response,
      "Addresses retrieved successfully.",
      await service.list(authenticatedUserId(request)),
    );
  };
}

export function createCustomerAddressGetController(
  validation: AddressIdValidation,
  service: CustomerAddressControllerService = customerAddressService,
): RequestHandler {
  return async (request, response) => {
    const { addressId } = validation.getData(request).params;
    sendSuccess(
      response,
      "Address retrieved successfully.",
      await service.get(authenticatedUserId(request), addressId),
    );
  };
}

export function createCustomerAddressUpdateController(
  validation: UpdateValidation,
  service: CustomerAddressControllerService = customerAddressService,
): RequestHandler {
  return async (request, response) => {
    const { params, body } = validation.getData(request);
    sendSuccess(
      response,
      "Address updated successfully.",
      await service.update(
        authenticatedUserId(request),
        params.addressId,
        body,
        extractAuditContext(request),
      ),
    );
  };
}

export function createCustomerAddressDeleteController(
  validation: AddressIdValidation,
  service: CustomerAddressControllerService = customerAddressService,
): RequestHandler {
  return async (request, response) => {
    const { addressId } = validation.getData(request).params;
    sendSuccess(
      response,
      "Address deleted successfully.",
      await service.delete(authenticatedUserId(request), addressId, extractAuditContext(request)),
    );
  };
}
