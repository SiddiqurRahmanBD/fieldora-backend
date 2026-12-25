import { z } from "zod";

const slugSchema = z
  .string()
  .trim()
  .min(1)
  .max(180)
  .regex(
    /^[a-z0-9]+(?:-[a-z0-9]+)*$/,
    "Slug must contain lowercase letters, numbers, and hyphens.",
  );

const categorySlugSchema = slugSchema.max(140);
const priceSchema = z
  .string()
  .regex(
    /^(?:0|[1-9]\d{0,9})(?:\.\d{1,2})?$/,
    "Price must be a non-negative decimal with up to 2 places.",
  );
const nameSchema = (max: number) => z.string().trim().min(1).max(max);
const pageSchema = z.coerce.number().int().min(1).default(1);
const pageSizeSchema = z.coerce.number().int().min(1).max(100).default(20);

export const categoryIdParamsSchema = z.object({ categoryId: z.string().uuid() }).strict();
export const serviceIdParamsSchema = z.object({ serviceId: z.string().uuid() }).strict();

export const createCategorySchema = z
  .object({
    name: nameSchema(120),
    slug: categorySlugSchema.optional(),
    description: z.string().trim().max(10_000).nullable().optional(),
    isActive: z.boolean().optional(),
  })
  .strict();

export const updateCategorySchema = z
  .object({
    name: nameSchema(120).optional(),
    slug: categorySlugSchema.optional(),
    description: z.string().trim().max(10_000).nullable().optional(),
    isActive: z.boolean().optional(),
  })
  .strict()
  .refine((data) => Object.keys(data).length > 0, "At least one category field is required.");

export const adminCategoryListQuerySchema = z
  .object({
    page: pageSchema,
    pageSize: pageSizeSchema,
    search: z.string().trim().max(120).optional(),
    isActive: z
      .enum(["true", "false"])
      .transform((value) => value === "true")
      .optional(),
    sortBy: z.enum(["name", "createdAt"]).default("name"),
    sortOrder: z.enum(["asc", "desc"]).default("asc"),
  })
  .strict();

export const createServiceSchema = z
  .object({
    categoryId: z.string().uuid(),
    name: nameSchema(160),
    slug: slugSchema.optional(),
    description: z.string().trim().max(10_000).nullable().optional(),
    basePrice: priceSchema,
    currency: z
      .string()
      .trim()
      .regex(/^[A-Z]{3}$/)
      .default("USD"),
    estimatedDurationMinutes: z.number().int().min(1).max(10_080),
    isActive: z.boolean().optional(),
  })
  .strict();

export const updateServiceSchema = z
  .object({
    categoryId: z.string().uuid().optional(),
    name: nameSchema(160).optional(),
    slug: slugSchema.optional(),
    description: z.string().trim().max(10_000).nullable().optional(),
    basePrice: priceSchema.optional(),
    currency: z
      .string()
      .trim()
      .regex(/^[A-Z]{3}$/)
      .optional(),
    estimatedDurationMinutes: z.number().int().min(1).max(10_080).optional(),
    isActive: z.boolean().optional(),
  })
  .strict()
  .refine((data) => Object.keys(data).length > 0, "At least one service field is required.");

export const updateServiceStatusSchema = z.object({ isActive: z.boolean() }).strict();

export const adminServiceListQuerySchema = z
  .object({
    page: pageSchema,
    pageSize: pageSizeSchema,
    categoryId: z.string().uuid().optional(),
    isActive: z
      .enum(["true", "false"])
      .transform((value) => value === "true")
      .optional(),
    search: z.string().trim().max(160).optional(),
    sortBy: z.enum(["name", "price", "createdAt"]).default("name"),
    sortOrder: z.enum(["asc", "desc"]).default("asc"),
  })
  .strict();

export const discoveryCategoryQuerySchema = z
  .object({
    page: pageSchema,
    pageSize: pageSizeSchema,
    search: z.string().trim().max(120).optional(),
    sortBy: z.enum(["name", "createdAt"]).default("name"),
    sortOrder: z.enum(["asc", "desc"]).default("asc"),
  })
  .strict();

export const discoveryServiceQuerySchema = z
  .object({
    page: pageSchema,
    pageSize: pageSizeSchema,
    categoryId: z.string().uuid().optional(),
    search: z.string().trim().max(160).optional(),
    sortBy: z.enum(["name", "price", "createdAt"]).default("name"),
    sortOrder: z.enum(["asc", "desc"]).default("asc"),
  })
  .strict();
