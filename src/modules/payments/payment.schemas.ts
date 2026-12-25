import { PaymentStatus } from "@prisma/client";
import { z } from "zod";

const pageSchema = z.coerce.number().int().min(1).default(1);
const pageSizeSchema = z.coerce.number().int().min(1).max(100).default(20);
const uuidSchema = z.string().uuid();

export const paymentIdParamsSchema = z.object({ paymentId: uuidSchema }).strict();
export const checkoutParamsSchema = z.object({ invoiceId: uuidSchema }).strict();

export const adminPaymentListQuerySchema = z
  .object({
    page: pageSchema,
    pageSize: pageSizeSchema,
    status: z.nativeEnum(PaymentStatus).optional(),
    customerProfileId: uuidSchema.optional(),
    invoiceId: uuidSchema.optional(),
    sortBy: z.enum(["createdAt", "amount", "status"]).default("createdAt"),
    sortOrder: z.enum(["asc", "desc"]).default("desc"),
  })
  .strict();

export const customerPaymentListQuerySchema = z
  .object({
    page: pageSchema,
    pageSize: pageSizeSchema,
    status: z.nativeEnum(PaymentStatus).optional(),
    sortBy: z.enum(["createdAt", "amount", "status"]).default("createdAt"),
    sortOrder: z.enum(["asc", "desc"]).default("desc"),
  })
  .strict();
