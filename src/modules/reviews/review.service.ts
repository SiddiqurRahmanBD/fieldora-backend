import { Prisma, type PrismaClient } from "@prisma/client";
import { getPrismaClient } from "../../lib/prisma.js";
import { AppError } from "../../shared/errors/app-error.js";
import {
  type AuditContext,
  type AuditLogClient,
  type AuditLogWriter,
  auditService,
} from "../audit/audit.service.js";
import {
  type NotificationClient,
  type NotificationWriter,
  notificationService,
  resolveCustomerUserId,
} from "../notifications/notification.service.js";
import type {
  AdminReviewListQuery,
  CreateReviewInput,
  CustomerReviewListQuery,
} from "./review.schemas.js";

type ReviewPrisma = Pick<
  PrismaClient,
  "customerProfile" | "workOrder" | "review" | "$transaction"
> &
  AuditLogClient &
  NotificationClient;

export interface ReviewServiceDependencies {
  getPrismaClient: () => ReviewPrisma;
  auditLogger?: AuditLogWriter;
  notificationWriter?: NotificationWriter;
}

const reviewSelect = {
  id: true,
  workOrderId: true,
  rating: true,
  comment: true,
  isPublished: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.ReviewSelect;

type ReviewRecord = Prisma.ReviewGetPayload<{ select: typeof reviewSelect }>;

function notFound(resource: "customer profile" | "work order" | "review"): AppError {
  const code = resource.toUpperCase().replaceAll(" ", "_");
  return new AppError(
    `${resource[0]?.toUpperCase()}${resource.slice(1)} was not found.`,
    404,
    `${code}_NOT_FOUND`,
  );
}

function conflict(message: string, code: string): AppError {
  return new AppError(message, 409, code);
}

function hasPrismaCode(error: unknown, code: string): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === code;
}

async function serializable<T>(
  prisma: ReviewPrisma,
  operation: (transaction: Prisma.TransactionClient) => Promise<T>,
): Promise<T> {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      return await prisma.$transaction(operation, {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
      });
    } catch (error) {
      if (!hasPrismaCode(error, "P2034")) throw error;
      if (attempt === 2) {
        throw conflict("Review data changed concurrently. Try again.", "REVIEW_WRITE_CONFLICT");
      }
    }
  }
  throw conflict("The review operation could not be completed.", "REVIEW_WRITE_CONFLICT");
}

function reviewAlreadyExists(): AppError {
  return conflict(
    "A review has already been submitted for this work order.",
    "REVIEW_ALREADY_EXISTS",
  );
}

function serializeReview(review: ReviewRecord) {
  return {
    id: review.id,
    workOrderId: review.workOrderId,
    rating: review.rating,
    comment: review.comment,
    isPublished: review.isPublished,
    createdAt: review.createdAt,
    updatedAt: review.updatedAt,
  };
}

function reviewOrder(sortBy: "createdAt" | "rating", sortOrder: "asc" | "desc") {
  return sortBy === "rating"
    ? [{ rating: sortOrder }, { createdAt: "desc" as const }, { id: "asc" as const }]
    : [{ createdAt: sortOrder }, { id: "asc" as const }];
}

export function createReviewService(dependencies: ReviewServiceDependencies) {
  const auditLogger = dependencies.auditLogger ?? auditService;
  const notificationWriter = dependencies.notificationWriter ?? notificationService;
  return {
    async create(
      userId: string,
      workOrderId: string,
      input: CreateReviewInput,
      auditContext?: AuditContext,
    ) {
      const prisma = dependencies.getPrismaClient();
      try {
        const review = await serializable(prisma, async (transaction) => {
          const customer = await transaction.customerProfile.findUnique({
            where: { userId },
            select: { id: true },
          });
          if (!customer) throw notFound("customer profile");

          const workOrder = await transaction.workOrder.findFirst({
            where: { id: workOrderId, customerId: customer.id, deletedAt: null },
            select: { id: true, status: true },
          });
          if (!workOrder) throw notFound("work order");
          if (workOrder.status !== "COMPLETED") {
            throw conflict(
              "A review can only be submitted for a completed work order.",
              "WORK_ORDER_NOT_COMPLETED",
            );
          }

          const existing = await transaction.review.findUnique({
            where: { workOrderId },
            select: { id: true },
          });
          if (existing) throw reviewAlreadyExists();

          const created = await transaction.review.create({
            data: {
              workOrderId,
              customerId: customer.id,
              rating: input.rating,
              ...(input.comment === undefined ? {} : { comment: input.comment }),
              isPublished: false,
            },
            select: reviewSelect,
          });
          return serializeReview(created);
        });
        await auditLogger.log(
          {
            actorId: auditContext?.actorId ?? userId,
            action: "REVIEW_SUBMITTED",
            entityType: "Review",
            entityId: review.id,
            metadata: {
              workOrderId,
              rating: review.rating,
              isPublished: review.isPublished,
            },
            requestId: auditContext?.requestId ?? null,
            ipAddress: auditContext?.ipAddress ?? null,
          },
          prisma,
        );
        return review;
      } catch (error) {
        if (hasPrismaCode(error, "P2002")) throw reviewAlreadyExists();
        throw error;
      }
    },

    async listMine(userId: string, query: CustomerReviewListQuery) {
      const prisma = dependencies.getPrismaClient();
      const customer = await prisma.customerProfile.findUnique({
        where: { userId },
        select: { id: true },
      });
      if (!customer) throw notFound("customer profile");

      const where: Prisma.ReviewWhereInput = {
        customerId: customer.id,
        ...(query.rating === undefined ? {} : { rating: query.rating }),
      };
      const [items, totalItems] = await Promise.all([
        prisma.review.findMany({
          where,
          select: reviewSelect,
          orderBy: reviewOrder(query.sortBy, query.sortOrder),
          skip: (query.page - 1) * query.pageSize,
          take: query.pageSize,
        }),
        prisma.review.count({ where }),
      ]);
      return {
        items: items.map(serializeReview),
        page: query.page,
        pageSize: query.pageSize,
        totalItems,
      };
    },

    async getMine(userId: string, reviewId: string) {
      const prisma = dependencies.getPrismaClient();
      const customer = await prisma.customerProfile.findUnique({
        where: { userId },
        select: { id: true },
      });
      if (!customer) throw notFound("customer profile");
      const review = await prisma.review.findFirst({
        where: { id: reviewId, customerId: customer.id },
        select: reviewSelect,
      });
      if (!review) throw notFound("review");
      return serializeReview(review);
    },

    async listAdmin(query: AdminReviewListQuery) {
      const prisma = dependencies.getPrismaClient();
      const where: Prisma.ReviewWhereInput = {
        ...(query.rating === undefined ? {} : { rating: query.rating }),
        ...(query.isPublished === undefined ? {} : { isPublished: query.isPublished }),
        ...(query.workOrderId === undefined ? {} : { workOrderId: query.workOrderId }),
      };
      const [items, totalItems] = await Promise.all([
        prisma.review.findMany({
          where,
          select: reviewSelect,
          orderBy: reviewOrder(query.sortBy, query.sortOrder),
          skip: (query.page - 1) * query.pageSize,
          take: query.pageSize,
        }),
        prisma.review.count({ where }),
      ]);
      return {
        items: items.map(serializeReview),
        page: query.page,
        pageSize: query.pageSize,
        totalItems,
      };
    },

    async getAdmin(reviewId: string) {
      const review = await dependencies.getPrismaClient().review.findUnique({
        where: { id: reviewId },
        select: reviewSelect,
      });
      if (!review) throw notFound("review");
      return serializeReview(review);
    },

    async setPublished(reviewId: string, isPublished: boolean, auditContext?: AuditContext) {
      const prisma = dependencies.getPrismaClient();
      try {
        const review = await prisma.review.update({
          where: { id: reviewId },
          data: { isPublished },
          select: { ...reviewSelect, customerId: true },
        });
        const serialized = serializeReview(review);
        await auditLogger.log(
          {
            actorId: auditContext?.actorId ?? null,
            action: "REVIEW_MODERATED",
            entityType: "Review",
            entityId: serialized.id,
            metadata: {
              workOrderId: serialized.workOrderId,
              isPublished: serialized.isPublished,
            },
            requestId: auditContext?.requestId ?? null,
            ipAddress: auditContext?.ipAddress ?? null,
          },
          prisma,
        );
        const customerUserId = await resolveCustomerUserId(prisma, review.customerId);
        if (customerUserId) {
          await notificationWriter.notify(
            {
              userId: customerUserId,
              type: "REVIEW",
              title: isPublished ? "Review published" : "Review unpublished",
              body: isPublished
                ? "Your submitted review has been published by an administrator."
                : "Your submitted review has been unpublished by an administrator.",
              eventKey: `REVIEW_MODERATED:${serialized.id}:${isPublished ? "published" : "unpublished"}`,
              data: {
                reviewId: serialized.id,
                workOrderId: serialized.workOrderId,
                isPublished: serialized.isPublished,
              },
            },
            prisma,
          );
        }
        return serialized;
      } catch (error) {
        if (hasPrismaCode(error, "P2025")) throw notFound("review");
        throw error;
      }
    },
  };
}

export const reviewService = createReviewService({ getPrismaClient });
