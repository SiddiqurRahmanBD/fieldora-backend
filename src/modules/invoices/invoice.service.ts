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
  adminInvoiceListQuerySchema,
  customerInvoiceListQuerySchema,
  generateInvoiceSchema,
  updateDraftInvoiceSchema,
} from "./invoice.schemas.js";

type InvoicePrisma = Pick<
  PrismaClient,
  "customerProfile" | "workOrder" | "invoice" | "invoiceLine" | "$transaction"
> &
  AuditLogClient &
  NotificationClient;
type GenerateInvoiceInput = z.output<typeof generateInvoiceSchema>;
type DraftInvoiceUpdate = z.output<typeof updateDraftInvoiceSchema>;
type AdminInvoiceQuery = z.output<typeof adminInvoiceListQuerySchema>;
type CustomerInvoiceQuery = z.output<typeof customerInvoiceListQuerySchema>;
type LineInput = { description: string; quantity: string; unitPrice: string };

export interface InvoiceServiceDependencies {
  getPrismaClient: () => InvoicePrisma;
  auditLogger?: AuditLogWriter;
  notificationWriter?: NotificationWriter;
}

const invoiceLineSelect = {
  id: true,
  description: true,
  quantity: true,
  unitPrice: true,
  lineTotal: true,
  createdAt: true,
} satisfies Prisma.InvoiceLineSelect;

const invoiceSelect = {
  id: true,
  workOrderId: true,
  customerProfileId: true,
  invoiceNumber: true,
  status: true,
  subtotal: true,
  tax: true,
  discountAmount: true,
  total: true,
  paidAmount: true,
  currency: true,
  issuedAt: true,
  dueAt: true,
  paidAt: true,
  createdAt: true,
  updatedAt: true,
  lines: { select: invoiceLineSelect, orderBy: [{ createdAt: "asc" }, { id: "asc" }] },
  workOrder: {
    select: {
      id: true,
      workOrderNumber: true,
      serviceNameSnapshot: true,
      status: true,
    },
  },
  customer: {
    select: {
      id: true,
      user: { select: { id: true, firstName: true, lastName: true, email: true } },
    },
  },
} satisfies Prisma.InvoiceSelect;

type InvoiceRecord = Prisma.InvoiceGetPayload<{ select: typeof invoiceSelect }>;

function notFound(kind: "invoice" | "work order" | "customer profile"): AppError {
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

function invalid(message: string, code: string): AppError {
  return new AppError(message, 400, code);
}

function isPrismaCode(error: unknown, code: string): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === code;
}

async function serializable<T>(
  prisma: InvoicePrisma,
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
        throw conflict("Invoice data changed concurrently. Try again.", "INVOICE_WRITE_CONFLICT");
      }
    }
  }
  throw conflict("The invoice operation could not be completed.", "INVOICE_WRITE_CONFLICT");
}

function money(value: string): Prisma.Decimal {
  return new Prisma.Decimal(value);
}

function checkedCurrency(currency: string): string {
  if (!/^[A-Z]{3}$/.test(currency)) {
    throw conflict(
      "The WorkOrder has no valid historical currency. Invoice generation is blocked.",
      "WORK_ORDER_CURRENCY_UNAVAILABLE",
    );
  }
  return currency;
}

function calculateLines(lines: readonly LineInput[], taxValue: string, discountValue: string) {
  const calculatedLines = lines.map((line) => {
    const quantity = money(line.quantity);
    const unitPrice = money(line.unitPrice);
    if (!quantity.isFinite() || quantity.lte(0)) {
      throw invalid("Invoice line quantity must be greater than zero.", "INVALID_LINE_QUANTITY");
    }
    if (!unitPrice.isFinite() || unitPrice.isNegative()) {
      throw invalid("Invoice line price cannot be negative.", "INVALID_LINE_PRICE");
    }
    const lineTotal = quantity.mul(unitPrice).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
    if (lineTotal.gt("9999999999.99")) {
      throw invalid(
        "Invoice line total exceeds the supported amount.",
        "INVOICE_AMOUNT_OUT_OF_RANGE",
      );
    }
    return { description: line.description, quantity, unitPrice, lineTotal };
  });

  const subtotal = calculatedLines.reduce(
    (sum, line) => sum.plus(line.lineTotal),
    new Prisma.Decimal(0),
  );
  const tax = money(taxValue);
  const discountAmount = money(discountValue);
  const preDiscountTotal = subtotal.plus(tax);
  const total = preDiscountTotal.minus(discountAmount);
  if (subtotal.gt("9999999999.99") || total.gt("9999999999.99")) {
    throw invalid("Invoice total exceeds the supported amount.", "INVOICE_AMOUNT_OUT_OF_RANGE");
  }
  if (discountAmount.gt(preDiscountTotal)) {
    throw invalid("Discount cannot exceed subtotal plus tax.", "INVALID_INVOICE_DISCOUNT");
  }
  return { lines: calculatedLines, subtotal, tax, discountAmount, total };
}

function serializeInvoice(invoice: InvoiceRecord) {
  return {
    ...invoice,
    subtotal: invoice.subtotal.toFixed(2),
    tax: invoice.tax.toFixed(2),
    discountAmount: invoice.discountAmount.toFixed(2),
    total: invoice.total.toFixed(2),
    paidAmount: invoice.paidAmount.toFixed(2),
    lines: invoice.lines.map((line) => ({
      ...line,
      quantity: line.quantity.toFixed(3),
      unitPrice: line.unitPrice.toFixed(2),
      lineTotal: line.lineTotal.toFixed(2),
    })),
  };
}

function orderBy(
  sortBy: AdminInvoiceQuery["sortBy"] | CustomerInvoiceQuery["sortBy"],
  sortOrder: "asc" | "desc",
) {
  switch (sortBy) {
    case "issuedAt":
      return { issuedAt: sortOrder } as const;
    case "dueAt":
      return { dueAt: sortOrder } as const;
    case "total":
      return { total: sortOrder } as const;
    default:
      return { createdAt: sortOrder } as const;
  }
}

async function customerProfileId(prisma: InvoicePrisma, userId: string): Promise<string> {
  const profile = await prisma.customerProfile.findUnique({
    where: { userId },
    select: { id: true },
  });
  if (!profile) throw notFound("customer profile");
  return profile.id;
}

async function ownedInvoice(
  prisma: InvoicePrisma,
  invoiceId: string,
  customerId: string,
): Promise<InvoiceRecord> {
  const invoice = await prisma.invoice.findFirst({
    where: { id: invoiceId, customerProfileId: customerId },
    select: invoiceSelect,
  });
  if (!invoice) throw notFound("invoice");
  return invoice;
}

export function createInvoiceService(dependencies: InvoiceServiceDependencies) {
  const auditLogger = dependencies.auditLogger ?? auditService;
  const notificationWriter = dependencies.notificationWriter ?? notificationService;
  return {
    async generate(workOrderId: string, input: GenerateInvoiceInput, auditContext?: AuditContext) {
      const prisma = dependencies.getPrismaClient();
      try {
        const result = await serializable(prisma, async (transaction) => {
          const workOrder = await transaction.workOrder.findUnique({
            where: { id: workOrderId },
            select: {
              id: true,
              customerId: true,
              serviceNameSnapshot: true,
              agreedPrice: true,
              currency: true,
              status: true,
              cancelledAt: true,
              deletedAt: true,
              invoice: { select: { id: true } },
            },
          });
          if (!workOrder || workOrder.deletedAt) throw notFound("work order");
          if (workOrder.invoice) {
            throw conflict(
              "An invoice already exists for this WorkOrder.",
              "INVOICE_ALREADY_EXISTS",
            );
          }
          if (workOrder.status !== "COMPLETED" || workOrder.cancelledAt !== null) {
            throw conflict(
              "Only a completed, non-cancelled WorkOrder can be invoiced.",
              "WORK_ORDER_NOT_INVOICEABLE",
            );
          }
          if (
            !workOrder.agreedPrice ||
            !workOrder.agreedPrice.isFinite() ||
            workOrder.agreedPrice.isNegative() ||
            !workOrder.serviceNameSnapshot.trim()
          ) {
            throw conflict(
              "Historical WorkOrder pricing is unavailable. Invoice generation is blocked.",
              "WORK_ORDER_PRICING_UNAVAILABLE",
            );
          }
          const currency = checkedCurrency(workOrder.currency);
          const lines: LineInput[] = [
            {
              description: workOrder.serviceNameSnapshot,
              quantity: "1",
              unitPrice: workOrder.agreedPrice.toFixed(2),
            },
            ...input.additionalLines,
          ];
          const amounts = calculateLines(lines, input.tax, input.discountAmount);
          const invoice = await transaction.invoice.create({
            data: {
              workOrderId,
              customerProfileId: workOrder.customerId,
              invoiceNumber: `INV-${randomUUID().replaceAll("-", "").slice(0, 24).toUpperCase()}`,
              status: "DRAFT",
              subtotal: amounts.subtotal,
              tax: amounts.tax,
              discountAmount: amounts.discountAmount,
              total: amounts.total,
              paidAmount: new Prisma.Decimal(0),
              currency,
              ...(input.dueAt === undefined ? {} : { dueAt: new Date(input.dueAt) }),
              lines: {
                create: amounts.lines.map((line) => ({
                  description: line.description,
                  quantity: line.quantity,
                  unitPrice: line.unitPrice,
                  lineTotal: line.lineTotal,
                })),
              },
            },
            select: invoiceSelect,
          });
          return serializeInvoice(invoice);
        });
        await auditLogger.log(
          {
            actorId: auditContext?.actorId ?? null,
            action: "INVOICE_CREATED",
            entityType: "Invoice",
            entityId: result.id,
            metadata: {
              workOrderId,
              invoiceNumber: result.invoiceNumber,
              status: result.status,
              total: result.total,
              currency: result.currency,
            },
            requestId: auditContext?.requestId ?? null,
            ipAddress: auditContext?.ipAddress ?? null,
          },
          prisma,
        );
        const customerUserId =
          result.customer?.user?.id ??
          (await resolveCustomerUserId(prisma, result.customerProfileId));
        if (customerUserId) {
          await notificationWriter.notify(
            {
              userId: customerUserId,
              type: "INVOICE",
              title: "Invoice created",
              body: `Draft invoice ${result.invoiceNumber} has been created for your completed work order.`,
              eventKey: `INVOICE_CREATED:${result.id}`,
              data: {
                invoiceId: result.id,
                workOrderId,
                invoiceNumber: result.invoiceNumber,
                status: result.status,
              },
            },
            prisma,
          );
        }
        return result;
      } catch (error) {
        if (isPrismaCode(error, "P2002")) {
          throw conflict("An invoice already exists for this WorkOrder.", "INVOICE_ALREADY_EXISTS");
        }
        throw error;
      }
    },
    async listAdmin(query: AdminInvoiceQuery) {
      const prisma = dependencies.getPrismaClient();
      const where: Prisma.InvoiceWhereInput = {
        ...(query.status ? { status: query.status } : {}),
        ...(query.customerProfileId ? { customerProfileId: query.customerProfileId } : {}),
        ...(query.search ? { invoiceNumber: { contains: query.search, mode: "insensitive" } } : {}),
      };
      const [invoices, totalItems] = await Promise.all([
        prisma.invoice.findMany({
          where,
          select: invoiceSelect,
          orderBy: [orderBy(query.sortBy, query.sortOrder), { id: "asc" }],
          skip: (query.page - 1) * query.pageSize,
          take: query.pageSize,
        }),
        prisma.invoice.count({ where }),
      ]);
      return {
        items: invoices.map(serializeInvoice),
        page: query.page,
        pageSize: query.pageSize,
        totalItems,
      };
    },
    async getAdmin(invoiceId: string) {
      const invoice = await dependencies.getPrismaClient().invoice.findUnique({
        where: { id: invoiceId },
        select: invoiceSelect,
      });
      if (!invoice) throw notFound("invoice");
      return serializeInvoice(invoice);
    },
    async updateDraft(invoiceId: string, input: DraftInvoiceUpdate) {
      const prisma = dependencies.getPrismaClient();
      return serializable(prisma, async (transaction) => {
        const invoice = await transaction.invoice.findUnique({
          where: { id: invoiceId },
          select: {
            id: true,
            status: true,
            subtotal: true,
            tax: true,
            discountAmount: true,
            lines: { select: invoiceLineSelect, orderBy: [{ createdAt: "asc" }, { id: "asc" }] },
          },
        });
        if (!invoice) throw notFound("invoice");
        if (invoice.status !== "DRAFT") {
          throw conflict("Only draft invoices may be edited.", "INVOICE_NOT_EDITABLE");
        }
        const lines: LineInput[] = input.lines
          ? input.lines
          : invoice.lines.map((line) => ({
              description: line.description,
              quantity: line.quantity.toString(),
              unitPrice: line.unitPrice.toFixed(2),
            }));
        const tax = input.tax ?? invoice.tax.toFixed(2);
        const discountAmount = input.discountAmount ?? invoice.discountAmount.toFixed(2);
        const amounts = calculateLines(lines, tax, discountAmount);
        const changed = await transaction.invoice.updateMany({
          where: { id: invoiceId, status: "DRAFT" },
          data: {
            subtotal: amounts.subtotal,
            tax: amounts.tax,
            discountAmount: amounts.discountAmount,
            total: amounts.total,
            ...(input.dueAt === undefined
              ? {}
              : { dueAt: input.dueAt === null ? null : new Date(input.dueAt) }),
          },
        });
        if (changed.count !== 1) {
          throw conflict("The invoice changed concurrently.", "INVOICE_WRITE_CONFLICT");
        }
        if (input.lines) {
          await transaction.invoiceLine.deleteMany({ where: { invoiceId } });
          await transaction.invoiceLine.createMany({
            data: amounts.lines.map((line) => ({
              invoiceId,
              description: line.description,
              quantity: line.quantity,
              unitPrice: line.unitPrice,
              lineTotal: line.lineTotal,
            })),
          });
        }
        const updated = await transaction.invoice.findUnique({
          where: { id: invoiceId },
          select: invoiceSelect,
        });
        if (!updated) throw notFound("invoice");
        return serializeInvoice(updated);
      });
    },
    async finalize(invoiceId: string, auditContext?: AuditContext) {
      const prisma = dependencies.getPrismaClient();
      const finalized = await serializable(prisma, async (transaction) => {
        const changed = await transaction.invoice.updateMany({
          where: { id: invoiceId, status: "DRAFT" },
          data: { status: "UNPAID", issuedAt: new Date() },
        });
        if (changed.count !== 1) {
          const invoice = await transaction.invoice.findUnique({
            where: { id: invoiceId },
            select: { id: true },
          });
          if (!invoice) throw notFound("invoice");
          throw conflict("Only draft invoices can be finalized.", "INVOICE_NOT_FINALIZABLE");
        }
        const invoice = await transaction.invoice.findUnique({
          where: { id: invoiceId },
          select: invoiceSelect,
        });
        if (!invoice) throw notFound("invoice");
        return serializeInvoice(invoice);
      });
      await auditLogger.log(
        {
          actorId: auditContext?.actorId ?? null,
          action: "INVOICE_FINALIZED",
          entityType: "Invoice",
          entityId: finalized.id,
          metadata: {
            invoiceNumber: finalized.invoiceNumber,
            previousStatus: "DRAFT",
            newStatus: "UNPAID",
            total: finalized.total,
            currency: finalized.currency,
          },
          requestId: auditContext?.requestId ?? null,
          ipAddress: auditContext?.ipAddress ?? null,
        },
        prisma,
      );
      const finalizedCustomerUserId =
        finalized.customer?.user?.id ??
        (await resolveCustomerUserId(prisma, finalized.customerProfileId));
      if (finalizedCustomerUserId) {
        await notificationWriter.notify(
          {
            userId: finalizedCustomerUserId,
            type: "INVOICE",
            title: "Invoice finalized",
            body: `Invoice ${finalized.invoiceNumber} for ${finalized.currency} ${finalized.total} is ready for payment.`,
            eventKey: `INVOICE_FINALIZED:${finalized.id}`,
            data: {
              invoiceId: finalized.id,
              invoiceNumber: finalized.invoiceNumber,
              total: finalized.total,
              currency: finalized.currency,
            },
          },
          prisma,
        );
      }
      return finalized;
    },
    async cancel(invoiceId: string, auditContext?: AuditContext) {
      const prisma = dependencies.getPrismaClient();
      const { cancelled, previousStatus } = await serializable(prisma, async (transaction) => {
        const invoice = await transaction.invoice.findUnique({
          where: { id: invoiceId },
          select: {
            id: true,
            status: true,
            paidAmount: true,
            payments: {
              where: {
                status: {
                  in: ["PENDING", "PROCESSING", "SUCCEEDED", "REFUNDED", "PARTIALLY_REFUNDED"],
                },
              },
              select: { id: true },
              take: 1,
            },
          },
        });
        if (!invoice) throw notFound("invoice");
        if (invoice.status === "CANCELLED") {
          throw conflict("The invoice is already cancelled.", "INVOICE_ALREADY_CANCELLED");
        }
        if (
          invoice.status === "PAID" ||
          invoice.status === "PARTIALLY_PAID" ||
          invoice.paidAmount.gt(0) ||
          invoice.payments.length > 0
        ) {
          throw conflict(
            "An invoice with active or successful payment history cannot be cancelled.",
            "INVOICE_HAS_PAYMENT_HISTORY",
          );
        }
        const changed = await transaction.invoice.updateMany({
          where: {
            id: invoiceId,
            status: { in: ["DRAFT", "UNPAID", "OVERDUE"] },
            paidAmount: new Prisma.Decimal(0),
          },
          data: { status: "CANCELLED" },
        });
        if (changed.count !== 1) {
          throw conflict("The invoice changed concurrently.", "INVOICE_WRITE_CONFLICT");
        }
        const updated = await transaction.invoice.findUnique({
          where: { id: invoiceId },
          select: invoiceSelect,
        });
        if (!updated) throw notFound("invoice");
        return { cancelled: serializeInvoice(updated), previousStatus: invoice.status };
      });
      await auditLogger.log(
        {
          actorId: auditContext?.actorId ?? null,
          action: "INVOICE_CANCELLED",
          entityType: "Invoice",
          entityId: cancelled.id,
          metadata: {
            invoiceNumber: cancelled.invoiceNumber,
            previousStatus,
            newStatus: "CANCELLED",
          },
          requestId: auditContext?.requestId ?? null,
          ipAddress: auditContext?.ipAddress ?? null,
        },
        prisma,
      );
      return cancelled;
    },
    async listMine(userId: string, query: CustomerInvoiceQuery) {
      const prisma = dependencies.getPrismaClient();
      const customerId = await customerProfileId(prisma, userId);
      const where: Prisma.InvoiceWhereInput = {
        customerProfileId: customerId,
        ...(query.status ? { status: query.status } : {}),
      };
      const [invoices, totalItems] = await Promise.all([
        prisma.invoice.findMany({
          where,
          select: invoiceSelect,
          orderBy: [orderBy(query.sortBy, query.sortOrder), { id: "asc" }],
          skip: (query.page - 1) * query.pageSize,
          take: query.pageSize,
        }),
        prisma.invoice.count({ where }),
      ]);
      return {
        items: invoices.map(serializeInvoice),
        page: query.page,
        pageSize: query.pageSize,
        totalItems,
      };
    },
    async getMine(userId: string, invoiceId: string) {
      const prisma = dependencies.getPrismaClient();
      const customerId = await customerProfileId(prisma, userId);
      return serializeInvoice(await ownedInvoice(prisma, invoiceId, customerId));
    },
  };
}

export const invoiceService = createInvoiceService({ getPrismaClient });
