import type { PrismaClient, UserRole } from "@prisma/client";
import { getPrismaClient } from "../../lib/prisma.js";
import { AppError } from "../../shared/errors/app-error.js";
import type { LoginInput } from "./login.schema.js";
import { hashPassword, verifyPassword } from "./password.js";
import type { RegisterCustomerInput } from "./registration.schema.js";

type RegistrationPrisma = Pick<PrismaClient, "user" | "$transaction">;

export interface AuthServiceDependencies {
  getPrismaClient: () => RegistrationPrisma;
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
    async login(input: LoginInput): Promise<AuthenticatedUser> {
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

      return {
        id: user.id,
        name: `${user.firstName} ${user.lastName}`.trim(),
        email: user.email,
        role: user.role,
      };
    },
  };
}

function invalidCredentialsError(): AppError {
  return new AppError("Invalid email or password.", 401, "INVALID_CREDENTIALS");
}

const authService = createAuthService({
  getPrismaClient,
  hashPassword,
  verifyPassword,
});

export const registerCustomer = authService.registerCustomer;
export const login = authService.login;
