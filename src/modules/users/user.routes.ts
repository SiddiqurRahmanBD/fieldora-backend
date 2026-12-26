import { type RequestHandler, Router } from "express";
import { authenticate } from "../../middleware/authenticate.js";
import { authorizeRoles } from "../../middleware/authorize.js";
import {
  createRateLimitMiddleware,
  type RateLimitStore,
  rateLimitPolicies,
  rateLimitStore,
  userAndIpKey,
} from "../../middleware/rate-limit.js";
import { validate } from "../../middleware/validate.js";
import {
  createChangePasswordController,
  createGetCustomerProfileController,
  createGetMeController,
  createGetTechnicianProfileController,
  createUpdateCustomerProfileController,
  createUpdateMeController,
  createUpdateTechnicianProfileController,
} from "./user.controller.js";
import {
  changePasswordSchema,
  customerProfileUpdateSchema,
  technicianProfileUpdateSchema,
  userProfileUpdateSchema,
} from "./user.schemas.js";

export function createUserRoutes(
  dependencies: { store?: RateLimitStore; authenticateMiddleware?: RequestHandler } = {},
): ReturnType<typeof Router> {
  const routes: ReturnType<typeof Router> = Router();
  const store = dependencies.store ?? rateLimitStore;
  const authenticated = dependencies.authenticateMiddleware ?? authenticate;
  const meValidation = validate({ body: userProfileUpdateSchema });
  const customerValidation = validate({ body: customerProfileUpdateSchema });
  const technicianValidation = validate({ body: technicianProfileUpdateSchema });
  const passwordValidation = validate({ body: changePasswordSchema });
  const passwordChangeRateLimit = createRateLimitMiddleware(
    store,
    rateLimitPolicies.passwordChange,
    userAndIpKey,
  );

  routes.get("/me", authenticated, createGetMeController());
  routes.patch("/me", authenticated, meValidation, createUpdateMeController(meValidation));
  routes.get(
    "/me/customer-profile",
    authenticated,
    authorizeRoles("CUSTOMER"),
    createGetCustomerProfileController(),
  );
  routes.patch(
    "/me/customer-profile",
    authenticated,
    authorizeRoles("CUSTOMER"),
    customerValidation,
    createUpdateCustomerProfileController(customerValidation),
  );
  routes.get(
    "/me/technician-profile",
    authenticated,
    authorizeRoles("TECHNICIAN"),
    createGetTechnicianProfileController(),
  );
  routes.patch(
    "/me/technician-profile",
    authenticated,
    authorizeRoles("TECHNICIAN"),
    technicianValidation,
    createUpdateTechnicianProfileController(technicianValidation),
  );
  routes.post(
    "/change-password",
    authenticated,
    passwordChangeRateLimit,
    passwordValidation,
    createChangePasswordController(passwordValidation),
  );
  return routes;
}

export const userRoutes: ReturnType<typeof Router> = createUserRoutes();
