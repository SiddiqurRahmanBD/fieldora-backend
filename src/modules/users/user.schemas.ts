import { UserRole, UserStatus } from "@prisma/client";
import { z } from "zod";
import { normalizedEmailSchema, passwordSchema } from "../auth/registration.schema.js";

const phoneSchema = z.string().trim().min(1).max(32).nullable();

export const userProfileUpdateSchema = z
  .object({
    firstName: z.string().trim().min(1).max(100).optional(),
    lastName: z.string().trim().min(1).max(100).optional(),
    phone: phoneSchema.optional(),
  })
  .strict()
  .refine((data) => Object.keys(data).length > 0, "At least one profile field is required.");

export const customerProfileUpdateSchema = z
  .object({
    phone: phoneSchema.optional(),
    profileImage: z.string().trim().url().max(512).nullable().optional(),
  })
  .strict()
  .refine((data) => Object.keys(data).length > 0, "At least one profile field is required.");

export const technicianProfileUpdateSchema = z
  .object({
    bio: z.string().trim().max(10_000).nullable().optional(),
    experienceYears: z.number().int().min(0).max(80).optional(),
    serviceArea: z.record(z.string(), z.unknown()).nullable().optional(),
    isAvailable: z.boolean().optional(),
  })
  .strict()
  .refine((data) => Object.keys(data).length > 0, "At least one profile field is required.");

export const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1).max(128),
    newPassword: z
      .string()
      .min(12)
      .max(128)
      .refine((value) => /[a-z]/.test(value), "Password must contain a lowercase letter.")
      .refine((value) => /[A-Z]/.test(value), "Password must contain an uppercase letter.")
      .refine((value) => /\d/.test(value), "Password must contain a number.")
      .refine((value) => /[^A-Za-z0-9]/.test(value), "Password must contain a special character."),
  })
  .strict()
  .refine((data) => data.currentPassword !== data.newPassword, {
    path: ["newPassword"],
    message: "New password must differ from the current password.",
  });

export const adminUsersQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).default(1),
    pageSize: z.coerce.number().int().min(1).max(100).default(20),
    role: z.nativeEnum(UserRole).optional(),
    status: z.nativeEnum(UserStatus).optional(),
  })
  .strict();

export const userIdParamsSchema = z.object({ userId: z.string().uuid() }).strict();

export const updateUserStatusSchema = z.object({ status: z.nativeEnum(UserStatus) }).strict();

export const adminTechnicianRateSchema = z
  .object({ hourlyRate: z.number().finite().min(0).max(1_000_000) })
  .strict();

export const createTechnicianSchema = z
  .object({
    firstName: z.string().trim().min(1).max(100),
    lastName: z.string().trim().min(1).max(100),
    email: normalizedEmailSchema,
    password: passwordSchema,
    phone: phoneSchema.optional(),
    bio: z.string().trim().max(10_000).nullable().optional(),
    experienceYears: z.number().int().min(0).max(80).optional(),
    hourlyRate: adminTechnicianRateSchema.shape.hourlyRate.optional(),
    serviceArea: z.record(z.string(), z.unknown()).nullable().optional(),
  })
  .strict();
