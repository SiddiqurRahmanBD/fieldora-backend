export { authRoutes } from "./auth.routes.js";
export {
  type AuthenticatedUser,
  createAuthService,
  login,
  type RegisteredCustomer,
  registerCustomer,
} from "./auth.service.js";
export { loginSchema } from "./login.schema.js";
export { hashPassword, verifyPassword } from "./password.js";
export { normalizedEmailSchema, registerCustomerSchema } from "./registration.schema.js";
