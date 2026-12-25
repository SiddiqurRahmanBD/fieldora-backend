import { Router } from "express";
import { validate } from "../../middleware/validate.js";
import {
  createLoginController,
  createLogoutController,
  createRefreshController,
  createRegisterCustomerController,
} from "./auth.controller.js";
import { loginSchema } from "./login.schema.js";
import { registerCustomerSchema } from "./registration.schema.js";

export const authRoutes: ReturnType<typeof Router> = Router();

const registrationValidation = validate({ body: registerCustomerSchema });
const loginValidation = validate({ body: loginSchema });

authRoutes.post("/login", loginValidation, createLoginController(loginValidation));
authRoutes.post("/refresh", createRefreshController());
authRoutes.post("/logout", createLogoutController());

authRoutes.post(
  "/register",
  registrationValidation,
  createRegisterCustomerController(registrationValidation),
);
