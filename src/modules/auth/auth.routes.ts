import { Router } from "express";
import { validate } from "../../middleware/validate.js";
import { createRegisterCustomerController } from "./auth.controller.js";
import { registerCustomerSchema } from "./registration.schema.js";

export const authRoutes: ReturnType<typeof Router> = Router();

const registrationValidation = validate({ body: registerCustomerSchema });

authRoutes.post(
  "/register",
  registrationValidation,
  createRegisterCustomerController(registrationValidation),
);
