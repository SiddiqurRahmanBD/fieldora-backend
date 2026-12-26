import { openApiRegistry } from "../registry.js";
import { bearerRoles, everyRole, operationResponses, requestSchemaRef } from "./helpers.js";

openApiRegistry.registerPath({
  method: "post",
  path: "/api/v1/auth/register",
  operationId: "registerCustomer",
  tags: ["Authentication"],
  summary: "Register a customer",
  description: "Creates a CUSTOMER account and its customer profile. Registration is public.",
  security: [],
  request: {
    body: {
      required: true,
      content: { "application/json": { schema: requestSchemaRef("CustomerRegistrationRequest") } },
    },
  },
  responses: operationResponses("RegistrationCreated", 201, [400, 409, 500]),
});

openApiRegistry.registerPath({
  method: "post",
  path: "/api/v1/auth/login",
  operationId: "login",
  tags: ["Authentication"],
  summary: "Log in with email and password",
  description: "Returns an access token and sets the refresh token in an HttpOnly cookie.",
  security: [],
  request: {
    body: {
      required: true,
      content: { "application/json": { schema: requestSchemaRef("LoginRequest") } },
    },
  },
  responses: operationResponses("AuthSessionSuccess", 200, [400, 401, 500]),
});

openApiRegistry.registerPath({
  method: "post",
  path: "/api/v1/auth/google",
  operationId: "googleLogin",
  tags: ["Authentication"],
  summary: "Log in with Google",
  description:
    "Accepts a Google ID token. The server verifies the token and returns an access token while setting the refresh cookie.",
  security: [],
  request: {
    body: {
      required: true,
      content: { "application/json": { schema: requestSchemaRef("GoogleLoginRequest") } },
    },
  },
  responses: operationResponses("AuthSessionSuccess", 200, [400, 401, 409, 500, 503]),
});

openApiRegistry.registerPath({
  method: "post",
  path: "/api/v1/auth/google/link",
  operationId: "linkGoogleAccount",
  tags: ["Authentication"],
  summary: "Link a Google identity",
  description:
    "Requires an access token and the current account password. The verified Google email must match the authenticated account email.",
  ...bearerRoles(everyRole),
  request: {
    body: {
      required: true,
      content: { "application/json": { schema: requestSchemaRef("GoogleLinkRequest") } },
    },
  },
  responses: operationResponses("GoogleLinkSuccess", 200, [400, 401, 409, 500, 503]),
});

openApiRegistry.registerPath({
  method: "post",
  path: "/api/v1/auth/refresh",
  operationId: "refreshSession",
  tags: ["Authentication"],
  summary: "Refresh access token",
  description:
    "Requires the fieldora_refresh cookie. A successful refresh rotates that cookie and returns a new access token.",
  security: [{ RefreshCookie: [] }],
  responses: operationResponses("RefreshSuccess", 200, [401, 500]),
});

openApiRegistry.registerPath({
  method: "post",
  path: "/api/v1/auth/logout",
  operationId: "logout",
  tags: ["Authentication"],
  summary: "Log out",
  description:
    "The refresh cookie is optional. If present, its token is revoked; the response clears the cookie using the configured cookie options.",
  security: [{ RefreshCookie: [] }, {}],
  responses: operationResponses("EmptySuccess", 200, [500]),
});
