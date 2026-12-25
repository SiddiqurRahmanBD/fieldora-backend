import type { RequestHandler } from "express";
import type { ValidationMiddleware } from "../../middleware/validate.js";
import { sendCreated, sendPaginated, sendSuccess } from "../../shared/utils/api-response.js";
import type {
  adminCategoryListQuerySchema,
  adminServiceListQuerySchema,
  categoryIdParamsSchema,
  createCategorySchema,
  createServiceSchema,
  discoveryCategoryQuerySchema,
  discoveryServiceQuerySchema,
  serviceIdParamsSchema,
  updateCategorySchema,
  updateServiceSchema,
  updateServiceStatusSchema,
} from "./service.schemas.js";
import { serviceManagementService } from "./service.service.js";

type CreateCategoryValidation = ValidationMiddleware<{ body: typeof createCategorySchema }>;
type CategoryUpdateValidation = ValidationMiddleware<{
  params: typeof categoryIdParamsSchema;
  body: typeof updateCategorySchema;
}>;
type CategoryParamsValidation = ValidationMiddleware<{ params: typeof categoryIdParamsSchema }>;
type AdminCategoryQueryValidation = ValidationMiddleware<{
  query: typeof adminCategoryListQuerySchema;
}>;
type CreateServiceValidation = ValidationMiddleware<{ body: typeof createServiceSchema }>;
type ServiceUpdateValidation = ValidationMiddleware<{
  params: typeof serviceIdParamsSchema;
  body: typeof updateServiceSchema;
}>;
type ServiceParamsValidation = ValidationMiddleware<{ params: typeof serviceIdParamsSchema }>;
type ServiceStatusValidation = ValidationMiddleware<{
  params: typeof serviceIdParamsSchema;
  body: typeof updateServiceStatusSchema;
}>;
type AdminServiceQueryValidation = ValidationMiddleware<{
  query: typeof adminServiceListQuerySchema;
}>;
type DiscoveryCategoryQueryValidation = ValidationMiddleware<{
  query: typeof discoveryCategoryQuerySchema;
}>;
type DiscoveryServiceQueryValidation = ValidationMiddleware<{
  query: typeof discoveryServiceQuerySchema;
}>;

export function createCategoryController(
  validation: CreateCategoryValidation,
  service = serviceManagementService,
): RequestHandler {
  return async (request, response) => {
    const { body } = validation.getData(request);
    sendCreated(
      response,
      "Service category created successfully.",
      await service.createCategory(body),
    );
  };
}

export function createAdminCategoryListController(
  validation: AdminCategoryQueryValidation,
  service = serviceManagementService,
): RequestHandler {
  return async (request, response) => {
    const result = await service.listAdminCategories(validation.getData(request).query);
    sendPaginated(response, "Service categories retrieved successfully.", result.items, result);
  };
}

export function createAdminCategoryGetController(
  validation: CategoryParamsValidation,
  service = serviceManagementService,
): RequestHandler {
  return async (request, response) => {
    const { categoryId } = validation.getData(request).params;
    sendSuccess(
      response,
      "Service category retrieved successfully.",
      await service.getAdminCategory(categoryId),
    );
  };
}

export function createAdminCategoryUpdateController(
  validation: CategoryUpdateValidation,
  service = serviceManagementService,
): RequestHandler {
  return async (request, response) => {
    const { categoryId } = validation.getData(request).params;
    const { body } = validation.getData(request);
    sendSuccess(
      response,
      "Service category updated successfully.",
      await service.updateCategory(categoryId, body),
    );
  };
}

export function createAdminCategoryDeleteController(
  validation: CategoryParamsValidation,
  service = serviceManagementService,
): RequestHandler {
  return async (request, response) => {
    const { categoryId } = validation.getData(request).params;
    await service.deleteCategory(categoryId);
    sendSuccess(response, "Service category deactivated successfully.", {});
  };
}

export function createServiceController(
  validation: CreateServiceValidation,
  service = serviceManagementService,
): RequestHandler {
  return async (request, response) => {
    const { body } = validation.getData(request);
    sendCreated(response, "Service created successfully.", await service.createService(body));
  };
}

export function createAdminServiceListController(
  validation: AdminServiceQueryValidation,
  service = serviceManagementService,
): RequestHandler {
  return async (request, response) => {
    const result = await service.listAdminServices(validation.getData(request).query);
    sendPaginated(response, "Services retrieved successfully.", result.items, result);
  };
}

export function createAdminServiceGetController(
  validation: ServiceParamsValidation,
  service = serviceManagementService,
): RequestHandler {
  return async (request, response) => {
    const { serviceId } = validation.getData(request).params;
    sendSuccess(
      response,
      "Service retrieved successfully.",
      await service.getAdminService(serviceId),
    );
  };
}

export function createAdminServiceUpdateController(
  validation: ServiceUpdateValidation,
  service = serviceManagementService,
): RequestHandler {
  return async (request, response) => {
    const { serviceId } = validation.getData(request).params;
    const { body } = validation.getData(request);
    sendSuccess(
      response,
      "Service updated successfully.",
      await service.updateService(serviceId, body),
    );
  };
}

export function createAdminServiceStatusController(
  validation: ServiceStatusValidation,
  service = serviceManagementService,
): RequestHandler {
  return async (request, response) => {
    const { serviceId } = validation.getData(request).params;
    const { isActive } = validation.getData(request).body;
    sendSuccess(
      response,
      "Service status updated successfully.",
      await service.updateServiceStatus(serviceId, isActive),
    );
  };
}

export function createAdminServiceDeleteController(
  validation: ServiceParamsValidation,
  service = serviceManagementService,
): RequestHandler {
  return async (request, response) => {
    const { serviceId } = validation.getData(request).params;
    await service.deleteService(serviceId);
    sendSuccess(response, "Service deactivated successfully.", {});
  };
}

export function createDiscoveryCategoryListController(
  validation: DiscoveryCategoryQueryValidation,
  service = serviceManagementService,
): RequestHandler {
  return async (request, response) => {
    const result = await service.listDiscoveryCategories(validation.getData(request).query);
    sendPaginated(response, "Service categories retrieved successfully.", result.items, result);
  };
}

export function createDiscoveryServiceListController(
  validation: DiscoveryServiceQueryValidation,
  service = serviceManagementService,
): RequestHandler {
  return async (request, response) => {
    const result = await service.listDiscoveryServices(validation.getData(request).query);
    sendPaginated(response, "Services retrieved successfully.", result.items, result);
  };
}

export function createDiscoveryServiceGetController(
  validation: ServiceParamsValidation,
  service = serviceManagementService,
): RequestHandler {
  return async (request, response) => {
    const { serviceId } = validation.getData(request).params;
    sendSuccess(
      response,
      "Service retrieved successfully.",
      await service.getDiscoveryService(serviceId),
    );
  };
}
