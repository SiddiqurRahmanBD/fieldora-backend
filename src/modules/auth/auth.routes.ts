import { type RequestHandler, Router } from "express";
import { env } from "../../config/env.js";
import { authenticate } from "../../middleware/authenticate.js";
import {
  clientIpKey,
  createRateLimitMiddleware,
  type RateLimitStore,
  rateLimitPolicies,
  rateLimitStore,
  resolveDemoLoginRateLimitPolicy,
  resolveSessionRateLimitPolicy,
  userAndIpKey,
} from "../../middleware/rate-limit.js";
import { validate } from "../../middleware/validate.js";
import {
  createDemoLoginController,
  createDemoStatusController,
  createGoogleLinkController,
  createGoogleLoginController,
  createLoginController,
  createLogoutController,
  createRefreshController,
  createRegisterCustomerController,
  createSessionController,
} from "./auth.controller.js";
import { demoLoginSchema } from "./demo.schema.js";
import { googleLinkSchema, googleLoginSchema } from "./google.schema.js";
import { loginSchema } from "./login.schema.js";
import { registerCustomerSchema } from "./registration.schema.js";

export function createAuthRoutes(
  dependencies: { store?: RateLimitStore; authenticateMiddleware?: RequestHandler } = {},
): ReturnType<typeof Router> {
  const routes: ReturnType<typeof Router> = Router();
  const store = dependencies.store ?? rateLimitStore;
  const authenticated = dependencies.authenticateMiddleware ?? authenticate;
  const registrationValidation = validate({ body: registerCustomerSchema });
  const loginValidation = validate({ body: loginSchema });
  const demoLoginValidation = validate({ body: demoLoginSchema });
  const googleLoginValidation = validate({ body: googleLoginSchema });
  const googleLinkValidation = validate({ body: googleLinkSchema });
  const loginRateLimit = createRateLimitMiddleware(store, rateLimitPolicies.login, clientIpKey);
  const demoLoginRateLimit = createRateLimitMiddleware(
    store,
    resolveDemoLoginRateLimitPolicy(env.NODE_ENV),
    clientIpKey,
  );
  const registrationRateLimit = createRateLimitMiddleware(
    store,
    rateLimitPolicies.registration,
    clientIpKey,
  );
  const googleLoginRateLimit = createRateLimitMiddleware(
    store,
    rateLimitPolicies.googleLogin,
    clientIpKey,
  );
  const sessionRateLimit = createRateLimitMiddleware(
    store,
    resolveSessionRateLimitPolicy(env.NODE_ENV),
    clientIpKey,
  );
  const refreshRateLimit = createRateLimitMiddleware(store, rateLimitPolicies.refresh, clientIpKey);
  const googleLinkRateLimit = createRateLimitMiddleware(
    store,
    rateLimitPolicies.googleLink,
    userAndIpKey,
  );

  routes.get("/session", sessionRateLimit, createSessionController());
  routes.get("/demo-status", createDemoStatusController());
  routes.post(
    "/demo-login",
    demoLoginRateLimit,
    demoLoginValidation,
    createDemoLoginController(demoLoginValidation),
  );
  routes.post("/login", loginRateLimit, loginValidation, createLoginController(loginValidation));
  routes.post(
    "/google",
    googleLoginRateLimit,
    googleLoginValidation,
    createGoogleLoginController(googleLoginValidation),
  );
  routes.post(
    "/google/link",
    authenticated,
    googleLinkRateLimit,
    googleLinkValidation,
    createGoogleLinkController(googleLinkValidation),
  );
  routes.post("/refresh", refreshRateLimit, createRefreshController());
  routes.post("/logout", createLogoutController());
  routes.post(
    "/register",
    registrationRateLimit,
    registrationValidation,
    createRegisterCustomerController(registrationValidation),
  );
  return routes;
}

export const authRoutes: ReturnType<typeof Router> = createAuthRoutes();
