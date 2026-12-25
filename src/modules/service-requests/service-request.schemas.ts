import { Priority, ServiceRequestStatus } from "@prisma/client";
import { z } from "zod";

export const serviceRequestIdParamsSchema = z.object({ requestId: z.string().uuid() }).strict();

export const createServiceRequestSchema = z
  .object({
    serviceId: z.string().uuid(),
    addressId: z.string().uuid(),
    description: z.string().trim().min(1).max(5_000).optional(),
    priority: z.nativeEnum(Priority).default("NORMAL"),
    requestedFor: z.string().datetime({ offset: true }).optional(),
  })
  .strict();

export const emptyRequestBodySchema = z.object({}).strict().optional().default({});

export const rejectServiceRequestSchema = z
  .object({ reason: z.string().trim().min(1).max(2_000) })
  .strict();

export const customerServiceRequestListQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).default(1),
    pageSize: z.coerce.number().int().min(1).max(100).default(20),
    status: z.nativeEnum(ServiceRequestStatus).optional(),
  })
  .strict();

export const adminServiceRequestListQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).default(1),
    pageSize: z.coerce.number().int().min(1).max(100).default(20),
    status: z.nativeEnum(ServiceRequestStatus).optional(),
    priority: z.nativeEnum(Priority).optional(),
    sortBy: z.enum(["createdAt", "requestedFor"]).default("createdAt"),
    sortOrder: z.enum(["asc", "desc"]).default("desc"),
  })
  .strict();
