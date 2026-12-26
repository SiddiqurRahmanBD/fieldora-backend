import { Prisma, type PrismaClient } from "@prisma/client";
import { AppError } from "../../shared/errors/app-error.js";
import { registerCustomerSchema } from "./registration.schema.js";

type AdminProvisioningPrisma = Pick<PrismaClient, "user" | "$transaction">;

export interface AdminProvisioningDependencies {
  getPrismaClient: () => AdminProvisioningPrisma;
  hashPassword: (password: string) => Promise<string>;
}

export interface ProvisionedAdmin {
  id: string;
  email: string;
  name: string;
  role: "ADMIN";
}

const safeAdminSelect = {
  id: true,
  email: true,
  firstName: true,
  lastName: true,
  role: true,
} satisfies Prisma.UserSelect;

function alreadyProvisioned(): AppError {
  return new AppError(
    "An administrator account already exists. Use the existing account recovery process.",
    409,
    "ADMIN_ALREADY_EXISTS",
  );
}

function emailConflict(): AppError {
  return new AppError(
    "An account with this email already exists. Use a different email address.",
    409,
    "EMAIL_ALREADY_EXISTS",
  );
}

function writeConflict(): AppError {
  return new AppError(
    "Administrator provisioning conflicted with another account change. Check whether an administrator now exists, then retry if appropriate.",
    409,
    "ADMIN_PROVISIONING_CONFLICT",
  );
}

function hasPrismaCode(error: unknown, code: string): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === code;
}

export function createAdminProvisioningService(dependencies: AdminProvisioningDependencies) {
  return {
    async provision(input: unknown): Promise<ProvisionedAdmin> {
      const parsed = registerCustomerSchema.safeParse(input);
      if (!parsed.success) {
        throw new AppError(
          "Admin name, email, or password is invalid. Follow the validation guidance and try again.",
          400,
          "INVALID_ADMIN_INPUT",
          parsed.error.issues.map((issue) => ({
            code: "INVALID_INPUT",
            message: issue.message,
            field: issue.path.join("."),
          })),
        );
      }

      const { firstName, lastName, email, password } = parsed.data;
      const passwordHash = await dependencies.hashPassword(password);
      const prisma = dependencies.getPrismaClient();

      for (let attempt = 0; attempt < 3; attempt += 1) {
        try {
          return await prisma.$transaction(
            async (transaction) => {
              const adminCount = await transaction.user.count({ where: { role: "ADMIN" } });
              if (adminCount > 0) throw alreadyProvisioned();

              const user = await transaction.user.create({
                data: {
                  email,
                  passwordHash,
                  firstName,
                  lastName,
                  role: "ADMIN",
                },
                select: safeAdminSelect,
              });

              return {
                id: user.id,
                email: user.email,
                name: `${user.firstName} ${user.lastName}`.trim(),
                role: "ADMIN",
              };
            },
            { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
          );
        } catch (error) {
          if (error instanceof AppError) throw error;
          if (hasPrismaCode(error, "P2002")) throw emailConflict();
          if (!hasPrismaCode(error, "P2034")) throw error;
          if (attempt === 2) throw writeConflict();
        }
      }

      throw writeConflict();
    },
  };
}
