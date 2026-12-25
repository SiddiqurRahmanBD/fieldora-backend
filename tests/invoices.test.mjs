import assert from "node:assert/strict";
import { test } from "node:test";
import { Prisma } from "@prisma/client";
import { createAuthenticationMiddleware } from "../dist/middleware/authenticate.js";
import { authorizeRoles } from "../dist/middleware/authorize.js";
import {
  adminInvoiceListQuerySchema,
  customerInvoiceListQuerySchema,
  generateInvoiceSchema,
  invoiceLineInputSchema,
  updateDraftInvoiceSchema,
} from "../dist/modules/invoices/invoice.schemas.js";
import { createInvoiceService } from "../dist/modules/invoices/invoice.service.js";
import { AppError } from "../dist/shared/errors/app-error.js";

const workOrderId = "f08ef00e-a282-49f7-9bc3-7f6385ec2763";
const invoiceId = "81890465-c111-450f-a8e8-057a4cc9d0d6";
const customerId = "bf6d6691-b558-4a34-89c8-8bd722d5e7aa";
const userId = "8a55fb31-5b7a-4ef1-92c5-26ef1a8ae034";

function decimal(value) {
  return value instanceof Prisma.Decimal ? value : new Prisma.Decimal(value);
}

function createHarness(overrides = {}) {
  const calls = {};
  const state = {
    workOrder: {
      id: workOrderId,
      customerId,
      serviceNameSnapshot: "Historical plumbing service",
      agreedPrice: decimal("100.00"),
      currency: "USD",
      status: "COMPLETED",
      cancelledAt: null,
      deletedAt: null,
      invoice: null,
    },
    invoices: [],
    payments: [],
    transactionCount: 0,
    failTransactions: 0,
    ...overrides,
  };
  if (state.workOrder.agreedPrice !== null)
    state.workOrder.agreedPrice = decimal(state.workOrder.agreedPrice);
  let transactionQueue = Promise.resolve();

  function selectedInvoice(invoice) {
    if (!invoice) return null;
    return {
      ...invoice,
      lines: [...invoice.lines].sort(
        (left, right) => left.createdAt - right.createdAt || left.id.localeCompare(right.id),
      ),
      workOrder: {
        id: state.workOrder.id,
        workOrderNumber: "WO-14-1",
        serviceNameSnapshot: state.workOrder.serviceNameSnapshot,
        status: state.workOrder.status,
      },
      customer: {
        id: customerId,
        user: { id: userId, firstName: "Cora", lastName: "Customer", email: "cora@example.test" },
      },
    };
  }

  const prisma = {
    customerProfile: {
      async findUnique(args) {
        calls.customerFindUnique = args;
        return args.where.userId === userId ? { id: customerId } : null;
      },
    },
    workOrder: {
      async findUnique(args) {
        calls.workOrderFindUnique = args;
        if (args.where.id !== state.workOrder.id) return null;
        return { ...state.workOrder, invoice: state.workOrder.invoice };
      },
    },
    invoice: {
      async create(args) {
        calls.invoiceCreate = args;
        if (state.invoices.some((item) => item.workOrderId === args.data.workOrderId)) {
          const error = new Error("unique WorkOrder invoice constraint");
          error.code = "P2002";
          throw error;
        }
        const invoice = {
          id: invoiceId,
          ...args.data,
          subtotal: decimal(args.data.subtotal),
          tax: decimal(args.data.tax),
          discountAmount: decimal(args.data.discountAmount),
          total: decimal(args.data.total),
          paidAmount: decimal(args.data.paidAmount),
          createdAt: new Date("2026-01-01T00:00:00.000Z"),
          updatedAt: new Date("2026-01-01T00:00:00.000Z"),
          issuedAt: args.data.issuedAt ?? null,
          dueAt: args.data.dueAt ?? null,
          paidAt: null,
          lines: args.data.lines.create.map((line, index) => ({
            id: `line-${index + 1}`,
            ...line,
            quantity: decimal(line.quantity),
            unitPrice: decimal(line.unitPrice),
            lineTotal: decimal(line.lineTotal),
            createdAt: new Date(index),
          })),
        };
        state.invoices.push(invoice);
        state.workOrder.invoice = { id: invoice.id };
        return selectedInvoice(invoice);
      },
      async findUnique(args) {
        calls.invoiceFindUnique = args;
        const invoice = state.invoices.find((item) => item.id === args.where.id);
        const selected = selectedInvoice(invoice);
        if (!selected || !args.select?.payments) return selected;
        return {
          ...selected,
          payments: state.payments
            .filter(
              (payment) =>
                payment.invoiceId === invoice.id &&
                args.select.payments.where.status.in.includes(payment.status),
            )
            .slice(0, args.select.payments.take),
        };
      },
      async findFirst(args) {
        calls.invoiceFindFirst = args;
        return selectedInvoice(
          state.invoices.find(
            (item) =>
              item.id === args.where.id && item.customerProfileId === args.where.customerProfileId,
          ),
        );
      },
      async findMany(args) {
        calls.invoiceFindMany = args;
        return state.invoices
          .filter((item) => {
            const where = args.where;
            if (where.customerProfileId && item.customerProfileId !== where.customerProfileId)
              return false;
            if (where.status && item.status !== where.status) return false;
            if (
              where.invoiceNumber &&
              !item.invoiceNumber.toLowerCase().includes(where.invoiceNumber.contains.toLowerCase())
            ) {
              return false;
            }
            if (where.customerProfileId && item.customerProfileId !== where.customerProfileId)
              return false;
            return true;
          })
          .slice(args.skip, args.skip + args.take)
          .map(selectedInvoice);
      },
      async count(args) {
        calls.invoiceCount = args;
        return state.invoices.filter((item) => {
          if (
            args.where.customerProfileId &&
            item.customerProfileId !== args.where.customerProfileId
          )
            return false;
          if (args.where.status && item.status !== args.where.status) return false;
          return true;
        }).length;
      },
      async updateMany(args) {
        calls.invoiceUpdateMany = args;
        const invoice = state.invoices.find((item) => item.id === args.where.id);
        const allowedStatuses =
          typeof args.where.status === "string" ? [args.where.status] : args.where.status?.in;
        if (
          !invoice ||
          (allowedStatuses && !allowedStatuses.includes(invoice.status)) ||
          (args.where.paidAmount && !invoice.paidAmount.eq(args.where.paidAmount))
        ) {
          return { count: 0 };
        }
        Object.assign(invoice, args.data);
        if (args.data.subtotal !== undefined) invoice.subtotal = decimal(args.data.subtotal);
        if (args.data.tax !== undefined) invoice.tax = decimal(args.data.tax);
        if (args.data.discountAmount !== undefined)
          invoice.discountAmount = decimal(args.data.discountAmount);
        if (args.data.total !== undefined) invoice.total = decimal(args.data.total);
        invoice.updatedAt = new Date();
        return { count: 1 };
      },
    },
    invoiceLine: {
      async deleteMany(args) {
        calls.invoiceLineDeleteMany = args;
        const invoice = state.invoices.find((item) => item.id === args.where.invoiceId);
        if (invoice) invoice.lines = [];
        return { count: 1 };
      },
      async createMany(args) {
        calls.invoiceLineCreateMany = args;
        const invoice = state.invoices.find((item) => item.id === args.data[0]?.invoiceId);
        if (invoice) {
          invoice.lines = args.data.map((line, index) => ({
            id: `updated-line-${index + 1}`,
            description: line.description,
            quantity: decimal(line.quantity),
            unitPrice: decimal(line.unitPrice),
            lineTotal: decimal(line.lineTotal),
            createdAt: new Date(index),
          }));
        }
        return { count: args.data.length };
      },
    },
    async $transaction(operation) {
      const previous = transactionQueue;
      let release;
      transactionQueue = new Promise((resolve) => {
        release = resolve;
      });
      await previous;
      state.transactionCount += 1;
      let snapshot;
      try {
        snapshot = {
          workOrder: {
            ...state.workOrder,
            agreedPrice:
              state.workOrder.agreedPrice === null ? null : decimal(state.workOrder.agreedPrice),
            cancelledAt: state.workOrder.cancelledAt ? new Date(state.workOrder.cancelledAt) : null,
            deletedAt: state.workOrder.deletedAt ? new Date(state.workOrder.deletedAt) : null,
            invoice: state.workOrder.invoice ? { ...state.workOrder.invoice } : null,
          },
          invoices: state.invoices.map((invoice) => ({
            ...invoice,
            subtotal: decimal(invoice.subtotal),
            tax: decimal(invoice.tax),
            discountAmount: decimal(invoice.discountAmount),
            total: decimal(invoice.total),
            paidAmount: decimal(invoice.paidAmount),
            lines: invoice.lines.map((line) => ({
              ...line,
              quantity: decimal(line.quantity),
              unitPrice: decimal(line.unitPrice),
              lineTotal: decimal(line.lineTotal),
            })),
          })),
          payments: state.payments.map((payment) => ({ ...payment })),
        };
        if (state.failTransactions > 0) {
          state.failTransactions -= 1;
          const error = new Error("simulated serialization failure");
          error.code = "P2034";
          throw error;
        }
        return await operation(prisma);
      } catch (error) {
        if (snapshot) Object.assign(state, snapshot);
        throw error;
      } finally {
        release();
      }
    },
  };
  return { state, calls, service: createInvoiceService({ getPrismaClient: () => prisma }) };
}

test("completed WorkOrder generates a draft invoice from historical Decimal price and currency", async () => {
  const harness = createHarness();
  const result = await harness.service.generate(workOrderId, {
    additionalLines: [{ description: "Sealant", quantity: "0.333", unitPrice: "3.00" }],
    tax: "2.00",
    discountAmount: "3.00",
  });

  assert.equal(result.status, "DRAFT");
  assert.equal(result.currency, "USD");
  assert.equal(result.subtotal, "101.00");
  assert.equal(result.tax, "2.00");
  assert.equal(result.discountAmount, "3.00");
  assert.equal(result.total, "100.00");
  assert.equal(result.lines[0].unitPrice, "100.00");
  assert.equal(result.lines[1].lineTotal, "1.00");
  assert.equal(result.lines[1].quantity, "0.333");
  assert.equal(harness.calls.invoiceCreate.data.lines.create.length, 2);
  assert.equal(harness.calls.invoiceCreate.data.currency, "USD");
  assert.equal(harness.calls.invoiceCreate.data.customerProfileId, customerId);
});

test("invoice generation rejects non-completed, cancelled, and deleted WorkOrders", async () => {
  for (const overrides of [
    { status: "IN_PROGRESS" },
    { status: "CANCELLED" },
    { status: "COMPLETED", cancelledAt: new Date() },
    { status: "COMPLETED", deletedAt: new Date() },
  ]) {
    const harness = createHarness({
      workOrder: { ...createHarness().state.workOrder, ...overrides },
    });
    await assert.rejects(
      harness.service.generate(workOrderId, generateInvoiceSchema.parse({})),
      (error) => error instanceof AppError,
    );
    assert.equal(harness.state.invoices.length, 0);
  }
});

test("invoice generation fails closed when historical price or currency is unavailable", async () => {
  for (const workOrder of [
    { ...createHarness().state.workOrder, agreedPrice: null },
    { ...createHarness().state.workOrder, currency: "usd" },
  ]) {
    const harness = createHarness({ workOrder });
    await assert.rejects(
      harness.service.generate(workOrderId, generateInvoiceSchema.parse({})),
      (error) =>
        error instanceof AppError &&
        ["WORK_ORDER_PRICING_UNAVAILABLE", "WORK_ORDER_CURRENCY_UNAVAILABLE"].includes(error.code),
    );
    assert.equal(harness.state.invoices.length, 0);
  }
});

test("duplicate invoice generation conflicts and concurrent requests create at most one invoice", async () => {
  const harness = createHarness();
  const results = await Promise.allSettled([
    harness.service.generate(workOrderId, generateInvoiceSchema.parse({})),
    harness.service.generate(workOrderId, generateInvoiceSchema.parse({})),
  ]);
  assert.equal(results.filter((result) => result.status === "fulfilled").length, 1);
  assert.equal(results.filter((result) => result.status === "rejected").length, 1);
  assert.equal(harness.state.invoices.length, 1);
  const error = results.find((result) => result.status === "rejected").reason;
  assert.ok(error instanceof AppError);
  assert.equal(error.code, "INVOICE_ALREADY_EXISTS");
});

test("line validation rejects non-positive quantities, negative prices, and client totals", () => {
  assert.equal(
    invoiceLineInputSchema.safeParse({
      description: "Labor",
      quantity: "1.250",
      unitPrice: "12.34",
    }).success,
    true,
  );
  assert.equal(
    invoiceLineInputSchema.safeParse({ description: "Labor", quantity: "0", unitPrice: "12.34" })
      .success,
    true,
  );
  assert.equal(
    invoiceLineInputSchema.safeParse({ description: "Labor", quantity: "1", unitPrice: "-1.00" })
      .success,
    false,
  );
  assert.equal(
    invoiceLineInputSchema.safeParse({ description: "Labor", quantity: "1", unitPrice: "1.001" })
      .success,
    false,
  );
  assert.equal(
    generateInvoiceSchema.safeParse({
      additionalLines: [
        { description: "Labor", quantity: "1", unitPrice: "2.00", lineTotal: "0.01" },
      ],
    }).success,
    false,
  );
  assert.equal(updateDraftInvoiceSchema.safeParse({ status: "PAID" }).success, false);
});

test("draft invoice updates recalculate line and invoice totals with Decimal and preserve finalized invoices", async () => {
  const harness = createHarness();
  const created = await harness.service.generate(workOrderId, generateInvoiceSchema.parse({}));
  const updated = await harness.service.updateDraft(created.id, {
    lines: [
      { description: "Labor", quantity: "1.125", unitPrice: "10.00" },
      { description: "Material", quantity: "2", unitPrice: "1.25" },
    ],
    tax: "0.75",
    discountAmount: "1.00",
  });
  assert.equal(updated.subtotal, "13.75");
  assert.equal(updated.total, "13.50");
  assert.equal(updated.lines[0].lineTotal, "11.25");
  const finalized = await harness.service.finalize(created.id);
  assert.equal(finalized.status, "UNPAID");
  assert.ok(finalized.issuedAt);
  await assert.rejects(
    harness.service.updateDraft(created.id, { tax: "1.00" }),
    (error) => error instanceof AppError && error.code === "INVOICE_NOT_EDITABLE",
  );
});

test("invoice cancellation is allowed without paid history and rejected after successful payment", async () => {
  const cancelledHarness = createHarness();
  const created = await cancelledHarness.service.generate(
    workOrderId,
    generateInvoiceSchema.parse({}),
  );
  const cancelled = await cancelledHarness.service.cancel(created.id);
  assert.equal(cancelled.status, "CANCELLED");
  assert.equal(cancelledHarness.state.invoices.length, 1);

  const paidHarness = createHarness();
  const paidInvoice = await paidHarness.service.generate(
    workOrderId,
    generateInvoiceSchema.parse({}),
  );
  paidHarness.state.payments.push({ invoiceId: paidInvoice.id, status: "SUCCEEDED" });
  await assert.rejects(
    paidHarness.service.cancel(paidInvoice.id),
    (error) => error instanceof AppError && error.code === "INVOICE_HAS_PAYMENT_HISTORY",
  );
  assert.equal(paidHarness.state.invoices[0].status, "DRAFT");
});

test("customer invoice listing and retrieval are scoped to authenticated customer profile", async () => {
  const harness = createHarness();
  await harness.service.generate(workOrderId, generateInvoiceSchema.parse({}));
  const result = await harness.service.listMine(userId, customerInvoiceListQuerySchema.parse({}));
  assert.equal(harness.calls.invoiceFindMany.where.customerProfileId, customerId);
  assert.equal(result.items.length, 1);
  assert.equal((await harness.service.getMine(userId, invoiceId)).id, invoiceId);
  await assert.rejects(
    harness.service.getMine("c646550d-e3c7-4bf0-aae1-a112ec461f12", invoiceId),
    (error) => error instanceof AppError && error.statusCode === 404,
  );
});

test("invoice list schemas enforce pagination, filters, and sorting allowlists", () => {
  assert.equal(
    adminInvoiceListQuerySchema.safeParse({ page: "2", pageSize: "50", sortBy: "total" }).success,
    true,
  );
  assert.equal(
    adminInvoiceListQuerySchema.safeParse({ sortBy: "providerSessionId" }).success,
    false,
  );
  assert.equal(customerInvoiceListQuerySchema.safeParse({ page: "0" }).success, false);
  assert.equal(
    customerInvoiceListQuerySchema.safeParse({ customerProfileId: customerId }).success,
    false,
  );
});

test("authentication and role middleware protect customer and admin invoice routes", async () => {
  const authenticate = createAuthenticationMiddleware(() => ({}));
  let authenticationError;
  await authenticate({ get: () => undefined }, {}, (error) => {
    authenticationError = error;
  });
  assert.ok(authenticationError instanceof AppError);
  assert.equal(authenticationError.statusCode, 401);

  for (const [role, allowed, expected] of [
    ["ADMIN", "CUSTOMER", false],
    ["CUSTOMER", "ADMIN", false],
    ["TECHNICIAN", "CUSTOMER", false],
    ["CUSTOMER", "CUSTOMER", true],
    ["ADMIN", "ADMIN", true],
  ]) {
    let error;
    authorizeRoles(allowed)({ authenticatedUser: { id: userId, role } }, {}, (nextError) => {
      error = nextError;
    });
    assert.equal(error === undefined, expected, `${role} against ${allowed}`);
    if (!expected) assert.equal(error.statusCode, 403);
  }
});

test("Serializable invoice retry remains bounded", async () => {
  const harness = createHarness({ failTransactions: 3 });
  await assert.rejects(
    harness.service.generate(workOrderId, generateInvoiceSchema.parse({})),
    (error) => error instanceof AppError && error.code === "INVOICE_WRITE_CONFLICT",
  );
  assert.equal(harness.state.transactionCount, 3);
  assert.equal(harness.state.invoices.length, 0);
});
