import { WorkOrderStatus } from "@prisma/client";
import { z } from "zod";

const uuidSchema = z.string().uuid();
const pageSchema = z.coerce.number().int().min(1).default(1);
const pageSizeSchema = z.coerce.number().int().min(1).max(100).default(20);

export const workOrderIdParamsSchema = z.object({ workOrderId: uuidSchema }).strict();
export const workOrderAttachmentParamsSchema = z
  .object({ workOrderId: uuidSchema, attachmentId: uuidSchema })
  .strict();

export const technicianWorkOrderQuerySchema = z
  .object({
    page: pageSchema,
    pageSize: pageSizeSchema,
    status: z.nativeEnum(WorkOrderStatus).optional(),
  })
  .strict();

export const adminWorkOrderExecutionQuerySchema = z
  .object({
    page: pageSchema,
    pageSize: pageSizeSchema,
    status: z.nativeEnum(WorkOrderStatus).optional(),
    search: z.string().trim().min(1).max(40).optional(),
    sortOrder: z.enum(["asc", "desc"]).default("desc"),
  })
  .strict();

export const emptyWorkExecutionBodySchema = z.object({}).strict().optional().default({});

export const workProgressSchema = z
  .object({
    progress: z.number().int().min(0).max(99),
    note: z.string().trim().max(2_000).optional(),
  })
  .strict();

const scalarJsonValueSchema = z.union([
  z.string().max(5_000),
  z.number().finite(),
  z.boolean(),
  z.null(),
]);

export const serviceReportSchema = z
  .object({
    summary: z.string().trim().min(1).max(10_000),
    findings: z.record(z.string().min(1).max(100), scalarJsonValueSchema).optional(),
    recommendations: z.string().trim().max(5_000).nullable().optional(),
    materialsUsed: z
      .array(
        z
          .object({
            name: z.string().trim().min(1).max(200),
            quantity: z.string().trim().max(100).optional(),
          })
          .strict(),
      )
      .max(200)
      .optional(),
  })
  .strict();
