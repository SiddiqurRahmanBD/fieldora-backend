import { openApiRegistry } from "../registry.js";
import { bearerRoles, operationResponses, parameterRef, requestSchemaRef } from "./helpers.js";

const customerOnly = bearerRoles(["CUSTOMER"]);
openApiRegistry.registerPath({
  method: "post",
  path: "/api/v1/customers/me/addresses",
  operationId: "createCustomerAddress",
  tags: ["Customer Addresses"],
  summary: "Create an address for the authenticated customer",
  description:
    "The customer profile is derived from the authenticated user. Customer and user identifiers are not accepted in the request body.",
  ...customerOnly,
  request: {
    body: {
      required: true,
      content: { "application/json": { schema: requestSchemaRef("CreateCustomerAddressRequest") } },
    },
  },
  responses: operationResponses("CustomerAddressCreated", 201, [400, 401, 403, 404, 409, 500]),
});

openApiRegistry.registerPath({
  method: "get",
  path: "/api/v1/customers/me/addresses",
  operationId: "listCustomerAddresses",
  tags: ["Customer Addresses"],
  summary: "List addresses for the authenticated customer",
  ...customerOnly,
  responses: operationResponses("CustomerAddressListSuccess", 200, [401, 403, 404, 500]),
});

openApiRegistry.registerPath({
  method: "get",
  path: "/api/v1/customers/me/addresses/{addressId}",
  operationId: "getCustomerAddress",
  tags: ["Customer Addresses"],
  summary: "Get an address owned by the authenticated customer",
  ...customerOnly,
  parameters: [parameterRef("CustomerAddressIdPathParameter")],
  responses: operationResponses("CustomerAddressSuccess", 200, [400, 401, 403, 404, 500]),
});

openApiRegistry.registerPath({
  method: "patch",
  path: "/api/v1/customers/me/addresses/{addressId}",
  operationId: "updateCustomerAddress",
  tags: ["Customer Addresses"],
  summary: "Update an address owned by the authenticated customer",
  description:
    "Provide at least one address field. Setting isDefault to true clears the previous active default address atomically.",
  ...customerOnly,
  parameters: [parameterRef("CustomerAddressIdPathParameter")],
  request: {
    body: {
      required: true,
      content: { "application/json": { schema: requestSchemaRef("UpdateCustomerAddressRequest") } },
    },
  },
  responses: operationResponses("CustomerAddressSuccess", 200, [400, 401, 403, 404, 409, 500]),
});

openApiRegistry.registerPath({
  method: "delete",
  path: "/api/v1/customers/me/addresses/{addressId}",
  operationId: "deleteCustomerAddress",
  tags: ["Customer Addresses"],
  summary: "Soft-delete an address owned by the authenticated customer",
  ...customerOnly,
  parameters: [parameterRef("CustomerAddressIdPathParameter")],
  responses: operationResponses("CustomerAddressDeletedSuccess", 200, [400, 401, 403, 404, 500]),
});
