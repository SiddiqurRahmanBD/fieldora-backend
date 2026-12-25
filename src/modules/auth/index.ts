export { authRoutes } from "./auth.routes.js";
export {
  type AuthenticatedUser,
  createAuthService,
  googleLogin,
  linkGoogleAccount,
  login,
  type RegisteredCustomer,
  registerCustomer,
} from "./auth.service.js";
export { googleLinkSchema, googleLoginSchema } from "./google.schema.js";
export { loginSchema } from "./login.schema.js";
export { hashPassword, verifyPassword } from "./password.js";
export { normalizedEmailSchema, registerCustomerSchema } from "./registration.schema.js";
