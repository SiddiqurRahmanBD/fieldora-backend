import type { UserRole } from "@prisma/client";
import type { RequestHandler } from "express";
import { authenticate } from "./authenticate.js";
import { authorizeRoles } from "./authorize.js";

export function auth(...roles: UserRole[]): RequestHandler | RequestHandler[] {
  if (roles.length > 0) {
    return [authenticate, authorizeRoles(...roles)];
  }
  return authenticate;
}

export { authenticate, authorizeRoles };
export default auth;
