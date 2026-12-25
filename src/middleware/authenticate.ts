import type { PrismaClient, UserRole, UserStatus } from "@prisma/client";
import type { RequestHandler } from "express";
import { getPrismaClient } from "../lib/prisma.js";
import { verifyToken } from "../modules/auth/jwt.js";
import { AppError } from "../shared/errors/app-error.js";

type AuthenticationPrisma = Pick<PrismaClient, "user">;
interface AuthenticationUser {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  role: UserRole;
  status: UserStatus;
  deletedAt: Date | null;
}

export function createAuthenticationMiddleware(
  getPrismaClient: () => AuthenticationPrisma = getPrismaClientDefault,
): RequestHandler {
  return async (request, _response, next) => {
    const authorization = request.get("authorization");
    if (!authorization) {
      next(new AppError("Authentication is required.", 401, "AUTHENTICATION_REQUIRED"));
      return;
    }

    const match = /^Bearer ([A-Za-z0-9._~-]+)$/.exec(authorization);
    if (!match?.[1]) {
      next(
        new AppError(
          "Authorization header must contain a Bearer token.",
          401,
          "INVALID_AUTHORIZATION_HEADER",
        ),
      );
      return;
    }

    let claims: Awaited<ReturnType<typeof verifyToken>>;
    try {
      claims = await verifyToken(match[1], "access");
    } catch {
      next(new AppError("Access token is invalid or expired.", 401, "INVALID_ACCESS_TOKEN"));
      return;
    }

    let user: AuthenticationUser | null;
    try {
      user = await getPrismaClient().user.findUnique({
        where: { id: claims.subject },
        select: {
          id: true,
          email: true,
          firstName: true,
          lastName: true,
          role: true,
          status: true,
          deletedAt: true,
        },
      });
    } catch (error) {
      next(error);
      return;
    }

    if (!user || user.status !== "ACTIVE" || user.deletedAt !== null) {
      next(
        new AppError("This account cannot access the requested resource.", 401, "ACCOUNT_INACTIVE"),
      );
      return;
    }
    request.authenticatedUser = {
      id: user.id,
      email: user.email,
      firstName: user.firstName,
      lastName: user.lastName,
      role: user.role,
    };
    next();
  };
}

function getPrismaClientDefault(): AuthenticationPrisma {
  return getPrismaClient();
}

export const authenticate: RequestHandler = createAuthenticationMiddleware();
