import { randomUUID } from "node:crypto";
import { Prisma, type PrismaClient } from "@prisma/client";
import type { z } from "zod";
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
  adminServiceRequestListQuerySchema,
  createServiceRequestSchema,
  customerServiceRequestListQuerySchema,
  rejectServiceRequestSchema,
} from "./service-request.schemas.js";

type ServiceRequestPrisma = Pick<
  PrismaClient,
  | "customerProfile"
  | "address"
  | "service"
  | "serviceRequest"
  | "serviceRequestStatusHistory"
  | "workOrder"
  | "workOrderStatusHistory"
  | "$transaction"
> &
  AuditLogClient &
  NotificationClient;
type NewRequest = z.output<typeof createServiceRequestSchema>;
type CustomerListQuery = z.output<typeof customerServiceRequestListQuerySchema>;
type AdminListQuery = z.output<typeof adminServiceRequestListQuerySchema>;
type RejectRequest = z.output<typeof rejectServiceRequestSchema>;

export interface ServiceRequestDependencies {
  getPrismaClient: () => ServiceRequestPrisma;
  auditLogger?: AuditLogWriter;
  notificationWriter?: NotificationWriter;
}

const historySelect = {
  id: true,
  fromStatus: true,
  toStatus: true,
  note: true,
  createdAt: true,
  changedBy: { select: { id: true, firstName: true, lastName: true } },
} satisfies Prisma.ServiceRequestStatusHistorySelect;

const serviceSummarySelect = {
  id: true,
  name: true,
  slug: true,
} satisfies Prisma.ServiceSelect;

const workOrderSummarySelect = {
  id: true,
  workOrderNumber: true,
  serviceNameSnapshot: true,
  agreedPrice: true,
  currency: true,
  status: true,
  scheduledStart: true,
  scheduledEnd: true,
  startedAt: true,
  completedAt: true,
  cancelledAt: true,
  createdAt: true,
  assignments: {
    select: {
      id: true,
      status: true,
      assignedAt: true,
      respondedAt: true,
      completedAt: true,
      endedAt: true,
      technician: {
        select: {
          id: true,
          user: { select: { firstName: true, lastName: true, email: true } },
        },
      },
    },
    orderBy: [{ assignedAt: "desc" }, { id: "asc" }],
  },
  appointments: {
    select: {
      id: true,
      startsAt: true,
      endsAt: true,
      status: true,
      cancelledAt: true,
    },
    orderBy: [{ startsAt: "desc" }, { id: "asc" }],
  },
  statusHistory: {
    select: {
      toStatus: true,
      metadata: true,
      createdAt: true,
    },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
  },
  invoice: {
    select: {
      id: true,
      status: true,
      total: true,
      currency: true,
      issuedAt: true,
      paidAt: true,
      payments: {
        select: {
          id: true,
          status: true,
          amount: true,
          currency: true,
          paidAt: true,
          createdAt: true,
        },
        orderBy: [{ createdAt: "desc" }, { id: "asc" }],
      },
    },
  },
  review: {
    select: {
      id: true,
      rating: true,
      isPublished: true,
      createdAt: true,
    },
  },
} satisfies Prisma.WorkOrderSelect;

const customerRequestSelect = {
  id: true,
  serviceId: true,
  addressId: true,
  serviceNameSnapshot: true,
  servicePriceSnapshot: true,
  currencySnapshot: true,
  estimatedPrice: true,
  addressSnapshot: true,
  description: true,
  priority: true,
  status: true,
  requestedFor: true,
  rejectionReason: true,
  reviewedAt: true,
  createdAt: true,
  updatedAt: true,
  service: { select: serviceSummarySelect },
  statusHistory: { select: historySelect, orderBy: { createdAt: "asc" } },
  workOrder: { select: workOrderSummarySelect },
} satisfies Prisma.ServiceRequestSelect;

const adminRequestSelect = {
  ...customerRequestSelect,
  customer: {
    select: {
      id: true,
      user: { select: { id: true, firstName: true, lastName: true, email: true } },
    },
  },
} satisfies Prisma.ServiceRequestSelect;

function missingRequest(): AppError {
  return new AppError("Service request was not found.", 404, "SERVICE_REQUEST_NOT_FOUND");
}

function invalidTransition(): AppError {
  return new AppError(
    "Only requested service requests can be changed this way.",
    409,
    "INVALID_SERVICE_REQUEST_TRANSITION",
  );
}

function isPrismaCode(error: unknown, code: string): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === code;
}

async function withSerializableRetry<T>(
  prisma: ServiceRequestPrisma,
  operation: (transaction: Prisma.TransactionClient) => Promise<T>,
): Promise<T> {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      return await prisma.$transaction(operation, {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
        maxWait: 10_000,
        timeout: 20_000,
      });
    } catch (error) {
      if (!isPrismaCode(error, "P2034")) throw error;
      if (attempt === 2) {
        throw new AppError(
          "The request changed concurrently. Try again.",
          409,
          "SERVICE_REQUEST_CONFLICT",
        );
      }
    }
  }
  throw new AppError("The request could not be processed.", 409, "SERVICE_REQUEST_CONFLICT");
}

async function getCustomerProfileId(prisma: ServiceRequestPrisma, userId: string): Promise<string> {
  const profile = await prisma.customerProfile.findUnique({
    where: { userId },
    select: { id: true },
  });
  if (!profile) {
    throw new AppError("Customer profile was not found.", 404, "CUSTOMER_PROFILE_NOT_FOUND");
  }
  return profile.id;
}

export function createServiceRequestService(dependencies: ServiceRequestDependencies) {
  const auditLogger = dependencies.auditLogger ?? auditService;
  const notificationWriter = dependencies.notificationWriter ?? notificationService;
  return {
    async create(userId: string, input: NewRequest) {
      const prisma = dependencies.getPrismaClient();
      const customerId = await getCustomerProfileId(prisma, userId);
      return withSerializableRetry(prisma, async (transaction) => {
        const [service, address] = await Promise.all([
          transaction.service.findFirst({
            where: {
              id: input.serviceId,
              isActive: true,
              deletedAt: null,
              category: { is: { isActive: true, deletedAt: null } },
            },
            select: { id: true, name: true, basePrice: true, currency: true },
          }),
          transaction.address.findFirst({
            where: { id: input.addressId, customerId, deletedAt: null },
            select: {
              id: true,
              label: true,
              line1: true,
              line2: true,
              city: true,
              region: true,
              postalCode: true,
              countryCode: true,
              latitude: true,
              longitude: true,
            },
          }),
        ]);
        if (!service) {
          throw new AppError("The selected service is unavailable.", 404, "SERVICE_NOT_AVAILABLE");
        }
        if (!address) {
          throw new AppError("The selected address was not found.", 404, "ADDRESS_NOT_FOUND");
        }

        const addressSnapshot = {
          label: address.label,
          line1: address.line1,
          line2: address.line2,
          city: address.city,
          region: address.region,
          postalCode: address.postalCode,
          countryCode: address.countryCode,
          latitude: address.latitude?.toString() ?? null,
          longitude: address.longitude?.toString() ?? null,
        } satisfies Prisma.InputJsonObject;
        const request = await transaction.serviceRequest.create({
          data: {
            customerId,
            serviceId: service.id,
            addressId: address.id,
            serviceNameSnapshot: service.name,
            servicePriceSnapshot: service.basePrice,
            currencySnapshot: service.currency,
            addressSnapshot,
            description: input.description ?? null,
            priority: input.priority,
            ...(input.requestedFor === undefined
              ? {}
              : { requestedFor: new Date(input.requestedFor) }),
          },
          select: { id: true },
        });
        await transaction.serviceRequestStatusHistory.create({
          data: {
            serviceRequestId: request.id,
            fromStatus: null,
            toStatus: "REQUESTED",
            changedById: userId,
            note: "Service request created.",
          },
          select: { id: true },
        });
        return transaction.serviceRequest.findUnique({
          where: { id: request.id },
          select: customerRequestSelect,
        });
      });
    },
    async listMine(userId: string, query: CustomerListQuery) {
      const prisma = dependencies.getPrismaClient();
      const customerId = await getCustomerProfileId(prisma, userId);
      const where: Prisma.ServiceRequestWhereInput = {
        customerId,
        deletedAt: null,
        ...(query.status ? { status: query.status } : {}),
      };
      const [items, totalItems] = await Promise.all([
        prisma.serviceRequest.findMany({
          where,
          select: customerRequestSelect,
          orderBy: [{ createdAt: "desc" }, { id: "asc" }],
          skip: (query.page - 1) * query.pageSize,
          take: query.pageSize,
        }),
        prisma.serviceRequest.count({ where }),
      ]);
      return { items, page: query.page, pageSize: query.pageSize, totalItems };
    },
    async getMine(userId: string, requestId: string) {
      const prisma = dependencies.getPrismaClient();
      const customerId = await getCustomerProfileId(prisma, userId);
      const request = await prisma.serviceRequest.findFirst({
        where: { id: requestId, customerId, deletedAt: null },
        select: customerRequestSelect,
      });
      if (!request) throw missingRequest();
      return request;
    },
    async cancel(userId: string, requestId: string) {
      const prisma = dependencies.getPrismaClient();
      const customerId = await getCustomerProfileId(prisma, userId);
      return prisma.$transaction(async (transaction) => {
        const update = await transaction.serviceRequest.updateMany({
          where: { id: requestId, customerId, status: "REQUESTED", deletedAt: null },
          data: { status: "CANCELLED" },
        });
        if (update.count !== 1) {
          const exists = await transaction.serviceRequest.findFirst({
            where: { id: requestId, customerId, deletedAt: null },
            select: { id: true },
          });
          if (!exists) throw missingRequest();
          throw invalidTransition();
        }
        await transaction.serviceRequestStatusHistory.create({
          data: {
            serviceRequestId: requestId,
            fromStatus: "REQUESTED",
            toStatus: "CANCELLED",
            changedById: userId,
            note: "Cancelled by customer.",
          },
          select: { id: true },
        });
        return transaction.serviceRequest.findUnique({
          where: { id: requestId },
          select: customerRequestSelect,
        });
      });
    },
    async listAdmin(query: AdminListQuery) {
      const where: Prisma.ServiceRequestWhereInput = {
        deletedAt: null,
        ...(query.status ? { status: query.status } : {}),
        ...(query.priority ? { priority: query.priority } : {}),
      };
      const orderBy: Prisma.ServiceRequestOrderByWithRelationInput =
        query.sortBy === "requestedFor"
          ? { requestedFor: query.sortOrder }
          : { createdAt: query.sortOrder };
      const prisma = dependencies.getPrismaClient();
      const [items, totalItems] = await Promise.all([
        prisma.serviceRequest.findMany({
          where,
          select: adminRequestSelect,
          orderBy: [orderBy, { id: "asc" }],
          skip: (query.page - 1) * query.pageSize,
          take: query.pageSize,
        }),
        prisma.serviceRequest.count({ where }),
      ]);
      return { items, page: query.page, pageSize: query.pageSize, totalItems };
    },
    async getAdmin(requestId: string) {
      const request = await dependencies.getPrismaClient().serviceRequest.findFirst({
        where: { id: requestId, deletedAt: null },
        select: adminRequestSelect,
      });
      if (!request) throw missingRequest();
      return request;
    },
    async approve(requestId: string, adminUserId: string, auditContext?: AuditContext) {
      const prisma = dependencies.getPrismaClient();
      try {
        const { workOrder, customerProfileId } = await withSerializableRetry(
          prisma,
          async (transaction) => {
            const request = await transaction.serviceRequest.findFirst({
              where: { id: requestId, deletedAt: null },
              select: {
                id: true,
                customerId: true,
                serviceId: true,
                addressId: true,
                serviceNameSnapshot: true,
                servicePriceSnapshot: true,
                currencySnapshot: true,
                addressSnapshot: true,
                priority: true,
                status: true,
              },
            });
            if (!request) throw missingRequest();
            if (request.status !== "REQUESTED") throw invalidTransition();
            if (!request.currencySnapshot) {
              throw new AppError(
                "This legacy request has no captured currency and requires manual reconciliation.",
                409,
                "REQUEST_CURRENCY_UNAVAILABLE",
              );
            }

            const now = new Date();
            const update = await transaction.serviceRequest.updateMany({
              where: { id: requestId, status: "REQUESTED", deletedAt: null },
              data: { status: "APPROVED", reviewedById: adminUserId, reviewedAt: now },
            });
            if (update.count !== 1) throw invalidTransition();

            const createdWorkOrder = await transaction.workOrder.create({
              data: {
                workOrderNumber: `WO-${randomUUID()}`,
                serviceRequestId: request.id,
                customerId: request.customerId,
                serviceId: request.serviceId,
                addressId: request.addressId,
                serviceNameSnapshot: request.serviceNameSnapshot,
                addressSnapshot: request.addressSnapshot as Prisma.InputJsonValue,
                agreedPrice: request.servicePriceSnapshot,
                currency: request.currencySnapshot,
                priority: request.priority,
                status: "APPROVED",
              },
              select: workOrderSummarySelect,
            });
            await Promise.all([
              transaction.serviceRequestStatusHistory.create({
                data: {
                  serviceRequestId: request.id,
                  fromStatus: "REQUESTED",
                  toStatus: "APPROVED",
                  changedById: adminUserId,
                  note: "Approved by administrator.",
                },
                select: { id: true },
              }),
              transaction.workOrderStatusHistory.create({
                data: {
                  workOrderId: createdWorkOrder.id,
                  fromStatus: null,
                  toStatus: "APPROVED",
                  changedById: adminUserId,
                  note: "Work order created from approved service request.",
                },
                select: { id: true },
              }),
            ]);
            return { workOrder: createdWorkOrder, customerProfileId: request.customerId };
          },
        );
        await auditLogger.log(
          {
            actorId: auditContext?.actorId ?? adminUserId,
            action: "SERVICE_REQUEST_APPROVED",
            entityType: "ServiceRequest",
            entityId: requestId,
            metadata: {
              previousStatus: "REQUESTED",
              newStatus: "APPROVED",
              workOrderId: workOrder.id,
              workOrderNumber: workOrder.workOrderNumber,
            },
            requestId: auditContext?.requestId ?? null,
            ipAddress: auditContext?.ipAddress ?? null,
          },
          prisma,
        );
        const customerUserId = await resolveCustomerUserId(prisma, customerProfileId);
        if (customerUserId) {
          await notificationWriter.notify(
            {
              userId: customerUserId,
              type: "REQUEST",
              title: "Service request approved",
              body: `Your service request has been approved and work order ${workOrder.workOrderNumber} was created.`,
              eventKey: `SERVICE_REQUEST_APPROVED:${requestId}`,
              data: {
                serviceRequestId: requestId,
                workOrderId: workOrder.id,
                workOrderNumber: workOrder.workOrderNumber,
              },
            },
            prisma,
          );
        }
        return workOrder;
      } catch (error) {
        if (isPrismaCode(error, "P2002")) {
          throw new AppError(
            "A work order already exists for this service request.",
            409,
            "WORK_ORDER_ALREADY_EXISTS",
          );
        }
        throw error;
      }
    },
    async reject(
      requestId: string,
      adminUserId: string,
      input: RejectRequest,
      auditContext?: AuditContext,
    ) {
      const prisma = dependencies.getPrismaClient();
      const rejected = await prisma.$transaction(async (transaction) => {
        const update = await transaction.serviceRequest.updateMany({
          where: { id: requestId, status: "REQUESTED", deletedAt: null },
          data: {
            status: "REJECTED",
            rejectionReason: input.reason,
            reviewedById: adminUserId,
            reviewedAt: new Date(),
          },
        });
        if (update.count !== 1) {
          const exists = await transaction.serviceRequest.findFirst({
            where: { id: requestId, deletedAt: null },
            select: { id: true },
          });
          if (!exists) throw missingRequest();
          throw invalidTransition();
        }
        await transaction.serviceRequestStatusHistory.create({
          data: {
            serviceRequestId: requestId,
            fromStatus: "REQUESTED",
            toStatus: "REJECTED",
            changedById: adminUserId,
            note: input.reason,
          },
          select: { id: true },
        });
        return transaction.serviceRequest.findUnique({
          where: { id: requestId },
          select: adminRequestSelect,
        });
      });
      await auditLogger.log(
        {
          actorId: auditContext?.actorId ?? adminUserId,
          action: "SERVICE_REQUEST_REJECTED",
          entityType: "ServiceRequest",
          entityId: requestId,
          metadata: {
            previousStatus: "REQUESTED",
            newStatus: "REJECTED",
          },
          requestId: auditContext?.requestId ?? null,
          ipAddress: auditContext?.ipAddress ?? null,
        },
        prisma,
      );
      const rejectedCustomerUserId =
        rejected && "customer" in rejected && rejected.customer?.user?.id
          ? rejected.customer.user.id
          : null;
      if (rejectedCustomerUserId) {
        await notificationWriter.notify(
          {
            userId: rejectedCustomerUserId,
            type: "REQUEST",
            title: "Service request rejected",
            body: "Your service request was rejected by an administrator.",
            eventKey: `SERVICE_REQUEST_REJECTED:${requestId}`,
            data: { serviceRequestId: requestId },
          },
          prisma,
        );
      }
      return rejected;
    },
  };
}

export const serviceRequestService = createServiceRequestService({ getPrismaClient });
