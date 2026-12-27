import { Prisma, type PrismaClient } from "@prisma/client";
import type { Request } from "express";
import { logger } from "../../lib/logger.js";
import { getPrismaClient } from "../../lib/prisma.js";
import { AppError } from "../../shared/errors/app-error.js";
import type { AdminAuditLogListQuery } from "./audit.schemas.js";

type AuditPrisma = Pick<PrismaClient, "auditLog">;

export type AuditLogClient = {
  auditLog?: Pick<PrismaClient["auditLog"], "create">;
};

export interface AuditServiceDependencies {
  getPrismaClient: () => AuditPrisma;
}

export interface AuditContext {
  actorId?: string | null;
  requestId?: string | null;
  ipAddress?: string | null;
}

export interface AuditLogInput {
  actorId?: string | null;
  action: string;
  entityType: string;
  entityId?: string | null;
  metadata?: unknown;
  requestId?: string | null;
  ipAddress?: string | null;
}

export interface AuditLogWriter {
  log(data: AuditLogInput, prismaOverride?: AuditLogClient): Promise<void>;
}

export function extractAuditContext(request: Request): AuditContext {
  return {
    actorId: request.authenticatedUser?.id ?? null,
    requestId: request.requestId ?? null,
    ipAddress: request.ip ?? null,
  };
}

const sensitiveKeys = /password|token|secret|credential|card|cvv|authorization|cookie|key/i;

function sanitizeMetadata(metadata: unknown): Prisma.InputJsonValue | null {
  if (metadata === null || metadata === undefined) return null;
  if (typeof metadata === "string" || typeof metadata === "boolean") {
    return metadata;
  }
  if (typeof metadata === "number") {
    return Number.isFinite(metadata) ? metadata : null;
  }
  if (metadata instanceof Date) {
    return metadata.toISOString();
  }
  if (typeof metadata === "bigint") {
    return metadata.toString();
  }
  if (Array.isArray(metadata)) {
    return metadata.map((item) => sanitizeMetadata(item));
  }
  if (typeof metadata !== "object") {
    return String(metadata);
  }

  const sanitized: Record<string, Prisma.InputJsonValue | null> = {};
  for (const [key, value] of Object.entries(metadata)) {
    if (sensitiveKeys.test(key)) {
      sanitized[key] = "[REDACTED]";
    } else {
      sanitized[key] = sanitizeMetadata(value);
    }
  }
  return sanitized;
}

const auditSelect = {
  id: true,
  actorId: true,
  action: true,
  entityType: true,
  entityId: true,
  metadata: true,
  requestId: true,
  ipAddress: true,
  createdAt: true,
} satisfies Prisma.AuditLogSelect;

type AuditRecord = Prisma.AuditLogGetPayload<{ select: typeof auditSelect }>;

function serializeAuditLog(log: AuditRecord) {
  return {
    id: log.id,
    actorId: log.actorId,
    action: log.action,
    entityType: log.entityType,
    entityId: log.entityId,
    metadata: sanitizeMetadata(log.metadata),
    requestId: log.requestId,
    ipAddress: log.ipAddress,
    createdAt: log.createdAt,
  };
}

function notFound(): AppError {
  return new AppError("Audit log was not found.", 404, "AUDIT_LOG_NOT_FOUND");
}

function buildOrderBy(query: AdminAuditLogListQuery): Prisma.AuditLogOrderByWithRelationInput[] {
  switch (query.sortBy) {
    case "createdAt":
      return [{ createdAt: query.sortOrder }, { id: "asc" }];
  }
}

export function createAuditService(dependencies: AuditServiceDependencies) {
  return {
    async log(data: AuditLogInput, prismaOverride?: AuditLogClient): Promise<void> {
      const target = prismaOverride ?? dependencies.getPrismaClient();
      if (!target.auditLog) {
        return;
      }
      const sanitizedMetadata = sanitizeMetadata(data.metadata);
      try {
        await target.auditLog.create({
          data: {
            actorId: data.actorId ?? null,
            action: data.action,
            entityType: data.entityType,
            entityId: data.entityId ?? null,
            metadata: sanitizedMetadata === null ? Prisma.DbNull : sanitizedMetadata,
            requestId: data.requestId ?? null,
            ipAddress: data.ipAddress ?? null,
          },
        });
      } catch (error) {
        logger.warn(
          {
            action: data.action,
            entityType: data.entityType,
            errorType: error instanceof Error ? error.name : typeof error,
          },
          "Audit log persistence failed",
        );
      }
    },

    async list(query: AdminAuditLogListQuery) {
      const prisma = dependencies.getPrismaClient();
      const where: Prisma.AuditLogWhereInput = {
        ...(query.actorId === undefined ? {} : { actorId: query.actorId }),
        ...(query.action === undefined
          ? {}
          : { action: { contains: query.action, mode: "insensitive" } }),
        ...(query.entityType === undefined ? {} : { entityType: query.entityType }),
        ...(query.entityId === undefined ? {} : { entityId: query.entityId }),
        ...(query.startDate === undefined && query.endDate === undefined
          ? {}
          : {
              createdAt: {
                ...(query.startDate === undefined ? {} : { gte: new Date(query.startDate) }),
                ...(query.endDate === undefined ? {} : { lte: new Date(query.endDate) }),
              },
            }),
      };

      const [items, totalItems] = await Promise.all([
        prisma.auditLog.findMany({
          where,
          select: auditSelect,
          orderBy: buildOrderBy(query),
          skip: (query.page - 1) * query.pageSize,
          take: query.pageSize,
        }),
        prisma.auditLog.count({ where }),
      ]);

      return {
        items: items.map(serializeAuditLog),
        page: query.page,
        pageSize: query.pageSize,
        totalItems,
      };
    },

    async getById(auditLogId: string) {
      const prisma = dependencies.getPrismaClient();
      const log = await prisma.auditLog.findUnique({
        where: { id: auditLogId },
        select: auditSelect,
      });
      if (!log) throw notFound();
      return serializeAuditLog(log);
    },
  };
}

export const auditService = createAuditService({ getPrismaClient });
