import type { PrismaClient } from "@prisma/client";
import { getPrismaClient } from "../../lib/prisma.js";
import { AppError } from "../../shared/errors/app-error.js";
import { hashPassword } from "./password.js";
import type { RegisterCustomerInput } from "./registration.schema.js";

type RegistrationPrisma = Pick<PrismaClient, "user" | "$transaction">;

export interface AuthServiceDependencies {
  getPrismaClient: () => RegistrationPrisma;
  hashPassword: (password: string) => Promise<string>;
}

export interface RegisteredCustomer {
  id: string;
  name: string;
  email: string;
  role: "CUSTOMER";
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
  };
}

const authService = createAuthService({
  getPrismaClient,
  hashPassword,
});

export const registerCustomer = authService.registerCustomer;
