import { z } from "zod";

const uuidSchema = z.string().uuid();
const pageSchema = z.coerce.number().int().min(1).default(1);
const pageSizeSchema = z.coerce.number().int().min(1).max(100).default(20);
const ratingSchema = z.number().int().min(1).max(5);
const ratingQuerySchema = z.coerce.number().int().min(1).max(5);
const commentSchema = z.string().trim().min(1).max(2_000);

export const workOrderReviewParamsSchema = z.object({ workOrderId: uuidSchema }).strict();
export const reviewIdParamsSchema = z.object({ reviewId: uuidSchema }).strict();

export const createReviewSchema = z
  .object({
    rating: ratingSchema,
    comment: commentSchema.optional(),
  })
  .strict();

export const customerReviewListQuerySchema = z
  .object({
    page: pageSchema,
    pageSize: pageSizeSchema,
    rating: ratingQuerySchema.optional(),
    sortBy: z.enum(["createdAt", "rating"]).default("createdAt"),
    sortOrder: z.enum(["asc", "desc"]).default("desc"),
  })
  .strict();

export const adminReviewListQuerySchema = z
  .object({
    page: pageSchema,
    pageSize: pageSizeSchema,
    rating: ratingQuerySchema.optional(),
    isPublished: z
      .enum(["true", "false"])
      .transform((value) => value === "true")
      .optional(),
    workOrderId: uuidSchema.optional(),
    sortBy: z.enum(["createdAt", "rating"]).default("createdAt"),
    sortOrder: z.enum(["asc", "desc"]).default("desc"),
  })
  .strict();

export const moderateReviewSchema = z.object({ isPublished: z.boolean() }).strict();

export type CreateReviewInput = z.output<typeof createReviewSchema>;
export type CustomerReviewListQuery = z.output<typeof customerReviewListQuerySchema>;
export type AdminReviewListQuery = z.output<typeof adminReviewListQuerySchema>;
