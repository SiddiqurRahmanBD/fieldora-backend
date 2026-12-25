import { InvoiceStatus } from "@prisma/client";
import { z } from "zod";

const uuidSchema = z.string().uuid();
const pageSchema = z.coerce.number().int().min(1).default(1);
const pageSizeSchema = z.coerce.number().int().min(1).max(100).default(20);
const moneySchema = z
  .string()
  .regex(
    /^(?:0|[1-9]\d{0,9})(?:\.\d{1,2})?$/,
    "Use a non-negative amount with at most two decimal places.",
  );
const quantitySchema = z
  .string()
  .regex(/^(?:0|[1-9]\d{0,6})(?:\.\d{1,3})?$/, "Use a quantity with at most three decimal places.");

export const workOrderInvoiceParamsSchema = z.object({ workOrderId: uuidSchema }).strict();
export const invoiceIdParamsSchema = z.object({ invoiceId: uuidSchema }).strict();

export const invoiceLineInputSchema = z
  .object({
    description: z.string().trim().min(1).max(255),
    quantity: quantitySchema,
    unitPrice: moneySchema,
  })
  .strict();

export const generateInvoiceSchema = z
  .object({
    additionalLines: z.array(invoiceLineInputSchema).max(100).default([]),
    tax: moneySchema.default("0.00"),
    discountAmount: moneySchema.default("0.00"),
    dueAt: z.string().datetime({ offset: true }).optional(),
  })
  .strict();

export const updateDraftInvoiceSchema = z
  .object({
    lines: z.array(invoiceLineInputSchema).min(1).max(100).optional(),
    tax: moneySchema.optional(),
    discountAmount: moneySchema.optional(),
    dueAt: z.string().datetime({ offset: true }).nullable().optional(),
  })
  .strict()
  .refine(
    (input) => Object.keys(input).length > 0,
    "At least one draft invoice field is required.",
  );

export const emptyInvoiceBodySchema = z.object({}).strict().optional().default({});

export const adminInvoiceListQuerySchema = z
  .object({
    page: pageSchema,
    pageSize: pageSizeSchema,
    status: z.nativeEnum(InvoiceStatus).optional(),
    customerProfileId: uuidSchema.optional(),
    search: z.string().trim().min(1).max(40).optional(),
    sortBy: z.enum(["createdAt", "issuedAt", "dueAt", "total"]).default("createdAt"),
    sortOrder: z.enum(["asc", "desc"]).default("desc"),
  })
  .strict();

export const customerInvoiceListQuerySchema = z
  .object({
    page: pageSchema,
    pageSize: pageSizeSchema,
    status: z.nativeEnum(InvoiceStatus).optional(),
    sortBy: z.enum(["createdAt", "issuedAt", "dueAt"]).default("createdAt"),
    sortOrder: z.enum(["asc", "desc"]).default("desc"),
  })
  .strict();
