import { z } from "zod";

const uuidSchema = z.string().uuid();
const pageSchema = z.coerce.number().int().min(1).default(1);
const pageSizeSchema = z.coerce.number().int().min(1).max(100).default(20);

const booleanQuerySchema = z.enum(["true", "false"]).transform((value) => value === "true");

export const notificationTypeSchema = z.enum([
  "REQUEST",
  "ASSIGNMENT",
  "APPOINTMENT",
  "WORK_ORDER",
  "INVOICE",
  "PAYMENT",
  "REVIEW",
  "SYSTEM",
]);

export const notificationIdParamsSchema = z.object({ notificationId: uuidSchema }).strict();

export const notificationListQuerySchema = z
  .object({
    page: pageSchema,
    pageSize: pageSizeSchema,
    type: notificationTypeSchema.optional(),
    isRead: booleanQuerySchema.optional(),
    sortBy: z.enum(["createdAt", "readAt"]).default("createdAt"),
    sortOrder: z.enum(["asc", "desc"]).default("desc"),
  })
  .strict();

export const adminNotificationListQuerySchema = z
  .object({
    page: pageSchema,
    pageSize: pageSizeSchema,
    userId: uuidSchema.optional(),
    type: notificationTypeSchema.optional(),
    isRead: booleanQuerySchema.optional(),
    startDate: z.string().datetime().optional(),
    endDate: z.string().datetime().optional(),
    sortBy: z.enum(["createdAt", "readAt"]).default("createdAt"),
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

export const createAdminNotificationSchema = z
  .object({
    userId: uuidSchema,
    type: notificationTypeSchema.default("SYSTEM"),
    title: z.string().trim().min(1).max(180),
    body: z.string().trim().min(1).max(4000),
    data: z.record(z.unknown()).nullable().optional(),
    eventKey: z.string().trim().min(1).max(160).optional(),
  })
  .strict();

export type NotificationTypeInput = z.output<typeof notificationTypeSchema>;
export type NotificationListQuery = z.output<typeof notificationListQuerySchema>;
export type AdminNotificationListQuery = z.output<typeof adminNotificationListQuerySchema>;
export type CreateAdminNotificationInput = z.output<typeof createAdminNotificationSchema>;
