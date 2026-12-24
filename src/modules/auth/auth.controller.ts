import type { RequestHandler } from "express";
import type { z } from "zod";
import type { ValidationMiddleware } from "../../middleware/validate.js";
import { sendCreated, sendSuccess } from "../../shared/utils/api-response.js";
import {
  type AuthenticatedUser,
  login,
  type RegisteredCustomer,
  registerCustomer,
} from "./auth.service.js";
import type { loginSchema } from "./login.schema.js";
import type { registerCustomerSchema } from "./registration.schema.js";

type RegistrationValidation = ValidationMiddleware<{
  body: typeof registerCustomerSchema;
}>;

type RegistrationService = (
  input: z.output<typeof registerCustomerSchema>,
) => Promise<RegisteredCustomer>;

type LoginValidation = ValidationMiddleware<{ body: typeof loginSchema }>;

type LoginService = (input: z.output<typeof loginSchema>) => Promise<AuthenticatedUser>;

export function createRegisterCustomerController(
  validation: RegistrationValidation,
  service: RegistrationService = registerCustomer,
): RequestHandler {
  return async (request, response) => {
    const { body } = validation.getData(request);
    const registeredCustomer = await service(body);
    sendCreated(response, "Customer registered successfully", registeredCustomer);
  };
}

export function createLoginController(
  validation: LoginValidation,
  service: LoginService = login,
): RequestHandler {
  return async (request, response) => {
    const { body } = validation.getData(request);
    const user = await service(body);
    sendSuccess(response, "Login successful", { user });
  };
}
