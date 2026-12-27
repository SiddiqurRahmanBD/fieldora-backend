import { Prisma, type PrismaClient, type UserStatus } from "@prisma/client";
import type { z } from "zod";
import { getPrismaClient } from "../../lib/prisma.js";
import { AppError } from "../../shared/errors/app-error.js";
import {
  type AuditContext,
  type AuditLogClient,
  type AuditLogWriter,
  auditService,
} from "../audit/audit.service.js";
import { hashPassword, verifyPassword } from "../auth/password.js";
import type {
  adminUsersQuerySchema,
  changePasswordSchema,
  createTechnicianSchema,
  customerProfileUpdateSchema,
  technicianProfileUpdateSchema,
  userProfileUpdateSchema,
} from "./user.schemas.js";

type UsersPrisma = Pick<
  PrismaClient,
  "user" | "customerProfile" | "technicianProfile" | "refreshToken" | "$transaction"
> &
  AuditLogClient;
type UserUpdate = z.output<typeof userProfileUpdateSchema>;
type CustomerUpdate = z.output<typeof customerProfileUpdateSchema>;
type TechnicianUpdate = z.output<typeof technicianProfileUpdateSchema>;
type PasswordChange = z.output<typeof changePasswordSchema>;
type AdminQuery = z.output<typeof adminUsersQuerySchema>;
type AdminTechnicianRate = z.output<typeof import("./user.schemas.js").adminTechnicianRateSchema>;
type CreateTechnician = z.output<typeof createTechnicianSchema>;

export interface UserServiceDependencies {
  getPrismaClient: () => UsersPrisma;
  hashPassword: (password: string) => Promise<string>;
  verifyPassword: (hash: string, password: string) => Promise<boolean>;
  auditLogger?: AuditLogWriter;
}

const safeUserSelect = {
  id: true,
  email: true,
  emailVerified: true,
  firstName: true,
  lastName: true,
  phone: true,
  role: true,
  status: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.UserSelect;

const createdTechnicianUserSelect = {
  id: true,
  email: true,
  emailVerified: true,
  firstName: true,
  lastName: true,
  phone: true,
  role: true,
  status: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.UserSelect;

const createdTechnicianProfileSelect = {
  id: true,
  bio: true,
  experienceYears: true,
  hourlyRate: true,
  serviceArea: true,
  isAvailable: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.TechnicianProfileSelect;

function emailAlreadyExists(): AppError {
  return new AppError("An account with this email already exists.", 409, "EMAIL_ALREADY_EXISTS");
}

function isPrismaUniqueConstraintError(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === "P2002";
}

function missingUser(): AppError {
  return new AppError("User was not found.", 404, "USER_NOT_FOUND");
}

export function createUserService(dependencies: UserServiceDependencies) {
  const auditLogger = dependencies.auditLogger ?? auditService;
  return {
    async createTechnician(input: CreateTechnician, auditContext?: AuditContext) {
      const prisma = dependencies.getPrismaClient();
      const existingUser = await prisma.user.findFirst({
        where: { email: { equals: input.email, mode: "insensitive" } },
        select: { id: true },
      });
      if (existingUser) throw emailAlreadyExists();

      const passwordHash = await dependencies.hashPassword(input.password);
      try {
        const created = await prisma.$transaction(async (transaction) => {
          const user = await transaction.user.create({
            data: {
              email: input.email,
              passwordHash,
              firstName: input.firstName,
              lastName: input.lastName,
              ...(input.phone === undefined ? {} : { phone: input.phone }),
              role: "TECHNICIAN",
            },
            select: createdTechnicianUserSelect,
          });

          const technicianProfile = await transaction.technicianProfile.create({
            data: {
              userId: user.id,
              ...(input.bio === undefined ? {} : { bio: input.bio }),
              ...(input.experienceYears === undefined
                ? {}
                : { experienceYears: input.experienceYears }),
              ...(input.hourlyRate === undefined ? {} : { hourlyRate: input.hourlyRate }),
              ...(input.serviceArea === undefined
                ? {}
                : {
                    serviceArea:
                      input.serviceArea === null
                        ? Prisma.DbNull
                        : (input.serviceArea as Prisma.InputJsonValue),
                  }),
            },
            select: createdTechnicianProfileSelect,
          });

          return { ...user, technicianProfile };
        });
        await auditLogger.log(
          {
            actorId: auditContext?.actorId ?? null,
            action: "TECHNICIAN_CREATED",
            entityType: "User",
            entityId: created.id,
            metadata: {
              role: created.role,
              status: created.status,
              technicianProfileId: created.technicianProfile.id,
            },
            requestId: auditContext?.requestId ?? null,
            ipAddress: auditContext?.ipAddress ?? null,
          },
          prisma,
        );
        return created;
      } catch (error) {
        if (isPrismaUniqueConstraintError(error)) throw emailAlreadyExists();
        throw error;
      }
    },
    async getMe(userId: string) {
      const user = await dependencies.getPrismaClient().user.findUnique({
        where: { id: userId, deletedAt: null },
        select: safeUserSelect,
      });
      if (!user) throw missingUser();
      return user;
    },
    async updateMe(userId: string, input: UserUpdate) {
      const data: Prisma.UserUpdateInput = {
        ...(input.firstName === undefined ? {} : { firstName: input.firstName }),
        ...(input.lastName === undefined ? {} : { lastName: input.lastName }),
        ...(input.phone === undefined ? {} : { phone: input.phone }),
      };
      return dependencies.getPrismaClient().user.update({
        where: { id: userId, deletedAt: null },
        data,
        select: safeUserSelect,
      });
    },
    async getCustomerProfile(userId: string) {
      const profile = await dependencies.getPrismaClient().customerProfile.findUnique({
        where: { userId },
        select: { id: true, phone: true, profileImage: true, createdAt: true, updatedAt: true },
      });
      if (!profile) throw new AppError("Customer profile was not found.", 404, "PROFILE_NOT_FOUND");
      return profile;
    },
    async updateCustomerProfile(userId: string, input: CustomerUpdate) {
      const data: Prisma.CustomerProfileUpdateManyMutationInput = {
        ...(input.phone === undefined ? {} : { phone: input.phone }),
        ...(input.profileImage === undefined ? {} : { profileImage: input.profileImage }),
      };
      const profile = await dependencies.getPrismaClient().customerProfile.updateMany({
        where: { userId },
        data,
      });
      if (profile.count !== 1) {
        throw new AppError("Customer profile was not found.", 404, "PROFILE_NOT_FOUND");
      }
      return this.getCustomerProfile(userId);
    },
    async getTechnicianProfile(userId: string) {
      const profile = await dependencies.getPrismaClient().technicianProfile.findUnique({
        where: { userId, deletedAt: null },
        select: {
          id: true,
          bio: true,
          experienceYears: true,
          hourlyRate: true,
          serviceArea: true,
          isAvailable: true,
          createdAt: true,
          updatedAt: true,
        },
      });
      if (!profile)
        throw new AppError("Technician profile was not found.", 404, "PROFILE_NOT_FOUND");
      return profile;
    },
    async updateTechnicianProfile(userId: string, input: TechnicianUpdate) {
      const data: Prisma.TechnicianProfileUpdateManyMutationInput = {
        ...(input.bio === undefined ? {} : { bio: input.bio }),
        ...(input.experienceYears === undefined ? {} : { experienceYears: input.experienceYears }),
        ...(input.serviceArea === undefined
          ? {}
          : {
              serviceArea:
                input.serviceArea === null
                  ? Prisma.DbNull
                  : (input.serviceArea as Prisma.InputJsonValue),
            }),
        ...(input.isAvailable === undefined ? {} : { isAvailable: input.isAvailable }),
      };
      const result = await dependencies.getPrismaClient().technicianProfile.updateMany({
        where: { userId, deletedAt: null },
        data,
      });
      if (result.count !== 1) {
        throw new AppError("Technician profile was not found.", 404, "PROFILE_NOT_FOUND");
      }
      return this.getTechnicianProfile(userId);
    },
    async changePassword(userId: string, input: PasswordChange) {
      const prisma = dependencies.getPrismaClient();
      const user = await prisma.user.findUnique({
        where: { id: userId },
        select: { id: true, passwordHash: true, status: true, deletedAt: true },
      });
      if (!user || user.status !== "ACTIVE" || user.deletedAt !== null) {
        throw new AppError("Password could not be changed.", 401, "INVALID_CREDENTIALS");
      }
      if (!(await dependencies.verifyPassword(user.passwordHash, input.currentPassword))) {
        throw new AppError("Password could not be changed.", 401, "INVALID_CREDENTIALS");
      }
      const nextHash = await dependencies.hashPassword(input.newPassword);
      const now = new Date();
      await prisma.$transaction(async (transaction) => {
        const result = await transaction.user.updateMany({
          where: {
            id: user.id,
            passwordHash: user.passwordHash,
            status: "ACTIVE",
            deletedAt: null,
          },
          data: { passwordHash: nextHash },
        });
        if (result.count !== 1) {
          throw new AppError("Password could not be changed.", 401, "INVALID_CREDENTIALS");
        }
        await transaction.refreshToken.updateMany({
          where: { userId: user.id, revokedAt: null },
          data: { revokedAt: now },
        });
      });
    },
    async listUsers(query: AdminQuery) {
      const where: Prisma.UserWhereInput = {
        deletedAt: null,
        ...(query.role ? { role: query.role } : {}),
        ...(query.status ? { status: query.status } : {}),
      };
      const prisma = dependencies.getPrismaClient();
      const [items, totalItems] = await Promise.all([
        prisma.user.findMany({
          where,
          select: safeUserSelect,
          orderBy: [{ createdAt: "desc" }, { id: "asc" }],
          skip: (query.page - 1) * query.pageSize,
          take: query.pageSize,
        }),
        prisma.user.count({ where }),
      ]);
      return { items, page: query.page, pageSize: query.pageSize, totalItems };
    },
    async getUser(userId: string) {
      const user = await dependencies.getPrismaClient().user.findUnique({
        where: { id: userId, deletedAt: null },
        select: safeUserSelect,
      });
      if (!user) throw missingUser();
      return user;
    },
    async updateUserStatus(userId: string, status: UserStatus, auditContext?: AuditContext) {
      const prisma = dependencies.getPrismaClient();
      for (let attempt = 0; attempt < 3; attempt += 1) {
        try {
          const previous = await prisma.$transaction(
            async (transaction) => {
              const target = await transaction.user.findFirst({
                where: { id: userId, deletedAt: null },
                select: { id: true, role: true, status: true },
              });
              if (!target) throw missingUser();

              if (target.role === "ADMIN" && target.status === "ACTIVE" && status !== "ACTIVE") {
                const activeAdminCount = await transaction.user.count({
                  where: { role: "ADMIN", status: "ACTIVE", deletedAt: null },
                });
                if (activeAdminCount <= 1) {
                  throw new AppError(
                    "The last active administrator cannot be deactivated.",
                    409,
                    "LAST_ACTIVE_ADMIN",
                  );
                }
              }

              const result = await transaction.user.updateMany({
                where: {
                  id: target.id,
                  role: target.role,
                  status: target.status,
                  deletedAt: null,
                },
                data: { status },
              });
              if (result.count !== 1) {
                throw new AppError(
                  "The user status changed concurrently. Try again.",
                  409,
                  "USER_STATUS_CONFLICT",
                );
              }
              return target;
            },
            { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
          );
          const updated = await this.getUser(userId);
          await auditLogger.log(
            {
              actorId: auditContext?.actorId ?? null,
              action: "USER_STATUS_UPDATED",
              entityType: "User",
              entityId: updated.id,
              metadata: {
                role: previous.role,
                previousStatus: previous.status,
                newStatus: status,
              },
              requestId: auditContext?.requestId ?? null,
              ipAddress: auditContext?.ipAddress ?? null,
            },
            prisma,
          );
          return updated;
        } catch (error) {
          if (!isSerializationConflict(error)) throw error;
          if (attempt === 2) {
            throw new AppError(
              "The user status changed concurrently. Try again.",
              409,
              "USER_STATUS_CONFLICT",
            );
          }
        }
      }
      throw new AppError("The user status could not be updated.", 409, "USER_STATUS_CONFLICT");
    },
    async updateTechnicianHourlyRate(
      userId: string,
      input: AdminTechnicianRate,
      auditContext?: AuditContext,
    ) {
      const prisma = dependencies.getPrismaClient();
      const technician = await prisma.technicianProfile.updateMany({
        where: {
          userId,
          deletedAt: null,
          user: { is: { role: "TECHNICIAN", deletedAt: null } },
        },
        data: { hourlyRate: input.hourlyRate },
      });
      if (technician.count !== 1) {
        throw new AppError("Technician profile was not found.", 404, "PROFILE_NOT_FOUND");
      }
      const profile = await this.getTechnicianProfile(userId);
      await auditLogger.log(
        {
          actorId: auditContext?.actorId ?? null,
          action: "TECHNICIAN_RATE_UPDATED",
          entityType: "TechnicianProfile",
          entityId: profile.id,
          metadata: {
            userId,
            hourlyRate: profile.hourlyRate.toFixed(2),
          },
          requestId: auditContext?.requestId ?? null,
          ipAddress: auditContext?.ipAddress ?? null,
        },
        prisma,
      );
      return profile;
    },
  };
}

export const userService = createUserService({
  getPrismaClient,
  hashPassword,
  verifyPassword,
});

function isSerializationConflict(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === "P2034";
}
