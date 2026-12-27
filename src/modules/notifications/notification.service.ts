import { type NotificationType, Prisma, type PrismaClient } from "@prisma/client";
import { logger } from "../../lib/logger.js";
import { getPrismaClient } from "../../lib/prisma.js";
import { AppError } from "../../shared/errors/app-error.js";
import type {
  AdminNotificationListQuery,
  CreateAdminNotificationInput,
  NotificationListQuery,
} from "./notification.schemas.js";

type NotificationPrisma = Pick<PrismaClient, "notification" | "user">;

export type NotificationClient = {
  notification?: Pick<PrismaClient["notification"], "create"> &
    Partial<Pick<PrismaClient["notification"], "findFirst">>;
  customerProfile?: {
    findUnique(args: {
      where: { id: string };
      select: { userId: true };
    }): Promise<{ userId?: string } | null>;
  };
  technicianProfile?: {
    findUnique(args: {
      where: { id: string };
      select: { userId: true };
    }): Promise<{ userId?: string } | null>;
  };
  workOrder?: {
    findUnique(args: {
      where: { id: string };
      select: { customerId: true };
    }): Promise<{ customerId?: string } | null>;
  };
};

export interface NotificationServiceDependencies {
  getPrismaClient: () => NotificationPrisma;
}

export interface NotificationInput {
  userId: string;
  type: NotificationType;
  title: string;
  body: string;
  data?: Record<string, unknown> | null;
  eventKey?: string;
}

export interface NotificationWriter {
  notify(input: NotificationInput, prismaOverride?: NotificationClient): Promise<boolean>;
}

const sensitiveKeys = /password|token|secret|credential|card|cvv|authorization|cookie|key/i;

function sanitizeJsonValue(value: unknown): Prisma.InputJsonValue | null {
  if (value === null || value === undefined) return null;
  if (typeof value === "string" || typeof value === "boolean") return value;
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (value instanceof Date) return value.toISOString();
  if (typeof value === "bigint") return value.toString();
  if (Array.isArray(value)) return value.map((item) => sanitizeJsonValue(item));
  if (typeof value !== "object") return String(value);

  const sanitized: Record<string, Prisma.InputJsonValue | null> = {};
  for (const [key, entry] of Object.entries(value)) {
    sanitized[key] =
      key !== "eventKey" && sensitiveKeys.test(key) ? "[REDACTED]" : sanitizeJsonValue(entry);
  }
  return sanitized;
}

function buildNotificationData(
  data: Record<string, unknown> | null | undefined,
  eventKey: string | undefined,
): Prisma.InputJsonObject | null {
  const base = data ? sanitizeJsonValue(data) : null;
  const record: Record<string, Prisma.InputJsonValue | null> = {};
  if (base && typeof base === "object" && !Array.isArray(base)) {
    for (const [key, value] of Object.entries(base)) {
      if (value !== undefined) {
        record[key] = value;
      }
    }
  }
  if (eventKey !== undefined) {
    record.eventKey = eventKey;
  }
  return Object.keys(record).length > 0 ? record : null;
}

const notificationSelect = {
  id: true,
  userId: true,
  type: true,
  title: true,
  body: true,
  data: true,
  readAt: true,
  createdAt: true,
} satisfies Prisma.NotificationSelect;

type NotificationRecord = Prisma.NotificationGetPayload<{ select: typeof notificationSelect }>;

function serializeNotification(record: NotificationRecord) {
  return {
    id: record.id,
    userId: record.userId,
    type: record.type,
    title: record.title,
    body: record.body,
    data: sanitizeJsonValue(record.data),
    readAt: record.readAt,
    createdAt: record.createdAt,
  };
}

function notFound(): AppError {
  return new AppError("Notification was not found.", 404, "NOTIFICATION_NOT_FOUND");
}

function buildOrderBy(
  sortBy: "createdAt" | "readAt",
  sortOrder: "asc" | "desc",
): Prisma.NotificationOrderByWithRelationInput[] {
  switch (sortBy) {
    case "readAt":
      return [{ readAt: sortOrder }, { createdAt: "desc" }, { id: "asc" }];
    case "createdAt":
      return [{ createdAt: sortOrder }, { id: "asc" }];
  }
}

export async function resolveCustomerUserId(
  prisma: NotificationClient,
  customerProfileId: string | undefined,
): Promise<string | null> {
  if (!customerProfileId || !prisma.customerProfile?.findUnique) return null;
  try {
    const profile = await prisma.customerProfile.findUnique({
      where: { id: customerProfileId },
      select: { userId: true },
    });
    return typeof profile?.userId === "string" ? profile.userId : null;
  } catch {
    return null;
  }
}

export async function resolveTechnicianUserId(
  prisma: NotificationClient,
  technicianProfileId: string | undefined,
): Promise<string | null> {
  if (!technicianProfileId || !prisma.technicianProfile?.findUnique) return null;
  try {
    const profile = await prisma.technicianProfile.findUnique({
      where: { id: technicianProfileId },
      select: { userId: true },
    });
    return typeof profile?.userId === "string" ? profile.userId : null;
  } catch {
    return null;
  }
}

export async function resolveWorkOrderCustomerUserId(
  prisma: NotificationClient,
  workOrderId: string,
): Promise<string | null> {
  if (!prisma.workOrder?.findUnique) return null;
  try {
    const workOrder = await prisma.workOrder.findUnique({
      where: { id: workOrderId },
      select: { customerId: true },
    });
    return resolveCustomerUserId(prisma, workOrder?.customerId);
  } catch {
    return null;
  }
}

export function createNotificationService(dependencies: NotificationServiceDependencies) {
  async function findDuplicate(
    target: NonNullable<NotificationClient["notification"]>,
    userId: string,
    type: NotificationType,
    eventKey: string,
  ): Promise<boolean> {
    if (!target.findFirst) return false;
    const existing = await target.findFirst({
      where: {
        userId,
        type,
        data: { path: ["eventKey"], equals: eventKey },
      },
      select: { id: true },
    });
    return existing !== null;
  }

  return {
    async notify(input: NotificationInput, prismaOverride?: NotificationClient): Promise<boolean> {
      const target = prismaOverride ?? dependencies.getPrismaClient();
      if (!target.notification) {
        return false;
      }
      try {
        if (
          input.eventKey &&
          (await findDuplicate(target.notification, input.userId, input.type, input.eventKey))
        ) {
          return false;
        }
        const payloadData = buildNotificationData(input.data, input.eventKey);
        await target.notification.create({
          data: {
            userId: input.userId,
            type: input.type,
            title: input.title.slice(0, 180),
            body: input.body,
            data: payloadData === null ? Prisma.DbNull : payloadData,
          },
        });
        return true;
      } catch (error) {
        logger.warn(
          {
            type: input.type,
            errorType: error instanceof Error ? error.name : typeof error,
          },
          "Notification persistence failed",
        );
        return false;
      }
    },

    async listMine(userId: string, query: NotificationListQuery) {
      const prisma = dependencies.getPrismaClient();
      const where: Prisma.NotificationWhereInput = {
        userId,
        ...(query.type === undefined ? {} : { type: query.type }),
        ...(query.isRead === undefined ? {} : { readAt: query.isRead ? { not: null } : null }),
      };

      const [items, totalItems] = await Promise.all([
        prisma.notification.findMany({
          where,
          select: notificationSelect,
          orderBy: buildOrderBy(query.sortBy, query.sortOrder),
          skip: (query.page - 1) * query.pageSize,
          take: query.pageSize,
        }),
        prisma.notification.count({ where }),
      ]);

      return {
        items: items.map(serializeNotification),
        page: query.page,
        pageSize: query.pageSize,
        totalItems,
      };
    },

    async getMine(userId: string, notificationId: string) {
      const prisma = dependencies.getPrismaClient();
      const record = await prisma.notification.findFirst({
        where: { id: notificationId, userId },
        select: notificationSelect,
      });
      if (!record) throw notFound();
      return serializeNotification(record);
    },

    async markRead(userId: string, notificationId: string) {
      const prisma = dependencies.getPrismaClient();
      const existing = await prisma.notification.findFirst({
        where: { id: notificationId, userId },
        select: notificationSelect,
      });
      if (!existing) throw notFound();
      if (existing.readAt !== null) {
        return serializeNotification(existing);
      }

      const now = new Date();
      await prisma.notification.updateMany({
        where: { id: notificationId, userId, readAt: null },
        data: { readAt: now },
      });

      const updated = await prisma.notification.findFirst({
        where: { id: notificationId, userId },
        select: notificationSelect,
      });
      if (!updated) throw notFound();
      return serializeNotification(updated);
    },

    async markAllRead(userId: string) {
      const prisma = dependencies.getPrismaClient();
      const result = await prisma.notification.updateMany({
        where: { userId, readAt: null },
        data: { readAt: new Date() },
      });
      return { updatedCount: result.count };
    },

    async deleteMine(userId: string, notificationId: string) {
      const prisma = dependencies.getPrismaClient();
      const deleted = await prisma.notification.deleteMany({
        where: { id: notificationId, userId },
      });
      if (deleted.count !== 1) throw notFound();
      return { id: notificationId };
    },

    async listAdmin(query: AdminNotificationListQuery) {
      const prisma = dependencies.getPrismaClient();
      const where: Prisma.NotificationWhereInput = {
        ...(query.userId === undefined ? {} : { userId: query.userId }),
        ...(query.type === undefined ? {} : { type: query.type }),
        ...(query.isRead === undefined ? {} : { readAt: query.isRead ? { not: null } : null }),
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
        prisma.notification.findMany({
          where,
          select: notificationSelect,
          orderBy: buildOrderBy(query.sortBy, query.sortOrder),
          skip: (query.page - 1) * query.pageSize,
          take: query.pageSize,
        }),
        prisma.notification.count({ where }),
      ]);

      return {
        items: items.map(serializeNotification),
        page: query.page,
        pageSize: query.pageSize,
        totalItems,
      };
    },

    async getAdmin(notificationId: string) {
      const prisma = dependencies.getPrismaClient();
      const record = await prisma.notification.findUnique({
        where: { id: notificationId },
        select: notificationSelect,
      });
      if (!record) throw notFound();
      return serializeNotification(record);
    },

    async createAdmin(input: CreateAdminNotificationInput) {
      const prisma = dependencies.getPrismaClient();
      const recipient = await prisma.user.findFirst({
        where: { id: input.userId, deletedAt: null },
        select: { id: true, status: true },
      });
      if (!recipient) {
        throw new AppError("Recipient user was not found.", 404, "USER_NOT_FOUND");
      }
      if (
        input.eventKey &&
        (await findDuplicate(prisma.notification, input.userId, input.type, input.eventKey))
      ) {
        throw new AppError(
          "A notification with this event key already exists for the recipient.",
          409,
          "NOTIFICATION_DUPLICATE",
        );
      }

      const payloadData = buildNotificationData(input.data, input.eventKey);
      const created = await prisma.notification.create({
        data: {
          userId: input.userId,
          type: input.type,
          title: input.title,
          body: input.body,
          data: payloadData === null ? Prisma.DbNull : payloadData,
        },
        select: notificationSelect,
      });
      return serializeNotification(created);
    },

    async deleteAdmin(notificationId: string) {
      const prisma = dependencies.getPrismaClient();
      const deleted = await prisma.notification.deleteMany({
        where: { id: notificationId },
      });
      if (deleted.count !== 1) throw notFound();
      return { id: notificationId };
    },
  };
}

export const notificationService = createNotificationService({ getPrismaClient });
