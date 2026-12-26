import { z } from "zod";

export const apiErrorDetailSchema = z
  .object({
    field: z.string().optional(),
    code: z.string().optional(),
    message: z.string(),
  })
  .strict();

export const jsonValueSchema = z.union([
  z.string(),
  z.number(),
  z.boolean(),
  z.null(),
  z.array(z.unknown()),
  z.record(z.string(), z.unknown()),
]);

export const apiSuccessEnvelopeSchema = z
  .object({
    success: z.literal(true),
    message: z.string(),
    data: jsonValueSchema,
  })
  .strict();

export function apiSuccessEnvelopeWithData<T extends z.ZodTypeAny>(dataSchema: T) {
  return z
    .object({
      success: z.literal(true),
      message: z.string(),
      data: dataSchema,
    })
    .strict();
}

export const apiErrorEnvelopeSchema = z
  .object({
    success: z.literal(false),
    message: z.string(),
    errors: z.array(apiErrorDetailSchema),
  })
  .strict();

export const paginationSchema = z
  .object({
    page: z.number().int().min(1),
    pageSize: z.number().int().min(1),
    totalItems: z.number().int().min(0),
    totalPages: z.number().int().min(0),
  })
  .strict();

export const paginatedDataSchema = z
  .object({
    items: z.array(z.unknown()),
    pagination: paginationSchema,
  })
  .strict();

export const uuidSchema = z.string().uuid();

export const dateTimeSchema = z.string().datetime({ offset: true });

export const applicationRoleSchema = z
  .enum(["CUSTOMER", "TECHNICIAN", "ADMIN"])
  .describe(
    "Application role loaded from the authenticated user's database record. Roles are authorization metadata, not credentials.",
  );

// Query parameters arrive as strings over HTTP even when Zod coerces them to numbers.
export const publicPaginationQuerySchema = z
  .object({
    page: z
      .string()
      .regex(/^[1-9]\d*$/)
      .optional(),
    pageSize: z
      .string()
      .regex(/^(?:[1-9]|[1-9]\d|100)$/)
      .optional(),
  })
  .strict();
