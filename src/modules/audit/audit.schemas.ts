import { z } from "zod";

const uuidSchema = z.string().uuid();
const pageSchema = z.coerce.number().int().min(1).default(1);
const pageSizeSchema = z.coerce.number().int().min(1).max(100).default(20);

export const auditLogIdParamsSchema = z.object({ auditLogId: uuidSchema }).strict();

export const adminAuditLogListQuerySchema = z
  .object({
    page: pageSchema,
    pageSize: pageSizeSchema,
    actorId: uuidSchema.optional(),
    action: z.string().trim().min(1).max(120).optional(),
    entityType: z.string().trim().min(1).max(120).optional(),
    entityId: z.string().trim().min(1).max(64).optional(),
    startDate: z.string().datetime().optional(),
    endDate: z.string().datetime().optional(),
    sortBy: z.enum(["createdAt"]).default("createdAt"),
    sortOrder: z.enum(["asc", "desc"]).default("desc"),
  })
  .strict()
  .superRefine((query, context) => {
    if (
      query.startDate !== undefined &&
      query.endDate !== undefined &&
      new Date(query.startDate).getTime() > new Date(query.endDate).getTime()
    ) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["endDate"],
        message: "endDate must be on or after startDate.",
      });
    }
  });

export type AdminAuditLogListQuery = z.output<typeof adminAuditLogListQuerySchema>;
