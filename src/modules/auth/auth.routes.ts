import { Router } from "express";
import { authenticate } from "../../middleware/authenticate.js";
import { validate } from "../../middleware/validate.js";
import {
  createGoogleLinkController,
  createGoogleLoginController,
  createLoginController,
  createLogoutController,
  createRefreshController,
  createRegisterCustomerController,
} from "./auth.controller.js";
import { googleLinkSchema, googleLoginSchema } from "./google.schema.js";
import { loginSchema } from "./login.schema.js";
import { registerCustomerSchema } from "./registration.schema.js";

export const authRoutes: ReturnType<typeof Router> = Router();

const registrationValidation = validate({ body: registerCustomerSchema });
const loginValidation = validate({ body: loginSchema });
const googleLoginValidation = validate({ body: googleLoginSchema });
const googleLinkValidation = validate({ body: googleLinkSchema });

authRoutes.post("/login", loginValidation, createLoginController(loginValidation));
authRoutes.post(
  "/google",
  googleLoginValidation,
  createGoogleLoginController(googleLoginValidation),
);
authRoutes.post(
  "/google/link",
  authenticate,
  googleLinkValidation,
  createGoogleLinkController(googleLinkValidation),
);
authRoutes.post("/refresh", createRefreshController());
authRoutes.post("/logout", createLogoutController());

authRoutes.post(
  "/register",
  registrationValidation,
  createRegisterCustomerController(registrationValidation),
);
