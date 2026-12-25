import type { UserRole } from "@prisma/client";
import type { RequestHandler } from "express";
import { AppError } from "../shared/errors/app-error.js";

const supportedRoles: readonly UserRole[] = ["CUSTOMER", "TECHNICIAN", "ADMIN"];

function isUserRole(value: unknown): value is UserRole {
  return typeof value === "string" && supportedRoles.some((role) => role === value);
}

/**
 * Restricts a route to one or more roles loaded by `authenticate` from the database.
 * Example: router.get("/admin", authenticate, authorizeRoles("ADMIN"), handler)
 */
export function authorizeRoles(...allowedRoles: UserRole[]): RequestHandler {
  if (allowedRoles.length === 0 || allowedRoles.some((role) => !isUserRole(role))) {
    throw new TypeError("authorizeRoles requires one or more supported user roles.");
  }

  const allowed = new Set<UserRole>(allowedRoles);
  return (request, _response, next) => {
    const authenticatedUser = request.authenticatedUser;
    if (!authenticatedUser) {
      next(new AppError("Authentication is required.", 401, "AUTHENTICATION_REQUIRED"));
      return;
    }
    if (!isUserRole(authenticatedUser.role) || !allowed.has(authenticatedUser.role)) {
      next(new AppError("You do not have permission to access this resource.", 403, "FORBIDDEN"));
      return;
    }
    next();
  };
}
