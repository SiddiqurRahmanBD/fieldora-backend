import { openApiRegistry } from "../registry.js";
import { bearerRoles, operationResponses, parameterRef, requestSchemaRef } from "./helpers.js";

openApiRegistry.registerPath({
  method: "get",
  path: "/api/v1/service-categories",
  operationId: "discoverServiceCategories",
  tags: ["Public Catalog"],
  summary: "List active service categories",
  description: "Search matches category names. Only active, non-deleted categories are returned.",
  security: [],
  parameters: [
    parameterRef("PageQueryParameter"),
    parameterRef("PageSizeQueryParameter"),
    parameterRef("CategorySearchQueryParameter"),
    parameterRef("CategorySortByQueryParameter"),
    parameterRef("SortOrderQueryParameter"),
  ],
  responses: operationResponses("PublicCategoryListSuccess", 200, [400, 500]),
});

openApiRegistry.registerPath({
  method: "get",
  path: "/api/v1/services",
  operationId: "discoverServices",
  tags: ["Public Catalog"],
  summary: "List active services",
  description:
    "Search matches service names, descriptions, or category names. Only active services in active, non-deleted categories are returned.",
  security: [],
  parameters: [
    parameterRef("PageQueryParameter"),
    parameterRef("PageSizeQueryParameter"),
    parameterRef("CategoryIdQueryParameter"),
    parameterRef("ServiceSearchQueryParameter"),
    parameterRef("ServiceSortByQueryParameter"),
    parameterRef("SortOrderQueryParameter"),
  ],
  responses: operationResponses("PublicServiceListSuccess", 200, [400, 500]),
});

openApiRegistry.registerPath({
  method: "get",
  path: "/api/v1/services/{serviceId}",
  operationId: "discoverService",
  tags: ["Public Catalog"],
  summary: "Get an active service",
  description: "Returns a service only when it and its category are active and not deleted.",
  security: [],
  parameters: [parameterRef("ServiceIdPathParameter")],
  responses: operationResponses("PublicServiceSuccess", 200, [400, 404, 500]),
});

openApiRegistry.registerPath({
  method: "post",
  path: "/api/v1/admin/service-categories",
  operationId: "adminCreateServiceCategory",
  tags: ["Admin Categories"],
  summary: "Create a service category",
  description: "If slug is omitted, it is generated from the category name.",
  ...bearerRoles(["ADMIN"]),
  request: {
    body: {
      required: true,
      content: { "application/json": { schema: requestSchemaRef("CreateCategoryRequest") } },
    },
  },
  responses: operationResponses("AdminCategorySuccess", 201, [400, 401, 403, 409, 500]),
});

openApiRegistry.registerPath({
  method: "get",
  path: "/api/v1/admin/service-categories",
  operationId: "adminListServiceCategories",
  tags: ["Admin Categories"],
  summary: "List service categories",
  ...bearerRoles(["ADMIN"]),
  parameters: [
    parameterRef("PageQueryParameter"),
    parameterRef("PageSizeQueryParameter"),
    parameterRef("CategorySearchQueryParameter"),
    parameterRef("ActiveStateQueryParameter"),
    parameterRef("CategorySortByQueryParameter"),
    parameterRef("SortOrderQueryParameter"),
  ],
  responses: operationResponses("AdminCategoryListSuccess", 200, [400, 401, 403, 500]),
});

openApiRegistry.registerPath({
  method: "get",
  path: "/api/v1/admin/service-categories/{categoryId}",
  operationId: "adminGetServiceCategory",
  tags: ["Admin Categories"],
  summary: "Get a service category",
  ...bearerRoles(["ADMIN"]),
  parameters: [parameterRef("CategoryIdPathParameter")],
  responses: operationResponses("AdminCategorySuccess", 200, [400, 401, 403, 404, 500]),
});

openApiRegistry.registerPath({
  method: "patch",
  path: "/api/v1/admin/service-categories/{categoryId}",
  operationId: "adminUpdateServiceCategory",
  tags: ["Admin Categories"],
  summary: "Update a service category",
  description: "Provide at least one category field. description can be set to null.",
  ...bearerRoles(["ADMIN"]),
  parameters: [parameterRef("CategoryIdPathParameter")],
  request: {
    body: {
      required: true,
      content: { "application/json": { schema: requestSchemaRef("UpdateCategoryRequest") } },
    },
  },
  responses: operationResponses("AdminCategorySuccess", 200, [400, 401, 403, 404, 409, 500]),
});

openApiRegistry.registerPath({
  method: "delete",
  path: "/api/v1/admin/service-categories/{categoryId}",
  operationId: "adminDeactivateServiceCategory",
  tags: ["Admin Categories"],
  summary: "Deactivate a service category",
  description:
    "The category is soft-deleted and deactivated. A category referenced by services returns a conflict.",
  ...bearerRoles(["ADMIN"]),
  parameters: [parameterRef("CategoryIdPathParameter")],
  responses: operationResponses("EmptySuccess", 200, [400, 401, 403, 404, 409, 500]),
});

openApiRegistry.registerPath({
  method: "post",
  path: "/api/v1/admin/services",
  operationId: "adminCreateService",
  tags: ["Admin Services"],
  summary: "Create a service",
  description:
    "basePrice is accepted as a decimal string with up to two fractional digits. currency defaults to USD. If slug is omitted, it is generated from category slug and service name.",
  ...bearerRoles(["ADMIN"]),
  request: {
    body: {
      required: true,
      content: { "application/json": { schema: requestSchemaRef("CreateServiceRequest") } },
    },
  },
  responses: operationResponses("AdminServiceSuccess", 201, [400, 401, 403, 409, 500]),
});

openApiRegistry.registerPath({
  method: "get",
  path: "/api/v1/admin/services",
  operationId: "adminListServices",
  tags: ["Admin Services"],
  summary: "List services",
  ...bearerRoles(["ADMIN"]),
  parameters: [
    parameterRef("PageQueryParameter"),
    parameterRef("PageSizeQueryParameter"),
    parameterRef("CategoryIdQueryParameter"),
    parameterRef("ActiveStateQueryParameter"),
    parameterRef("ServiceSearchQueryParameter"),
    parameterRef("ServiceSortByQueryParameter"),
    parameterRef("SortOrderQueryParameter"),
  ],
  responses: operationResponses("AdminServiceListSuccess", 200, [400, 401, 403, 500]),
});

openApiRegistry.registerPath({
  method: "get",
  path: "/api/v1/admin/services/{serviceId}",
  operationId: "adminGetService",
  tags: ["Admin Services"],
  summary: "Get a service",
  ...bearerRoles(["ADMIN"]),
  parameters: [parameterRef("ServiceIdPathParameter")],
  responses: operationResponses("AdminServiceSuccess", 200, [400, 401, 403, 404, 500]),
});

openApiRegistry.registerPath({
  method: "patch",
  path: "/api/v1/admin/services/{serviceId}",
  operationId: "adminUpdateService",
  tags: ["Admin Services"],
  summary: "Update a service",
  description:
    "Provide at least one field. basePrice is a decimal string. A service with request or work-order history cannot be moved to another category.",
  ...bearerRoles(["ADMIN"]),
  parameters: [parameterRef("ServiceIdPathParameter")],
  request: {
    body: {
      required: true,
      content: { "application/json": { schema: requestSchemaRef("UpdateServiceRequest") } },
    },
  },
  responses: operationResponses("AdminServiceSuccess", 200, [400, 401, 403, 404, 409, 500]),
});

openApiRegistry.registerPath({
  method: "patch",
  path: "/api/v1/admin/services/{serviceId}/status",
  operationId: "adminUpdateServiceStatus",
  tags: ["Admin Services"],
  summary: "Set service active status",
  ...bearerRoles(["ADMIN"]),
  parameters: [parameterRef("ServiceIdPathParameter")],
  request: {
    body: {
      required: true,
      content: { "application/json": { schema: requestSchemaRef("UpdateServiceStatusRequest") } },
    },
  },
  responses: operationResponses("AdminServiceSuccess", 200, [400, 401, 403, 404, 500]),
});

openApiRegistry.registerPath({
  method: "delete",
  path: "/api/v1/admin/services/{serviceId}",
  operationId: "adminDeactivateService",
  tags: ["Admin Services"],
  summary: "Deactivate a service",
  description:
    "The service is soft-deleted and marked inactive; the response data is an empty object.",
  ...bearerRoles(["ADMIN"]),
  parameters: [parameterRef("ServiceIdPathParameter")],
  responses: operationResponses("EmptySuccess", 200, [400, 401, 403, 404, 500]),
});
