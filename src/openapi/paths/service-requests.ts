import { openApiRegistry } from "../registry.js";
import { bearerRoles, operationResponses, parameterRef, requestSchemaRef } from "./helpers.js";

const requestBody = (schema: string) => ({
  required: true,
  content: { "application/json": { schema: requestSchemaRef(schema) } },
});

openApiRegistry.registerPath({
  method: "post",
  path: "/api/v1/service-requests",
  operationId: "createCustomerServiceRequest",
  tags: ["Service Requests"],
  summary: "Create a service request",
  description:
    "The address must belong to the authenticated customer. requestedFor accepts an ISO 8601 timestamp with an explicit UTC or numeric offset.",
  ...bearerRoles(["CUSTOMER"]),
  request: { body: requestBody("CreateServiceRequestBody") },
  responses: operationResponses(
    "CustomerServiceRequestCreated",
    201,
    [400, 401, 403, 404, 409, 500],
  ),
});

openApiRegistry.registerPath({
  method: "get",
  path: "/api/v1/service-requests/my",
  operationId: "listMyServiceRequests",
  tags: ["Service Requests"],
  summary: "List my service requests",
  ...bearerRoles(["CUSTOMER"]),
  parameters: [
    parameterRef("PageQueryParameter"),
    parameterRef("PageSizeQueryParameter"),
    parameterRef("ServiceRequestStatusQueryParameter"),
  ],
  responses: operationResponses("CustomerServiceRequestListSuccess", 200, [400, 401, 403, 500]),
});

openApiRegistry.registerPath({
  method: "get",
  path: "/api/v1/service-requests/{requestId}",
  operationId: "getMyServiceRequest",
  tags: ["Service Requests"],
  summary: "Get one of my service requests",
  description: "A request belonging to another customer is not returned.",
  ...bearerRoles(["CUSTOMER"]),
  parameters: [parameterRef("ServiceRequestIdPathParameter")],
  responses: operationResponses("CustomerServiceRequestSuccess", 200, [400, 401, 403, 404, 500]),
});

openApiRegistry.registerPath({
  method: "patch",
  path: "/api/v1/service-requests/{requestId}/cancel",
  operationId: "cancelMyServiceRequest",
  tags: ["Service Requests"],
  summary: "Cancel my service request",
  description:
    "Only a request in REQUESTED status can be cancelled. The request body is optional and has no supported fields.",
  ...bearerRoles(["CUSTOMER"]),
  parameters: [parameterRef("ServiceRequestIdPathParameter")],
  responses: operationResponses(
    "CustomerServiceRequestSuccess",
    200,
    [400, 401, 403, 404, 409, 500],
  ),
});

openApiRegistry.registerPath({
  method: "get",
  path: "/api/v1/admin/service-requests",
  operationId: "adminListServiceRequests",
  tags: ["Service Requests"],
  summary: "List and filter service requests",
  description:
    "Defaults to createdAt descending. page and pageSize are query strings parsed as integers; defaults are 1 and 20, with pageSize capped at 100.",
  ...bearerRoles(["ADMIN"]),
  parameters: [
    parameterRef("PageQueryParameter"),
    parameterRef("PageSizeQueryParameter"),
    parameterRef("ServiceRequestStatusQueryParameter"),
    parameterRef("PriorityQueryParameter"),
    parameterRef("ServiceRequestSortByQueryParameter"),
    parameterRef("ServiceRequestSortOrderQueryParameter"),
  ],
  responses: operationResponses("AdminServiceRequestListSuccess", 200, [400, 401, 403, 500]),
});

openApiRegistry.registerPath({
  method: "get",
  path: "/api/v1/admin/service-requests/{requestId}",
  operationId: "adminGetServiceRequest",
  tags: ["Service Requests"],
  summary: "Get a service request for review",
  ...bearerRoles(["ADMIN"]),
  parameters: [parameterRef("ServiceRequestIdPathParameter")],
  responses: operationResponses("AdminServiceRequestSuccess", 200, [400, 401, 403, 404, 500]),
});

openApiRegistry.registerPath({
  method: "patch",
  path: "/api/v1/admin/service-requests/{requestId}/approve",
  operationId: "adminApproveServiceRequest",
  tags: ["Service Requests"],
  summary: "Approve a service request",
  description:
    "Only a REQUESTED request can be approved. Approval creates and returns a work order. The request body is optional and has no supported fields.",
  ...bearerRoles(["ADMIN"]),
  parameters: [parameterRef("ServiceRequestIdPathParameter")],
  responses: operationResponses(
    "ApprovedServiceRequestSuccess",
    200,
    [400, 401, 403, 404, 409, 500],
  ),
});

openApiRegistry.registerPath({
  method: "patch",
  path: "/api/v1/admin/service-requests/{requestId}/reject",
  operationId: "adminRejectServiceRequest",
  tags: ["Service Requests"],
  summary: "Reject a service request",
  description:
    "Only a REQUESTED request can be rejected. reason is trimmed and must contain 1 to 2,000 characters.",
  ...bearerRoles(["ADMIN"]),
  parameters: [parameterRef("ServiceRequestIdPathParameter")],
  request: { body: requestBody("RejectServiceRequestBody") },
  responses: operationResponses("AdminServiceRequestSuccess", 200, [400, 401, 403, 404, 409, 500]),
});
