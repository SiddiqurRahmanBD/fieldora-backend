import {
  type AppointmentStatus,
  Prisma,
  type PrismaClient,
  type WorkOrderStatus,
} from "@prisma/client";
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
  resolveWorkOrderCustomerUserId,
} from "../notifications/notification.service.js";
import type {
  adminWorkOrderExecutionQuerySchema,
  serviceReportSchema,
  technicianWorkOrderQuerySchema,
  workProgressSchema,
} from "./work-execution.schemas.js";

type WorkExecutionPrisma = Pick<
  PrismaClient,
  | "technicianProfile"
  | "workOrder"
  | "assignment"
  | "appointment"
  | "serviceReport"
  | "workOrderAttachment"
  | "workOrderStatusHistory"
  | "$transaction"
> &
  AuditLogClient &
  NotificationClient;
type TechnicianListQuery = z.output<typeof technicianWorkOrderQuerySchema>;
type AdminListQuery = z.output<typeof adminWorkOrderExecutionQuerySchema>;
type ProgressInput = z.output<typeof workProgressSchema>;
type ReportInput = z.output<typeof serviceReportSchema>;

export interface WorkExecutionDependencies {
  getPrismaClient: () => WorkExecutionPrisma;
  auditLogger?: AuditLogWriter;
  notificationWriter?: NotificationWriter;
}

const readableAssignmentStatuses = ["ACCEPTED", "COMPLETED"] as const;
const startableAppointmentStatuses = ["SCHEDULED", "CONFIRMED"] as const;

const reportSelect = {
  id: true,
  workOrderId: true,
  technicianProfileId: true,
  createdById: true,
  summary: true,
  findings: true,
  recommendations: true,
  materialsUsed: true,
  createdAt: true,
  updatedAt: true,
  technician: {
    select: {
      id: true,
      user: { select: { id: true, firstName: true, lastName: true } },
    },
  },
} satisfies Prisma.ServiceReportSelect;

const attachmentSelect = {
  id: true,
  fileName: true,
  contentType: true,
  sizeBytes: true,
  createdAt: true,
  uploadedById: true,
} satisfies Prisma.WorkOrderAttachmentSelect;

const executionWorkOrderSelect = {
  id: true,
  workOrderNumber: true,
  serviceRequestId: true,
  customerId: true,
  serviceNameSnapshot: true,
  agreedPrice: true,
  currency: true,
  addressSnapshot: true,
  priority: true,
  status: true,
  scheduledStart: true,
  scheduledEnd: true,
  startedAt: true,
  completedAt: true,
  cancelledAt: true,
  createdAt: true,
  customer: {
    select: {
      id: true,
      user: { select: { id: true, firstName: true, lastName: true, email: true } },
    },
  },
  invoice: {
    select: {
      id: true,
      invoiceNumber: true,
      status: true,
      subtotal: true,
      tax: true,
      discountAmount: true,
      total: true,
      currency: true,
      issuedAt: true,
      dueAt: true,
      paidAt: true,
    },
  },
  assignments: {
    select: {
      id: true,
      technicianProfileId: true,
      status: true,
      assignedAt: true,
      respondedAt: true,
      completedAt: true,
      endedAt: true,
      notes: true,
      technician: {
        select: {
          id: true,
          user: { select: { id: true, firstName: true, lastName: true, email: true } },
        },
      },
    },
    orderBy: { assignedAt: "desc" },
  },
  appointments: {
    select: {
      id: true,
      assignmentId: true,
      technicianProfileId: true,
      startsAt: true,
      endsAt: true,
      status: true,
    },
    orderBy: [{ startsAt: "asc" }, { id: "asc" }],
  },
  reports: {
    select: reportSelect,
    orderBy: [{ createdAt: "desc" }, { id: "asc" }],
  },
  statusHistory: {
    select: {
      id: true,
      fromStatus: true,
      toStatus: true,
      changedById: true,
      note: true,
      metadata: true,
      createdAt: true,
      changedBy: { select: { id: true, firstName: true, lastName: true, role: true } },
    },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
  },
  attachments: {
    select: attachmentSelect,
    orderBy: [{ createdAt: "desc" }, { id: "asc" }],
  },
} satisfies Prisma.WorkOrderSelect;

function technicianExecutionSelect(technicianProfileId: string, userId: string) {
  return {
    id: true,
    workOrderNumber: true,
    serviceRequestId: true,
    serviceNameSnapshot: true,
    addressSnapshot: true,
    priority: true,
    status: true,
    scheduledStart: true,
    scheduledEnd: true,
    startedAt: true,
    completedAt: true,
    cancelledAt: true,
    createdAt: true,
    assignments: {
      where: {
        technicianProfileId,
        status: { in: [...readableAssignmentStatuses] },
      },
      select: {
        id: true,
        technicianProfileId: true,
        status: true,
        assignedAt: true,
        respondedAt: true,
        completedAt: true,
      },
      orderBy: { assignedAt: "desc" },
    },
    appointments: {
      where: { technicianProfileId },
      select: {
        id: true,
        assignmentId: true,
        technicianProfileId: true,
        startsAt: true,
        endsAt: true,
        status: true,
      },
      orderBy: [{ startsAt: "asc" }, { id: "asc" }],
    },
    reports: {
      where: { technicianProfileId },
      select: reportSelect,
      orderBy: [{ createdAt: "desc" }, { id: "asc" }],
    },
    statusHistory: {
      where: { changedById: userId },
      select: {
        id: true,
        fromStatus: true,
        toStatus: true,
        note: true,
        metadata: true,
        createdAt: true,
      },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    },
  } satisfies Prisma.WorkOrderSelect;
}

function notFound(kind: "work order" | "assignment" | "appointment"): AppError {
  const code = kind.toUpperCase().replaceAll(" ", "_");
  return new AppError(
    `${kind[0]?.toUpperCase()}${kind.slice(1)} was not found.`,
    404,
    `${code}_NOT_FOUND`,
  );
}

function conflict(message: string, code: string): AppError {
  return new AppError(message, 409, code);
}

function isPrismaCode(error: unknown, code: string): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === code;
}

async function withSerializableRetry<T>(
  prisma: WorkExecutionPrisma,
  operation: (transaction: Prisma.TransactionClient) => Promise<T>,
): Promise<T> {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      return await prisma.$transaction(operation, {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
      });
    } catch (error) {
      if (!isPrismaCode(error, "P2034")) throw error;
      if (attempt === 2) {
        throw conflict(
          "Work execution changed concurrently. Try again.",
          "WORK_EXECUTION_CONFLICT",
        );
      }
    }
  }
  throw conflict("Work execution could not be completed.", "WORK_EXECUTION_CONFLICT");
}

async function technicianProfileIdForUser(
  prisma: WorkExecutionPrisma,
  userId: string,
): Promise<string> {
  const profile = await prisma.technicianProfile.findFirst({
    where: {
      userId,
      deletedAt: null,
      user: { is: { role: "TECHNICIAN", status: "ACTIVE", deletedAt: null } },
    },
    select: { id: true },
  });
  if (!profile) throw notFound("assignment");
  return profile.id;
}

async function requireOwnedWorkOrder(
  prisma: Prisma.TransactionClient | WorkExecutionPrisma,
  workOrderId: string,
  technicianProfileId: string,
  select: Prisma.WorkOrderSelect,
) {
  const workOrder = await prisma.workOrder.findFirst({
    where: {
      id: workOrderId,
      deletedAt: null,
      assignments: {
        some: {
          technicianProfileId,
          status: { in: [...readableAssignmentStatuses] },
        },
      },
    },
    select,
  });
  if (!workOrder) throw notFound("work order");
  return workOrder;
}

async function requireExecutionAppointment(
  transaction: Prisma.TransactionClient,
  workOrderId: string,
  assignmentId: string,
  technicianProfileId: string,
  statuses: readonly AppointmentStatus[],
) {
  const appointment = await transaction.appointment.findFirst({
    where: {
      workOrderId,
      assignmentId,
      technicianProfileId,
      status: { in: [...statuses] },
    },
    select: { id: true, status: true },
    orderBy: [{ startsAt: "asc" }, { id: "asc" }],
  });
  if (!appointment) {
    throw conflict(
      "No active appointment matches the accepted assignment.",
      "EXECUTION_APPOINTMENT_REQUIRED",
    );
  }
  return appointment;
}

function metadataObject(metadata: Prisma.JsonValue): Prisma.JsonObject | undefined {
  if (metadata === null || Array.isArray(metadata) || typeof metadata !== "object")
    return undefined;
  return metadata;
}

function historyEvent(metadata: Prisma.JsonValue): string | undefined {
  const value = metadataObject(metadata)?.event;
  return typeof value === "string" ? value : undefined;
}

function historyNumber(metadata: Prisma.JsonValue, key: string): number | undefined {
  const value = metadataObject(metadata)?.[key];
  return typeof value === "number" && Number.isInteger(value) ? value : undefined;
}

async function executionHistory(
  transaction: Prisma.TransactionClient,
  workOrderId: string,
  changedById: string,
  fromStatus: WorkOrderStatus,
  toStatus: WorkOrderStatus,
) {
  return transaction.workOrderStatusHistory.findMany({
    where: { workOrderId, changedById, fromStatus, toStatus },
    select: { metadata: true, createdAt: true, id: true },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
  });
}

function safeWorkOrder<T extends { attachments: Array<{ sizeBytes: bigint }> }>(workOrder: T) {
  return {
    ...workOrder,
    attachments: workOrder.attachments.map((attachment) => ({
      ...attachment,
      sizeBytes: attachment.sizeBytes.toString(),
    })),
  };
}

export function createWorkExecutionService(dependencies: WorkExecutionDependencies) {
  return {
    async listMine(userId: string, query: TechnicianListQuery) {
      const prisma = dependencies.getPrismaClient();
      const technicianProfileId = await technicianProfileIdForUser(prisma, userId);
      const where: Prisma.WorkOrderWhereInput = {
        deletedAt: null,
        assignments: {
          some: {
            technicianProfileId,
            status: { in: [...readableAssignmentStatuses] },
          },
        },
        ...(query.status ? { status: query.status } : {}),
      };
      const select = technicianExecutionSelect(technicianProfileId, userId);
      const [items, totalItems] = await Promise.all([
        prisma.workOrder.findMany({
          where,
          select,
          orderBy: [{ createdAt: "desc" }, { id: "asc" }],
          skip: (query.page - 1) * query.pageSize,
          take: query.pageSize,
        }),
        prisma.workOrder.count({ where }),
      ]);
      return {
        items,
        page: query.page,
        pageSize: query.pageSize,
        totalItems,
      };
    },
    async getMine(userId: string, workOrderId: string) {
      const technicianProfileId = await technicianProfileIdForUser(
        dependencies.getPrismaClient(),
        userId,
      );
      const workOrder = await requireOwnedWorkOrder(
        dependencies.getPrismaClient(),
        workOrderId,
        technicianProfileId,
        technicianExecutionSelect(technicianProfileId, userId),
      );
      return workOrder;
    },
    async arrive(userId: string, workOrderId: string) {
      const prisma = dependencies.getPrismaClient();
      const technicianProfileId = await technicianProfileIdForUser(prisma, userId);
      return withSerializableRetry(prisma, async (transaction) => {
        const workOrder = await requireOwnedWorkOrder(
          transaction,
          workOrderId,
          technicianProfileId,
          technicianExecutionSelect(technicianProfileId, userId),
        );
        if (workOrder.status !== "SCHEDULED") {
          throw conflict(
            "Arrival can only be recorded for a scheduled work order.",
            "INVALID_WORK_ORDER_TRANSITION",
          );
        }
        const assignment = workOrder.assignments.find(
          (item) => item.status === "ACCEPTED" && item.technicianProfileId === technicianProfileId,
        );
        if (!assignment) throw notFound("assignment");
        await requireExecutionAppointment(
          transaction,
          workOrderId,
          assignment.id,
          technicianProfileId,
          startableAppointmentStatuses,
        );
        const histories = await executionHistory(
          transaction,
          workOrderId,
          userId,
          "SCHEDULED",
          "SCHEDULED",
        );
        if (
          histories.some(
            (history) =>
              historyEvent(history.metadata) === "TECHNICIAN_ARRIVED" &&
              metadataObject(history.metadata)?.assignmentId === assignment.id,
          )
        ) {
          throw conflict("Arrival has already been recorded.", "ARRIVAL_ALREADY_RECORDED");
        }
        await transaction.workOrderStatusHistory.create({
          data: {
            workOrderId,
            fromStatus: "SCHEDULED",
            toStatus: "SCHEDULED",
            changedById: userId,
            note: "Technician arrived.",
            metadata: { event: "TECHNICIAN_ARRIVED", assignmentId: assignment.id },
          },
          select: { id: true },
        });
        return { workOrderId, status: workOrder.status, arrived: true };
      });
    },
    async start(userId: string, workOrderId: string, auditContext?: AuditContext) {
      const auditLogger = dependencies.auditLogger ?? auditService;
      const prisma = dependencies.getPrismaClient();
      const technicianProfileId = await technicianProfileIdForUser(prisma, userId);
      const outcome = await withSerializableRetry(prisma, async (transaction) => {
        const workOrder = await requireOwnedWorkOrder(
          transaction,
          workOrderId,
          technicianProfileId,
          technicianExecutionSelect(technicianProfileId, userId),
        );
        if (workOrder.status !== "SCHEDULED") {
          throw conflict(
            "Only scheduled work orders can be started.",
            "INVALID_WORK_ORDER_TRANSITION",
          );
        }
        const assignment = workOrder.assignments.find(
          (item) => item.status === "ACCEPTED" && item.technicianProfileId === technicianProfileId,
        );
        if (!assignment) throw notFound("assignment");
        const appointment = await requireExecutionAppointment(
          transaction,
          workOrderId,
          assignment.id,
          technicianProfileId,
          startableAppointmentStatuses,
        );
        const arrivalEvents = await executionHistory(
          transaction,
          workOrderId,
          userId,
          "SCHEDULED",
          "SCHEDULED",
        );
        if (
          !arrivalEvents.some(
            (history) =>
              historyEvent(history.metadata) === "TECHNICIAN_ARRIVED" &&
              metadataObject(history.metadata)?.assignmentId === assignment.id,
          )
        ) {
          throw conflict("Record arrival before starting work.", "ARRIVAL_REQUIRED");
        }
        const now = new Date();
        const changed = await transaction.workOrder.updateMany({
          where: { id: workOrderId, status: "SCHEDULED", deletedAt: null },
          data: { status: "IN_PROGRESS", startedAt: now },
        });
        if (changed.count !== 1) {
          throw conflict("The work order changed concurrently.", "WORK_ORDER_EXECUTION_CONFLICT");
        }
        const appointmentChanged = await transaction.appointment.updateMany({
          where: {
            id: appointment.id,
            assignmentId: assignment.id,
            status: { in: [...startableAppointmentStatuses] },
          },
          data: { status: "IN_PROGRESS" },
        });
        if (appointmentChanged.count !== 1) {
          throw conflict("The appointment changed concurrently.", "APPOINTMENT_EXECUTION_CONFLICT");
        }
        await transaction.workOrderStatusHistory.create({
          data: {
            workOrderId,
            fromStatus: "SCHEDULED",
            toStatus: "IN_PROGRESS",
            changedById: userId,
            note: "Technician started work.",
            metadata: { event: "WORK_STARTED", assignmentId: assignment.id },
          },
          select: { id: true },
        });
        return {
          result: { workOrderId, status: "IN_PROGRESS", startedAt: now },
          assignmentId: assignment.id,
          appointmentId: appointment.id,
        };
      });
      await auditLogger.log(
        {
          actorId: auditContext?.actorId ?? userId,
          action: "WORK_ORDER_STARTED",
          entityType: "WorkOrder",
          entityId: workOrderId,
          metadata: {
            previousStatus: "SCHEDULED",
            newStatus: "IN_PROGRESS",
            assignmentId: outcome.assignmentId,
            appointmentId: outcome.appointmentId,
          },
          requestId: auditContext?.requestId ?? null,
          ipAddress: auditContext?.ipAddress ?? null,
        },
        prisma,
      );
      return outcome.result;
    },
    async updateProgress(userId: string, workOrderId: string, input: ProgressInput) {
      const prisma = dependencies.getPrismaClient();
      const technicianProfileId = await technicianProfileIdForUser(prisma, userId);
      return withSerializableRetry(prisma, async (transaction) => {
        const workOrder = await requireOwnedWorkOrder(
          transaction,
          workOrderId,
          technicianProfileId,
          technicianExecutionSelect(technicianProfileId, userId),
        );
        if (workOrder.status !== "IN_PROGRESS") {
          throw conflict(
            "Progress can only be updated while work is in progress.",
            "INVALID_WORK_ORDER_TRANSITION",
          );
        }
        const assignment = workOrder.assignments.find(
          (item) => item.status === "ACCEPTED" && item.technicianProfileId === technicianProfileId,
        );
        if (!assignment) throw notFound("assignment");
        await requireExecutionAppointment(
          transaction,
          workOrderId,
          assignment.id,
          technicianProfileId,
          ["IN_PROGRESS"],
        );
        const history = await executionHistory(
          transaction,
          workOrderId,
          userId,
          "IN_PROGRESS",
          "IN_PROGRESS",
        );
        const previousProgress = history
          .filter((entry) => historyEvent(entry.metadata) === "WORK_PROGRESS")
          .map((entry) => historyNumber(entry.metadata, "progress"))
          .filter((progress) => progress !== undefined)
          .at(-1);
        if (previousProgress !== undefined && input.progress < previousProgress) {
          throw conflict("Work progress cannot move backwards.", "PROGRESS_CANNOT_DECREASE");
        }
        await transaction.workOrderStatusHistory.create({
          data: {
            workOrderId,
            fromStatus: "IN_PROGRESS",
            toStatus: "IN_PROGRESS",
            changedById: userId,
            note: input.note ?? `Work progress updated to ${input.progress}%.`,
            metadata: {
              event: "WORK_PROGRESS",
              assignmentId: assignment.id,
              progress: input.progress,
            },
          },
          select: { id: true },
        });
        return { workOrderId, status: workOrder.status, progress: input.progress };
      });
    },
    async submitReport(userId: string, workOrderId: string, input: ReportInput) {
      const prisma = dependencies.getPrismaClient();
      const technicianProfileId = await technicianProfileIdForUser(prisma, userId);
      return withSerializableRetry(prisma, async (transaction) => {
        const workOrder = await requireOwnedWorkOrder(
          transaction,
          workOrderId,
          technicianProfileId,
          technicianExecutionSelect(technicianProfileId, userId),
        );
        if (workOrder.status !== "IN_PROGRESS") {
          throw conflict(
            "A service report can only be submitted while work is in progress.",
            "INVALID_WORK_ORDER_TRANSITION",
          );
        }
        const assignment = workOrder.assignments.find(
          (item) => item.status === "ACCEPTED" && item.technicianProfileId === technicianProfileId,
        );
        if (!assignment) throw notFound("assignment");
        await requireExecutionAppointment(
          transaction,
          workOrderId,
          assignment.id,
          technicianProfileId,
          ["IN_PROGRESS"],
        );
        return transaction.serviceReport.create({
          data: {
            workOrderId,
            technicianProfileId,
            createdById: userId,
            summary: input.summary,
            ...(input.findings === undefined ? {} : { findings: input.findings }),
            ...(input.recommendations === undefined
              ? {}
              : { recommendations: input.recommendations }),
            ...(input.materialsUsed === undefined ? {} : { materialsUsed: input.materialsUsed }),
          },
          select: reportSelect,
        });
      });
    },
    async complete(userId: string, workOrderId: string, auditContext?: AuditContext) {
      const auditLogger = dependencies.auditLogger ?? auditService;
      const notificationWriter = dependencies.notificationWriter ?? notificationService;
      const prisma = dependencies.getPrismaClient();
      const technicianProfileId = await technicianProfileIdForUser(prisma, userId);
      const outcome = await withSerializableRetry(prisma, async (transaction) => {
        const workOrder = await requireOwnedWorkOrder(
          transaction,
          workOrderId,
          technicianProfileId,
          technicianExecutionSelect(technicianProfileId, userId),
        );
        if (workOrder.status !== "IN_PROGRESS") {
          throw conflict(
            "Only work in progress can be completed.",
            "INVALID_WORK_ORDER_TRANSITION",
          );
        }
        const assignment = workOrder.assignments.find(
          (item) => item.status === "ACCEPTED" && item.technicianProfileId === technicianProfileId,
        );
        if (!assignment) throw notFound("assignment");
        const appointment = await requireExecutionAppointment(
          transaction,
          workOrderId,
          assignment.id,
          technicianProfileId,
          ["IN_PROGRESS"],
        );
        const report = await transaction.serviceReport.findFirst({
          where: { workOrderId, technicianProfileId },
          select: { id: true },
          orderBy: [{ createdAt: "desc" }, { id: "asc" }],
        });
        if (!report) {
          throw conflict(
            "Submit a service report before completing this work order.",
            "SERVICE_REPORT_REQUIRED",
          );
        }
        const now = new Date();
        const workOrderChanged = await transaction.workOrder.updateMany({
          where: { id: workOrderId, status: "IN_PROGRESS", deletedAt: null },
          data: { status: "COMPLETED", completedAt: now },
        });
        if (workOrderChanged.count !== 1) {
          throw conflict("The work order changed concurrently.", "WORK_ORDER_EXECUTION_CONFLICT");
        }
        const appointmentChanged = await transaction.appointment.updateMany({
          where: { id: appointment.id, status: "IN_PROGRESS" },
          data: { status: "COMPLETED" },
        });
        if (appointmentChanged.count !== 1) {
          throw conflict("The appointment changed concurrently.", "APPOINTMENT_EXECUTION_CONFLICT");
        }
        const assignmentChanged = await transaction.assignment.updateMany({
          where: { id: assignment.id, status: "ACCEPTED" },
          data: { status: "COMPLETED", completedAt: now, endedAt: now },
        });
        if (assignmentChanged.count !== 1) {
          throw conflict("The assignment changed concurrently.", "ASSIGNMENT_EXECUTION_CONFLICT");
        }
        await transaction.workOrderStatusHistory.create({
          data: {
            workOrderId,
            fromStatus: "IN_PROGRESS",
            toStatus: "COMPLETED",
            changedById: userId,
            note: "Technician completed work.",
            metadata: { event: "WORK_COMPLETED", assignmentId: assignment.id, reportId: report.id },
          },
          select: { id: true },
        });
        return {
          result: { workOrderId, status: "COMPLETED", completedAt: now },
          assignmentId: assignment.id,
          appointmentId: appointment.id,
          reportId: report.id,
        };
      });
      await auditLogger.log(
        {
          actorId: auditContext?.actorId ?? userId,
          action: "WORK_ORDER_COMPLETED",
          entityType: "WorkOrder",
          entityId: workOrderId,
          metadata: {
            previousStatus: "IN_PROGRESS",
            newStatus: "COMPLETED",
            assignmentId: outcome.assignmentId,
            appointmentId: outcome.appointmentId,
            reportId: outcome.reportId,
          },
          requestId: auditContext?.requestId ?? null,
          ipAddress: auditContext?.ipAddress ?? null,
        },
        prisma,
      );
      const customerUserId = await resolveWorkOrderCustomerUserId(prisma, workOrderId);
      if (customerUserId) {
        await notificationWriter.notify(
          {
            userId: customerUserId,
            type: "WORK_ORDER",
            title: "Work order completed",
            body: "Your scheduled work order has been completed.",
            eventKey: `WORK_ORDER_COMPLETED:${workOrderId}`,
            data: { workOrderId, reportId: outcome.reportId },
          },
          prisma,
        );
      }
      return outcome.result;
    },
    async listReportsMine(userId: string, workOrderId: string) {
      const prisma = dependencies.getPrismaClient();
      const technicianProfileId = await technicianProfileIdForUser(prisma, userId);
      await requireOwnedWorkOrder(
        prisma,
        workOrderId,
        technicianProfileId,
        technicianExecutionSelect(technicianProfileId, userId),
      );
      return prisma.serviceReport.findMany({
        where: { workOrderId, technicianProfileId },
        select: reportSelect,
        orderBy: [{ createdAt: "desc" }, { id: "asc" }],
      });
    },
    async listAdmin(query: AdminListQuery) {
      const prisma = dependencies.getPrismaClient();
      const where: Prisma.WorkOrderWhereInput = {
        deletedAt: null,
        ...(query.status ? { status: query.status } : {}),
        ...(query.search
          ? {
              OR: [
                { serviceNameSnapshot: { contains: query.search, mode: "insensitive" } },
                { workOrderNumber: { contains: query.search, mode: "insensitive" } },
              ],
            }
          : {}),
      };
      const [items, totalItems] = await Promise.all([
        prisma.workOrder.findMany({
          where,
          select: executionWorkOrderSelect,
          orderBy: [{ createdAt: query.sortOrder }, { id: "asc" }],
          skip: (query.page - 1) * query.pageSize,
          take: query.pageSize,
        }),
        prisma.workOrder.count({ where }),
      ]);
      return {
        items: items.map(safeWorkOrder),
        page: query.page,
        pageSize: query.pageSize,
        totalItems,
      };
    },
    async getAdmin(workOrderId: string) {
      const workOrder = await dependencies.getPrismaClient().workOrder.findFirst({
        where: { id: workOrderId, deletedAt: null },
        select: executionWorkOrderSelect,
      });
      if (!workOrder) throw notFound("work order");
      return safeWorkOrder(workOrder);
    },
    async listReportsAdmin(workOrderId: string) {
      const prisma = dependencies.getPrismaClient();
      const workOrder = await prisma.workOrder.findFirst({
        where: { id: workOrderId, deletedAt: null },
        select: { id: true },
      });
      if (!workOrder) throw notFound("work order");
      return prisma.serviceReport.findMany({
        where: { workOrderId },
        select: reportSelect,
        orderBy: [{ createdAt: "desc" }, { id: "asc" }],
      });
    },
    async listAttachmentsAdmin(workOrderId: string) {
      const prisma = dependencies.getPrismaClient();
      const workOrder = await prisma.workOrder.findFirst({
        where: { id: workOrderId, deletedAt: null },
        select: { id: true },
      });
      if (!workOrder) throw notFound("work order");
      const attachments = await prisma.workOrderAttachment.findMany({
        where: { workOrderId },
        select: attachmentSelect,
        orderBy: [{ createdAt: "desc" }, { id: "asc" }],
      });
      return attachments.map((attachment) => ({
        ...attachment,
        sizeBytes: attachment.sizeBytes.toString(),
      }));
    },
  };
}

export const workExecutionService = createWorkExecutionService({ getPrismaClient });
