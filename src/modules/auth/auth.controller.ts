import type { RequestHandler } from "express";
import type { z } from "zod";
import type { ValidationMiddleware } from "../../middleware/validate.js";
import { AppError } from "../../shared/errors/app-error.js";
import { sendCreated, sendSuccess } from "../../shared/utils/api-response.js";
import {
  type AuthenticatedUser,
  type DemoLoginStatus,
  demoLogin,
  getDemoLoginStatus,
  googleLogin,
  type LoginResult,
  linkGoogleAccount,
  login,
  logout,
  type RefreshedSession,
  type RegisteredCustomer,
  refreshSession,
  registerCustomer,
  verifySession,
} from "./auth.service.js";
import { refreshCookieName, refreshCookieOptions } from "./cookie.js";
import type { demoLoginSchema } from "./demo.schema.js";
import type { googleLinkSchema, googleLoginSchema } from "./google.schema.js";
import type { loginSchema } from "./login.schema.js";
import type { registerCustomerSchema } from "./registration.schema.js";

type RegistrationValidation = ValidationMiddleware<{
  body: typeof registerCustomerSchema;
}>;

type RegistrationService = (
  input: z.output<typeof registerCustomerSchema>,
) => Promise<RegisteredCustomer>;

type LoginValidation = ValidationMiddleware<{ body: typeof loginSchema }>;

type LoginService = (input: z.output<typeof loginSchema>) => Promise<LoginResult>;
type GoogleLoginService = (idToken: string) => Promise<LoginResult>;
type GoogleLinkService = (
  userId: string,
  currentPassword: string,
  idToken: string,
) => Promise<{ user: AuthenticatedUser; linked: boolean }>;
type RefreshService = (token: string) => Promise<RefreshedSession>;
type VerifySessionService = (token: string) => Promise<AuthenticatedUser>;
type DemoLoginService = (input: z.output<typeof demoLoginSchema>) => Promise<LoginResult>;
type DemoStatusService = () => DemoLoginStatus;
type LogoutService = (token: string | undefined) => Promise<void>;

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
    const result = await service(body);
    response.cookie(refreshCookieName, result.refreshToken, refreshCookieOptions());
    sendSuccess(response, "Login successful", {
      user: result.user,
      accessToken: result.accessToken,
    });
  };
}

export function createGoogleLoginController(
  validation: ValidationMiddleware<{ body: typeof googleLoginSchema }>,
  service: GoogleLoginService = googleLogin,
): RequestHandler {
  return async (request, response) => {
    const { body } = validation.getData(request);
    const result = await service(body.idToken);
    response.cookie(refreshCookieName, result.refreshToken, refreshCookieOptions());
    sendSuccess(response, "Google login successful", {
      user: result.user,
      accessToken: result.accessToken,
    });
  };
}

export function createGoogleLinkController(
  validation: ValidationMiddleware<{ body: typeof googleLinkSchema }>,
  service: GoogleLinkService = linkGoogleAccount,
): RequestHandler {
  return async (request, response) => {
    const userId = request.authenticatedUser?.id;
    if (!userId) {
      throw new AppError("Authentication is required.", 401, "AUTHENTICATION_REQUIRED");
    }
    const { body } = validation.getData(request);
    const result = await service(userId, body.currentPassword, body.idToken);
    sendSuccess(response, "Google account linked successfully", {
      user: result.user,
      linked: result.linked,
    });
  };
}

export function createRefreshController(service: RefreshService = refreshSession): RequestHandler {
  return async (request, response) => {
    const token = request.cookies?.[refreshCookieName];
    if (typeof token !== "string" || token.length === 0) {
      throw new AppError("Refresh token cookie is missing.", 401, "INVALID_REFRESH_TOKEN");
    }
    const result = await service(token);
    response.cookie(refreshCookieName, result.refreshToken, refreshCookieOptions());
    sendSuccess(response, "Token refreshed successfully", { accessToken: result.accessToken });
  };
}

export function createLogoutController(service: LogoutService = logout): RequestHandler {
  return async (request, response) => {
    const token = request.cookies?.[refreshCookieName];
    await service(typeof token === "string" ? token : undefined);
    response.clearCookie(refreshCookieName, refreshCookieOptions());
    sendSuccess(response, "Logout successful", {});
  };
}

export function createSessionController(
  service: VerifySessionService = verifySession,
): RequestHandler {
  return async (request, response) => {
    const token = request.cookies?.[refreshCookieName];
    if (typeof token !== "string" || token.length === 0) {
      throw new AppError("Refresh token cookie is missing.", 401, "INVALID_REFRESH_TOKEN");
    }
    const user = await service(token);
    sendSuccess(response, "Session is valid", { authenticated: true, user });
  };
}

export function createDemoStatusController(
  service: DemoStatusService = getDemoLoginStatus,
): RequestHandler {
  return async (_request, response) => {
    sendSuccess(response, "Demo login status retrieved", service());
  };
}

export function createDemoLoginController(
  validation: ValidationMiddleware<{ body: typeof demoLoginSchema }>,
  service: DemoLoginService = demoLogin,
): RequestHandler {
  return async (request, response) => {
    const { body } = validation.getData(request);
    const result = await service(body);
    response.cookie(refreshCookieName, result.refreshToken, refreshCookieOptions());
    sendSuccess(response, "Demo login successful", {
      user: result.user,
      accessToken: result.accessToken,
    });
  };
}
