import type { RequestHandler } from "express";
import type { z } from "zod";
import type { ValidationMiddleware } from "../../middleware/validate.js";
import { sendCreated } from "../../shared/utils/api-response.js";
import { type RegisteredCustomer, registerCustomer } from "./auth.service.js";
import type { registerCustomerSchema } from "./registration.schema.js";

type RegistrationValidation = ValidationMiddleware<{
  body: typeof registerCustomerSchema;
}>;

type RegistrationService = (
  input: z.output<typeof registerCustomerSchema>,
) => Promise<RegisteredCustomer>;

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
