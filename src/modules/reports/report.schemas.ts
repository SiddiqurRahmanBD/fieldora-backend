import { z } from "zod";

export const MAX_REPORT_RANGE_DAYS = 366;
const MAX_REPORT_RANGE_MS = MAX_REPORT_RANGE_DAYS * 24 * 60 * 60 * 1000;

const pageSchema = z.coerce.number().int().min(1).default(1);
const pageSizeSchema = z.coerce.number().int().min(1).max(100).default(20);
const dateTimeSchema = z.string().datetime();
const currencySchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z]{3}$/, "Currency must be a 3-letter ISO 4217 code.");

export const reportGroupBySchema = z.enum(["day", "week", "month", "year"]);
export const reportSortOrderSchema = z.enum(["asc", "desc"]);

function validateDateRange(
  value: { startDate?: string | undefined; endDate?: string | undefined },
  context: z.RefinementCtx,
): void {
  if (value.startDate === undefined || value.endDate === undefined) {
    return;
  }
  const start = new Date(value.startDate).getTime();
  const end = new Date(value.endDate).getTime();
  if (start > end) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["endDate"],
      message: "endDate must be on or after startDate.",
    });
    return;
  }
  if (end - start > MAX_REPORT_RANGE_MS) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["endDate"],
      message: `Date range cannot exceed ${MAX_REPORT_RANGE_DAYS} days.`,
    });
  }
}

export const dateRangeQuerySchema = z
  .object({
    startDate: dateTimeSchema.optional(),
    endDate: dateTimeSchema.optional(),
  })
  .strict()
  .superRefine(validateDateRange);

export const revenueReportQuerySchema = z
  .object({
    groupBy: reportGroupBySchema.default("month"),
    startDate: dateTimeSchema.optional(),
    endDate: dateTimeSchema.optional(),
    currency: currencySchema.optional(),
  })
  .strict()
  .superRefine(validateDateRange);

export const paginatedDateRangeQuerySchema = z
  .object({
    startDate: dateTimeSchema.optional(),
    endDate: dateTimeSchema.optional(),
    page: pageSchema,
    pageSize: pageSizeSchema,
    sortOrder: reportSortOrderSchema.default("desc"),
  })
  .strict()
  .superRefine(validateDateRange);

export const customerAnalyticsQuerySchema = z
  .object({
    groupBy: reportGroupBySchema.default("month"),
    startDate: dateTimeSchema.optional(),
    endDate: dateTimeSchema.optional(),
    page: pageSchema,
    pageSize: pageSizeSchema,
    sortOrder: reportSortOrderSchema.default("desc"),
  })
  .strict()
  .superRefine(validateDateRange);

export const operationalReportQuerySchema = z
  .object({
    groupBy: reportGroupBySchema.default("month"),
    startDate: dateTimeSchema.optional(),
    endDate: dateTimeSchema.optional(),
  })
  .strict()
  .superRefine(validateDateRange);

export type ReportGroupBy = z.output<typeof reportGroupBySchema>;
export type DateRangeQuery = z.output<typeof dateRangeQuerySchema>;
export type RevenueReportQuery = z.output<typeof revenueReportQuerySchema>;
export type PaginatedDateRangeQuery = z.output<typeof paginatedDateRangeQuerySchema>;
export type CustomerAnalyticsQuery = z.output<typeof customerAnalyticsQuerySchema>;
export type OperationalReportQuery = z.output<typeof operationalReportQuerySchema>;
