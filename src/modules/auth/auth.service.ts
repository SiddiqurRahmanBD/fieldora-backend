import type { PrismaClient, UserRole } from "@prisma/client";
import { getPrismaClient } from "../../lib/prisma.js";
import { AppError } from "../../shared/errors/app-error.js";
import { generateToken, hashRefreshToken, verifyToken } from "./jwt.js";
import type { LoginInput } from "./login.schema.js";
import { hashPassword, verifyPassword } from "./password.js";
import type { RegisterCustomerInput } from "./registration.schema.js";

type AuthPrisma = Pick<PrismaClient, "user" | "refreshToken" | "$transaction">;

export interface AuthServiceDependencies {
  getPrismaClient: () => AuthPrisma;
  hashPassword: (password: string) => Promise<string>;
  verifyPassword: (passwordHash: string, password: string) => Promise<boolean>;
}

export interface RegisteredCustomer {
  id: string;
  name: string;
  email: string;
  role: "CUSTOMER";
}

export interface AuthenticatedUser {
  id: string;
  name: string;
  email: string;
  role: UserRole;
}

export interface LoginResult {
  user: AuthenticatedUser;
  accessToken: string;
  refreshToken: string;
}

export interface RefreshedSession {
  accessToken: string;
  refreshToken: string;
}

function isPrismaUniqueConstraintError(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === "P2002";
}

function duplicateEmailError(): AppError {
  return new AppError("An account with this email already exists.", 409, "EMAIL_ALREADY_EXISTS");
}

export function createAuthService(dependencies: AuthServiceDependencies) {
  return {
    async registerCustomer(input: RegisterCustomerInput): Promise<RegisteredCustomer> {
      const prisma = dependencies.getPrismaClient();
      const existingUser = await prisma.user.findFirst({
        where: { email: { equals: input.email, mode: "insensitive" } },
        select: { id: true },
      });

      if (existingUser) {
        throw duplicateEmailError();
      }

      const passwordHash = await dependencies.hashPassword(input.password);

      try {
        const user = await prisma.$transaction(async (transaction) => {
          const createdUser = await transaction.user.create({
            data: {
              email: input.email,
              passwordHash,
              firstName: input.firstName,
              lastName: input.lastName,
              role: "CUSTOMER",
            },
            select: {
              id: true,
              email: true,
              firstName: true,
              lastName: true,
            },
          });

          await transaction.customerProfile.create({
            data: { userId: createdUser.id },
            select: { id: true },
          });

          return createdUser;
        });

        return {
          id: user.id,
          name: `${user.firstName} ${user.lastName}`.trim(),
          email: user.email,
          role: "CUSTOMER",
        };
      } catch (error) {
        if (isPrismaUniqueConstraintError(error)) {
          throw duplicateEmailError();
        }
        throw error;
      }
    },
    async login(input: LoginInput): Promise<LoginResult> {
      const prisma = dependencies.getPrismaClient();
      const user = await prisma.user.findFirst({
        where: { email: { equals: input.email, mode: "insensitive" } },
        select: {
          id: true,
          email: true,
          passwordHash: true,
          firstName: true,
          lastName: true,
          role: true,
          status: true,
          deletedAt: true,
        },
      });

      if (!user || user.status !== "ACTIVE" || user.deletedAt !== null) {
        throw invalidCredentialsError();
      }

      const passwordMatches = await dependencies.verifyPassword(user.passwordHash, input.password);
      if (!passwordMatches) {
        throw invalidCredentialsError();
      }

      const safeUser: AuthenticatedUser = {
        id: user.id,
        name: `${user.firstName} ${user.lastName}`.trim(),
        email: user.email,
        role: user.role,
      };
      const [access, refresh] = await Promise.all([
        generateToken(user.id, "access"),
        generateToken(user.id, "refresh"),
      ]);
      await prisma.refreshToken.create({
        data: {
          userId: user.id,
          tokenHash: hashRefreshToken(refresh.token),
          expiresAt: new Date(refresh.expiresAt * 1000),
        },
        select: { id: true },
      });
      return { user: safeUser, accessToken: access.token, refreshToken: refresh.token };
    },
    async refresh(rawToken: string): Promise<RefreshedSession> {
      const claims = await verifyToken(rawToken, "refresh").catch(() => {
        throw invalidRefreshTokenError();
      });
      const prisma = dependencies.getPrismaClient();
      const tokenHash = hashRefreshToken(rawToken);
      const storedToken = await prisma.refreshToken.findUnique({
        where: { tokenHash },
        select: { id: true, userId: true, expiresAt: true, revokedAt: true },
      });
      const now = new Date();
      if (
        !storedToken ||
        storedToken.userId !== claims.subject ||
        storedToken.revokedAt ||
        storedToken.expiresAt <= now
      ) {
        throw invalidRefreshTokenError();
      }
      const activeUser = await prisma.user.findUnique({
        where: { id: claims.subject },
        select: { id: true, status: true, deletedAt: true },
      });
      if (!activeUser || activeUser.status !== "ACTIVE" || activeUser.deletedAt !== null) {
        throw invalidRefreshTokenError();
      }

      const [access, replacement] = await Promise.all([
        generateToken(claims.subject, "access"),
        generateToken(claims.subject, "refresh"),
      ]);
      await prisma.$transaction(async (transaction) => {
        const revokeResult = await transaction.refreshToken.updateMany({
          where: { id: storedToken.id, revokedAt: null, expiresAt: { gt: now } },
          data: { revokedAt: now },
        });
        if (revokeResult.count !== 1) throw invalidRefreshTokenError();
        await transaction.refreshToken.create({
          data: {
            userId: claims.subject,
            tokenHash: hashRefreshToken(replacement.token),
            expiresAt: new Date(replacement.expiresAt * 1000),
          },
          select: { id: true },
        });
      });
      return { accessToken: access.token, refreshToken: replacement.token };
    },
    async logout(rawToken: string | undefined): Promise<void> {
      if (!rawToken) return;
      await dependencies.getPrismaClient().refreshToken.updateMany({
        where: { tokenHash: hashRefreshToken(rawToken), revokedAt: null },
        data: { revokedAt: new Date() },
      });
    },
  };
}

function invalidCredentialsError(): AppError {
  return new AppError("Invalid email or password.", 401, "INVALID_CREDENTIALS");
}

function invalidRefreshTokenError(): AppError {
  return new AppError("Refresh token is invalid or expired.", 401, "INVALID_REFRESH_TOKEN");
}

const authService = createAuthService({
  getPrismaClient,
  hashPassword,
  verifyPassword,
});

export const registerCustomer = authService.registerCustomer;
export const login = authService.login;
export const refreshSession = authService.refresh;
export const logout = authService.logout;
