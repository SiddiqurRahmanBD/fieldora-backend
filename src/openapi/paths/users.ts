import { openApiRegistry } from "../registry.js";
import {
  bearerRoles,
  everyRole,
  operationResponses,
  parameterRef,
  requestSchemaRef,
} from "./helpers.js";

openApiRegistry.registerPath({
  method: "get",
  path: "/api/v1/users/me",
  operationId: "getCurrentUser",
  tags: ["Users"],
  summary: "Get current user profile",
  ...bearerRoles(everyRole),
  responses: operationResponses("SafeUserSuccess", 200, [401, 404, 500]),
});

openApiRegistry.registerPath({
  method: "patch",
  path: "/api/v1/users/me",
  operationId: "updateCurrentUser",
  tags: ["Users"],
  summary: "Update current user profile",
  description: "Provide at least one of firstName, lastName, or phone.",
  ...bearerRoles(everyRole),
  request: {
    body: {
      required: true,
      content: { "application/json": { schema: requestSchemaRef("UserProfileUpdateRequest") } },
    },
  },
  responses: operationResponses("SafeUserSuccess", 200, [400, 401, 500]),
});

openApiRegistry.registerPath({
  method: "get",
  path: "/api/v1/users/me/customer-profile",
  operationId: "getCurrentCustomerProfile",
  tags: ["Users"],
  summary: "Get current customer profile",
  ...bearerRoles(["CUSTOMER"]),
  responses: operationResponses("CustomerProfileSuccess", 200, [401, 403, 404, 500]),
});

openApiRegistry.registerPath({
  method: "patch",
  path: "/api/v1/users/me/customer-profile",
  operationId: "updateCurrentCustomerProfile",
  tags: ["Users"],
  summary: "Update current customer profile",
  description: "Provide at least one of phone or profileImage. Either field may be set to null.",
  ...bearerRoles(["CUSTOMER"]),
  request: {
    body: {
      required: true,
      content: {
        "application/json": { schema: requestSchemaRef("CustomerProfileUpdateRequest") },
      },
    },
  },
  responses: operationResponses("CustomerProfileSuccess", 200, [400, 401, 403, 404, 500]),
});

openApiRegistry.registerPath({
  method: "get",
  path: "/api/v1/users/me/technician-profile",
  operationId: "getCurrentTechnicianProfile",
  tags: ["Users"],
  summary: "Get current technician profile",
  ...bearerRoles(["TECHNICIAN"]),
  responses: operationResponses("TechnicianProfileSuccess", 200, [401, 403, 404, 500]),
});

openApiRegistry.registerPath({
  method: "patch",
  path: "/api/v1/users/me/technician-profile",
  operationId: "updateCurrentTechnicianProfile",
  tags: ["Users"],
  summary: "Update current technician profile",
  description: "Provide at least one field. bio and serviceArea may be set to null.",
  ...bearerRoles(["TECHNICIAN"]),
  request: {
    body: {
      required: true,
      content: {
        "application/json": { schema: requestSchemaRef("TechnicianProfileUpdateRequest") },
      },
    },
  },
  responses: operationResponses("TechnicianProfileSuccess", 200, [400, 401, 403, 404, 500]),
});

openApiRegistry.registerPath({
  method: "post",
  path: "/api/v1/users/change-password",
  operationId: "changePassword",
  tags: ["Users"],
  summary: "Change current user's password",
  description: "Changing the password revokes the user's active refresh tokens.",
  ...bearerRoles(everyRole),
  request: {
    body: {
      required: true,
      content: { "application/json": { schema: requestSchemaRef("ChangePasswordRequest") } },
    },
  },
  responses: operationResponses("EmptySuccess", 200, [400, 401, 500]),
});

openApiRegistry.registerPath({
  method: "post",
  path: "/api/v1/admin/users/technicians",
  operationId: "adminCreateTechnician",
  tags: ["Users"],
  summary: "Create a Technician account",
  description:
    "Creates a Technician user and profile atomically. The request password is hashed and is never returned.",
  ...bearerRoles(["ADMIN"]),
  request: {
    body: {
      required: true,
      content: { "application/json": { schema: requestSchemaRef("CreateTechnicianRequest") } },
    },
  },
  responses: operationResponses("CreatedTechnicianSuccess", 201, [400, 401, 403, 409, 500]),
});

openApiRegistry.registerPath({
  method: "get",
  path: "/api/v1/admin/users",
  operationId: "adminListUsers",
  tags: ["Users"],
  summary: "List users",
  ...bearerRoles(["ADMIN"]),
  parameters: [
    parameterRef("PageQueryParameter"),
    parameterRef("PageSizeQueryParameter"),
    parameterRef("UserRoleQueryParameter"),
    parameterRef("UserStatusQueryParameter"),
  ],
  responses: operationResponses("SafeUserListSuccess", 200, [400, 401, 403, 500]),
});

openApiRegistry.registerPath({
  method: "get",
  path: "/api/v1/admin/users/{userId}",
  operationId: "adminGetUser",
  tags: ["Users"],
  summary: "Get a user by ID",
  ...bearerRoles(["ADMIN"]),
  parameters: [parameterRef("UserIdPathParameter")],
  responses: operationResponses("SafeUserSuccess", 200, [400, 401, 403, 404, 500]),
});

openApiRegistry.registerPath({
  method: "patch",
  path: "/api/v1/admin/users/{userId}/status",
  operationId: "adminUpdateUserStatus",
  tags: ["Users"],
  summary: "Update a user's account status",
  ...bearerRoles(["ADMIN"]),
  parameters: [parameterRef("UserIdPathParameter")],
  request: {
    body: {
      required: true,
      content: { "application/json": { schema: requestSchemaRef("UpdateUserStatusRequest") } },
    },
  },
  responses: operationResponses("SafeUserSuccess", 200, [400, 401, 403, 404, 409, 500]),
});

openApiRegistry.registerPath({
  method: "patch",
  path: "/api/v1/admin/users/{userId}/technician-profile",
  operationId: "adminUpdateTechnicianRate",
  tags: ["Users"],
  summary: "Set a technician's hourly rate",
  description:
    "The JSON request value is a number; the Prisma Decimal response is serialized as a string.",
  ...bearerRoles(["ADMIN"]),
  parameters: [parameterRef("UserIdPathParameter")],
  request: {
    body: {
      required: true,
      content: { "application/json": { schema: requestSchemaRef("AdminTechnicianRateRequest") } },
    },
  },
  responses: operationResponses("TechnicianProfileSuccess", 200, [400, 401, 403, 404, 500]),
});
