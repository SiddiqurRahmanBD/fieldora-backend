import assert from "node:assert/strict";
import { test } from "node:test";
import { Prisma } from "@prisma/client";
import { validateEnvironmentConfiguration } from "../dist/config/env.js";
import { authorizeRoles } from "../dist/middleware/authorize.js";
import {
  adminPaymentListQuerySchema,
  customerPaymentListQuerySchema,
} from "../dist/modules/payments/payment.schemas.js";
import {
  createPaymentService,
  stripeAmountInMinorUnits,
} from "../dist/modules/payments/payment.service.js";
import { AppError } from "../dist/shared/errors/app-error.js";

const customerId = "bf6d6691-b558-4a34-89c8-8bd722d5e7aa";
const otherCustomerId = "44444444-4444-4444-8444-444444444444";
const userId = "8a55fb31-5b7a-4ef1-92c5-26ef1a8ae034";
const invoiceId = "81890465-c111-450f-a8e8-057a4cc9d0d6";
const paymentId = "0a3e96af-b631-4acf-a70e-16aaf6389a0a";

function decimal(value) {
  return value instanceof Prisma.Decimal ? value : new Prisma.Decimal(value);
}

function createHarness({
  invoice = {},
  existingPayments = [],
  checkoutFailures = 0,
  onCheckoutCreate,
  sessionStatus = "open",
  sessionOverrides = {},
  uniqueIndexConflict = false,
} = {}) {
  const calls = { checkout: [], events: [], retrieve: [], createdSessions: 0 };
  const sessionsByKey = new Map();
  const state = {
    invoice: {
      id: invoiceId,
      customerProfileId: customerId,
      status: "UNPAID",
      total: decimal("100.00"),
      paidAmount: decimal("0.00"),
      currency: "USD",
      paidAt: null,
      ...invoice,
    },
    payments: existingPayments.map((payment) => ({
      id: paymentId,
      invoiceId,
      customerProfileId: customerId,
      provider: "STRIPE",
      status: "PROCESSING",
      currency: "USD",
      providerSessionId: "cs_test_123",
      providerPaymentId: "pi_test_123",
      idempotencyKey: "test-idempotency",
      createdAt: new Date("2026-01-01T00:00:00.000Z"),
      updatedAt: new Date("2026-01-01T00:00:00.000Z"),
      paidAt: null,
      ...payment,
      amount: decimal(payment.amount ?? "100.00"),
    })),
    events: [],
    queue: Promise.resolve(),
  };
  const prisma = {
    customerProfile: {
      async findUnique(args) {
        return args.where.userId === userId ? { id: customerId } : null;
      },
    },
    invoice: {
      async findFirst(args) {
        return args.where.id === state.invoice.id &&
          args.where.customerProfileId === state.invoice.customerProfileId
          ? {
              ...state.invoice,
              payments: state.payments
                .filter((payment) => ["PENDING", "PROCESSING"].includes(payment.status))
                .slice(0, 1)
                .map(({ id, status, amount, currency, idempotencyKey, providerSessionId }) => ({
                  id,
                  status,
                  amount,
                  currency,
                  idempotencyKey,
                  providerSessionId,
                })),
            }
          : null;
      },
      async findUnique(args) {
        return args.where.id === state.invoice.id
          ? {
              id: state.invoice.id,
              total: state.invoice.total,
              paidAmount: state.invoice.paidAmount,
              status: state.invoice.status,
              currency: state.invoice.currency,
            }
          : null;
      },
      async updateMany(args) {
        if (
          args.where.id !== state.invoice.id ||
          !args.where.status.in.includes(state.invoice.status) ||
          !state.invoice.paidAmount.eq(args.where.paidAmount)
        )
          return { count: 0 };
        Object.assign(state.invoice, args.data);
        if (args.data.paidAmount !== undefined)
          state.invoice.paidAmount = decimal(args.data.paidAmount);
        return { count: 1 };
      },
    },
    payment: {
      async create(args) {
        if (uniqueIndexConflict) {
          const error = new Error("active payment partial unique index");
          error.code = "P2002";
          throw error;
        }
        const payment = {
          id: paymentId,
          invoiceId: args.data.invoiceId,
          customerProfileId: args.data.customerProfileId,
          provider: args.data.provider,
          status: args.data.status,
          amount: decimal(args.data.amount),
          currency: args.data.currency,
          providerSessionId: null,
          providerPaymentId: null,
          idempotencyKey: args.data.idempotencyKey,
          createdAt: new Date("2026-01-01T00:00:00.000Z"),
          updatedAt: new Date("2026-01-01T00:00:00.000Z"),
          paidAt: null,
        };
        state.payments.push(payment);
        return {
          id: payment.id,
          amount: payment.amount,
          currency: payment.currency,
          idempotencyKey: payment.idempotencyKey,
        };
      },
      async update(args) {
        const payment = state.payments.find((item) => item.id === args.where.id);
        Object.assign(payment, args.data);
        return payment;
      },
      async updateMany(args) {
        const payment = state.payments.find((item) => item.id === args.where.id);
        if (!payment) return { count: 0 };
        const allowed =
          typeof args.where.status === "string" ? [args.where.status] : args.where.status?.in;
        if (allowed && !allowed.includes(payment.status)) return { count: 0 };
        Object.assign(payment, args.data);
        return { count: 1 };
      },
      async findUnique(args) {
        const payment = Object.values(args.where).reduce(
          (found, value) =>
            found ??
            state.payments.find((item) =>
              [item.id, item.providerSessionId, item.providerPaymentId].includes(value),
            ),
          null,
        );
        if (!payment) return null;
        return {
          id: payment.id,
          invoiceId: payment.invoiceId,
          amount: payment.amount,
          currency: payment.currency,
          status: payment.status,
          providerSessionId: payment.providerSessionId,
          providerPaymentId: payment.providerPaymentId,
        };
      },
      async findFirst(args) {
        if (uniqueIndexConflict && args.where.status?.in) {
          return { id: "active-payment-from-competing-request" };
        }
        const payment = state.payments.find(
          (item) =>
            (!args.where.id || item.id === args.where.id) &&
            (!args.where.invoiceId || item.invoiceId === args.where.invoiceId) &&
            (!args.where.customerProfileId ||
              item.customerProfileId === args.where.customerProfileId) &&
            (!args.where.status ||
              (typeof args.where.status === "string"
                ? item.status === args.where.status
                : args.where.status.in.includes(item.status))),
        );
        return payment ? selectPayment(payment) : null;
      },
      async findMany(args) {
        return state.payments
          .filter(
            (item) =>
              !args.where.customerProfileId ||
              item.customerProfileId === args.where.customerProfileId,
          )
          .map(selectPayment);
      },
      async count(args) {
        return state.payments.filter(
          (item) =>
            !args.where.customerProfileId ||
            item.customerProfileId === args.where.customerProfileId,
        ).length;
      },
    },
    paymentEvent: {
      async create(args) {
        if (state.events.some((event) => event.providerEventId === args.data.providerEventId)) {
          const error = new Error("duplicate event");
          error.code = "P2002";
          throw error;
        }
        state.events.push(args.data);
      },
      async findUnique(args) {
        const event = state.events.find(
          (item) => item.providerEventId === args.where.providerEventId,
        );
        return event ? { id: event.providerEventId } : null;
      },
    },
    async $transaction(operation) {
      const previous = state.queue;
      let release;
      state.queue = new Promise((resolve) => {
        release = resolve;
      });
      await previous;
      const invoiceSnapshot = { ...state.invoice };
      const paymentSnapshot = state.payments.map((payment) => ({ ...payment }));
      const eventCount = state.events.length;
      try {
        return await operation(prisma);
      } catch (error) {
        Object.assign(state.invoice, invoiceSnapshot);
        state.payments = paymentSnapshot;
        state.events.length = eventCount;
        throw error;
      } finally {
        release();
      }
    },
  };
  function selectPayment(payment) {
    return {
      id: payment.id,
      invoiceId: payment.invoiceId,
      customerProfileId: payment.customerProfileId,
      provider: payment.provider,
      status: payment.status,
      amount: payment.amount,
      currency: payment.currency,
      createdAt: payment.createdAt,
      updatedAt: payment.updatedAt,
      paidAt: payment.paidAt,
    };
  }
  const stripe = {
    checkout: {
      sessions: {
        async create(args, options) {
          calls.checkout.push({ args, options });
          if (checkoutFailures > 0) {
            checkoutFailures -= 1;
            throw new Error("temporary provider timeout");
          }
          if (onCheckoutCreate) await onCheckoutCreate(service);
          const existingSession = sessionsByKey.get(options.idempotencyKey);
          if (existingSession) return existingSession;
          const session = {
            id: "cs_test_123",
            url: "https://checkout.stripe.test/session",
            payment_intent: "pi_test_123",
            mode: args.mode,
            client_reference_id: args.client_reference_id,
            metadata: args.metadata,
            amount_total: args.line_items[0].price_data.unit_amount,
            currency: args.line_items[0].price_data.currency,
            status: "open",
            payment_status: "unpaid",
          };
          calls.createdSessions += 1;
          sessionsByKey.set(options.idempotencyKey, session);
          return session;
        },
        async retrieve(id) {
          calls.retrieve.push(id);
          const payment = state.payments.find((item) => item.providerSessionId === id);
          if (!payment) throw new Error("unknown session");
          const amountMinor = stripeAmountInMinorUnits(payment.amount, payment.currency);
          return {
            id,
            mode: "payment",
            client_reference_id: payment.id,
            metadata: { paymentId: payment.id, invoiceId: payment.invoiceId },
            amount_total: amountMinor,
            currency: payment.currency.toLowerCase(),
            status: sessionStatus,
            payment_status: sessionStatus === "complete" ? "paid" : "unpaid",
            url: sessionStatus === "open" ? "https://checkout.stripe.test/session" : null,
            ...sessionOverrides,
          };
        },
      },
    },
    webhooks: {
      constructEvent(rawBody, signature, secret) {
        if (signature !== "valid-signature" || secret !== "whsec_test")
          throw new Error("bad signature");
        return JSON.parse(rawBody.toString());
      },
    },
  };
  const service = createPaymentService({
    getPrismaClient: () => prisma,
    getStripeClient: () => stripe,
    getConfiguration: () => ({
      secretKey: "sk_test_example",
      webhookSecret: "whsec_test",
      successUrl: "https://fieldora.example/payment/success?session_id={CHECKOUT_SESSION_ID}",
      cancelUrl: "https://fieldora.example/payment/cancelled",
    }),
  });
  return { calls, state, service };
}

function checkoutEvent({ id = "evt_checkout_1", paymentStatus = "paid" } = {}) {
  return {
    id,
    type: "checkout.session.completed",
    created: 1,
    data: {
      object: {
        id: "cs_test_123",
        object: "checkout.session",
        mode: "payment",
        metadata: { paymentId, invoiceId },
        payment_intent: "pi_test_123",
        payment_status: paymentStatus,
        amount_total: 10000,
        currency: "usd",
      },
    },
  };
}

function paymentIntentFailureEvent(id = "evt_pi_failed") {
  return {
    id,
    type: "payment_intent.payment_failed",
    created: 2,
    data: {
      object: {
        id: "pi_test_123",
        object: "payment_intent",
        amount: 10000,
        currency: "usd",
        metadata: { paymentId, invoiceId },
      },
    },
  };
}

function checkoutLifecycleEvent(type, id) {
  return {
    ...checkoutEvent({
      id,
      paymentStatus: type === "checkout.session.async_payment_succeeded" ? "paid" : "unpaid",
    }),
    type,
  };
}

test("eligible checkout uses persisted invoice balance and currency in Stripe Test Mode", async () => {
  const harness = createHarness({
    invoice: { paidAmount: decimal("25.00"), status: "PARTIALLY_PAID" },
  });
  const result = await harness.service.createCheckout(userId, invoiceId);
  assert.equal(result.status, "PROCESSING");
  assert.equal(result.amount, "75.00");
  assert.equal(result.currency, "USD");
  assert.equal(harness.calls.checkout[0].args.line_items[0].price_data.unit_amount, 7500);
  assert.equal(harness.calls.checkout[0].args.line_items[0].price_data.currency, "usd");
  assert.equal(harness.calls.checkout[0].args.payment_intent_data.metadata.paymentId, paymentId);
  assert.equal(
    harness.calls.checkout[0].options.idempotencyKey,
    harness.state.payments[0].idempotencyKey,
  );
  assert.equal(harness.state.payments[0].status, "PROCESSING");
});

test("customer cannot pay another customer's invoice", async () => {
  const harness = createHarness({ invoice: { customerProfileId: otherCustomerId } });
  await assert.rejects(
    harness.service.createCheckout(userId, invoiceId),
    (error) => error.code === "INVOICE_NOT_FOUND",
  );
  assert.equal(harness.calls.checkout.length, 0);
});

test("ambiguous Stripe timeout keeps the reservation and retry reuses the same idempotency key", async () => {
  const harness = createHarness({ checkoutFailures: 1 });
  await assert.rejects(
    harness.service.createCheckout(userId, invoiceId),
    (error) => error.code === "CHECKOUT_CREATION_FAILED",
  );
  assert.equal(harness.state.payments[0].status, "PENDING");
  const retry = await harness.service.createCheckout(userId, invoiceId);
  assert.equal(retry.status, "PROCESSING");
  assert.equal(
    harness.calls.checkout[0].options.idempotencyKey,
    harness.calls.checkout[1].options.idempotencyKey,
  );
});

test("retry while PENDING reuses the reservation idempotency key", async () => {
  const harness = createHarness({
    existingPayments: [{ status: "PENDING", providerSessionId: null }],
  });
  const result = await harness.service.createCheckout(userId, invoiceId);
  assert.equal(result.status, "PROCESSING");
  assert.equal(harness.state.payments.length, 1);
  assert.equal(harness.calls.checkout.length, 1);
  assert.equal(harness.calls.checkout[0].options.idempotencyKey, "test-idempotency");
});

test("a PENDING reservation with a provider session retrieves that same session", async () => {
  const harness = createHarness({
    existingPayments: [{ status: "PENDING", providerSessionId: "cs_test_123" }],
  });
  const result = await harness.service.createCheckout(userId, invoiceId);
  assert.equal(result.status, "PENDING");
  assert.equal(result.checkoutUrl, "https://checkout.stripe.test/session");
  assert.equal(harness.calls.retrieve.length, 1);
  assert.equal(harness.calls.checkout.length, 0);
  assert.equal(harness.state.payments.length, 1);
});

test("retry while PROCESSING retrieves and returns the existing open Checkout URL", async () => {
  const harness = createHarness({ existingPayments: [{ status: "PROCESSING" }] });
  const result = await harness.service.createCheckout(userId, invoiceId);
  assert.equal(result.status, "PROCESSING");
  assert.equal(result.checkoutUrl, "https://checkout.stripe.test/session");
  assert.deepEqual(harness.calls.retrieve, ["cs_test_123"]);
  assert.equal(harness.calls.checkout.length, 0);
  assert.equal(harness.state.payments.length, 1);
});

test("expired existing Checkout Session is cancelled without creating another reservation", async () => {
  const harness = createHarness({
    existingPayments: [{ status: "PROCESSING" }],
    sessionStatus: "expired",
  });
  const result = await harness.service.createCheckout(userId, invoiceId);
  assert.equal(result.status, "CANCELLED");
  assert.equal(result.checkoutUrl, null);
  assert.equal(harness.state.payments.length, 1);
  assert.equal(harness.state.payments[0].status, "CANCELLED");
  assert.equal(harness.calls.checkout.length, 0);
});

test("completed existing Checkout Session waits for webhook confirmation", async () => {
  const harness = createHarness({
    existingPayments: [{ status: "PROCESSING" }],
    sessionStatus: "complete",
  });
  const result = await harness.service.createCheckout(userId, invoiceId);
  assert.equal(result.status, "PROCESSING");
  assert.equal(result.checkoutUrl, null);
  assert.equal(harness.state.payments[0].status, "PROCESSING");
  assert.equal(harness.state.invoice.status, "UNPAID");
  assert.equal(harness.calls.checkout.length, 0);
});

test("existing Stripe session metadata and ID must match its payment reservation", async () => {
  const harness = createHarness({
    existingPayments: [{ status: "PROCESSING" }],
    sessionOverrides: { id: "cs_other" },
  });
  await assert.rejects(
    harness.service.createCheckout(userId, invoiceId),
    (error) => error.code === "PAYMENT_SESSION_MISMATCH",
  );
});

test("concurrent checkout requests create one reservation and share Stripe idempotency", async () => {
  const harness = createHarness();
  const results = await Promise.all([
    harness.service.createCheckout(userId, invoiceId),
    harness.service.createCheckout(userId, invoiceId),
  ]);
  assert.equal(results.length, 2);
  assert.equal(harness.state.payments.length, 1);
  assert.equal(harness.calls.checkout.length, 2);
  assert.equal(harness.calls.createdSessions, 1);
  assert.equal(
    harness.calls.checkout[0].options.idempotencyKey,
    harness.calls.checkout[1].options.idempotencyKey,
  );
});

test("partial unique index conflict maps to PAYMENT_ALREADY_IN_PROGRESS", async () => {
  const harness = createHarness({ uniqueIndexConflict: true });
  await assert.rejects(
    harness.service.createCheckout(userId, invoiceId),
    (error) => error.code === "PAYMENT_ALREADY_IN_PROGRESS",
  );
  assert.equal(harness.calls.checkout.length, 0);
});

test("webhook success arriving before Checkout persistence cannot downgrade the payment", async () => {
  const harness = createHarness({
    onCheckoutCreate: async (service) => service.processWebhookEvent(checkoutEvent()),
  });
  const result = await harness.service.createCheckout(userId, invoiceId);
  assert.equal(result.status, "SUCCEEDED");
  assert.equal(harness.state.payments[0].status, "SUCCEEDED");
  assert.equal(harness.state.invoice.status, "PAID");
});

test("draft, cancelled, zero-balance, and already-reserved invoices cannot start checkout", async () => {
  for (const invoice of [
    { status: "DRAFT" },
    { status: "CANCELLED" },
    { paidAmount: decimal("100.00") },
  ]) {
    const harness = createHarness({ invoice });
    await assert.rejects(harness.service.createCheckout(userId, invoiceId), AppError);
  }
});

test("zero, negative, unsupported precision, and invalid currency are rejected", async () => {
  for (const invoice of [
    { paidAmount: decimal("100.00") },
    { paidAmount: decimal("101.00") },
    { currency: "US" },
    { currency: "ZZZ" },
    { currency: "USD", paidAmount: decimal("0.001") },
  ]) {
    const harness = createHarness({ invoice });
    await assert.rejects(harness.service.createCheckout(userId, invoiceId), AppError);
  }
});

test("Stripe currency minor units follow two-decimal, zero-decimal, and special charge rules", () => {
  assert.equal(stripeAmountInMinorUnits(decimal("12.34"), "USD"), 1234);
  assert.equal(stripeAmountInMinorUnits(decimal("12.34"), "BDT"), 1234);
  assert.equal(stripeAmountInMinorUnits(decimal("12.34"), "XCG"), 1234);
  assert.equal(stripeAmountInMinorUnits(decimal("12"), "JPY"), 12);
  for (const currency of [
    "BIF",
    "CLP",
    "DJF",
    "GNF",
    "JPY",
    "KMF",
    "KRW",
    "MGA",
    "PYG",
    "RWF",
    "VND",
    "VUV",
    "XAF",
    "XOF",
    "XPF",
  ]) {
    assert.equal(stripeAmountInMinorUnits(decimal("5"), currency), 5, currency);
  }
  assert.equal(stripeAmountInMinorUnits(decimal("5.00"), "ISK"), 500);
  assert.equal(stripeAmountInMinorUnits(decimal("5.00"), "UGX"), 500);
  assert.equal(stripeAmountInMinorUnits(decimal("12.34"), "HUF"), 1234);
  assert.equal(stripeAmountInMinorUnits(decimal("12.34"), "TWD"), 1234);
  assert.throws(() => stripeAmountInMinorUnits(decimal("5.50"), "ISK"), AppError);
  assert.throws(() => stripeAmountInMinorUnits(decimal("5.50"), "UGX"), AppError);
  assert.throws(() => stripeAmountInMinorUnits(decimal("12.345"), "USD"), AppError);
  assert.throws(() => stripeAmountInMinorUnits(decimal("90071992547409.92"), "USD"), AppError);
  assert.throws(() => stripeAmountInMinorUnits(decimal("1.00"), "ZZZ"), AppError);
});

test("verified success records one payment and synchronizes invoice status and amount", async () => {
  const harness = createHarness({ existingPayments: [{ amount: "100.00" }] });
  const event = checkoutEvent();
  const result = await harness.service.processWebhookEvent(event);
  assert.equal(result.received, true);
  assert.equal(harness.state.payments[0].status, "SUCCEEDED");
  assert.equal(harness.state.invoice.status, "PAID");
  assert.equal(harness.state.invoice.paidAmount.toFixed(2), "100.00");
  assert.equal(harness.state.events.length, 1);
});

test("partial payment remains PARTIALLY_PAID until the final successful payment", async () => {
  const harness = createHarness({
    invoice: { paidAmount: decimal("20.00"), status: "PARTIALLY_PAID" },
    existingPayments: [{ amount: "30.00" }],
  });
  await harness.service.processWebhookEvent({
    ...checkoutEvent(),
    data: { object: { ...checkoutEvent().data.object, amount_total: 3000 } },
  });
  assert.equal(harness.state.invoice.paidAmount.toFixed(2), "50.00");
  assert.equal(harness.state.invoice.status, "PARTIALLY_PAID");
});

test("PaymentIntent attempt failure does not mark payment failed or change invoice balance", async () => {
  const harness = createHarness({ existingPayments: [{ amount: "100.00" }] });
  await harness.service.processWebhookEvent(paymentIntentFailureEvent());
  assert.equal(harness.state.payments[0].status, "PROCESSING");
  assert.equal(harness.state.invoice.paidAmount.toFixed(2), "0.00");
});

test("PaymentIntent failure remains non-terminal and a later verified Checkout success completes payment", async () => {
  const harness = createHarness({ existingPayments: [{ amount: "100.00" }] });
  await harness.service.processWebhookEvent(paymentIntentFailureEvent());
  assert.equal(harness.state.payments[0].status, "PROCESSING");
  assert.equal(harness.state.invoice.paidAmount.toFixed(2), "0.00");
  await harness.service.processWebhookEvent(checkoutEvent({ id: "evt_checkout_after_pi_failure" }));
  assert.equal(harness.state.payments[0].status, "SUCCEEDED");
  assert.equal(harness.state.invoice.status, "PAID");
});

test("duplicate PaymentIntent failure events are idempotent and leave payment active", async () => {
  const harness = createHarness({ existingPayments: [{ amount: "100.00" }] });
  const failure = paymentIntentFailureEvent();
  await Promise.all([
    harness.service.processWebhookEvent(failure),
    harness.service.processWebhookEvent(failure),
  ]);
  assert.equal(harness.state.payments[0].status, "PROCESSING");
  assert.equal(harness.state.events.length, 1);
});

test("delayed PaymentIntent failure cannot reverse a successful Checkout payment", async () => {
  const harness = createHarness({ existingPayments: [{ amount: "100.00" }] });
  await harness.service.processWebhookEvent(checkoutEvent());
  await harness.service.processWebhookEvent(paymentIntentFailureEvent("evt_late_pi_failure"));
  await harness.service.processWebhookEvent(
    checkoutLifecycleEvent("checkout.session.async_payment_failed", "evt_late_async_failure"),
  );
  assert.equal(harness.state.payments[0].status, "SUCCEEDED");
  assert.equal(harness.state.invoice.status, "PAID");
  assert.equal(harness.state.invoice.paidAmount.toFixed(2), "100.00");
});

test("verified Checkout expiration cancels an active payment", async () => {
  const harness = createHarness({ existingPayments: [{ amount: "100.00" }] });
  await harness.service.processWebhookEvent(
    checkoutLifecycleEvent("checkout.session.expired", "evt_checkout_expired"),
  );
  assert.equal(harness.state.payments[0].status, "CANCELLED");
  assert.equal(harness.state.invoice.paidAmount.toFixed(2), "0.00");
});

test("async payment failure is terminal and async payment success updates invoice", async () => {
  const failed = createHarness({ existingPayments: [{ amount: "100.00" }] });
  await failed.service.processWebhookEvent(
    checkoutLifecycleEvent("checkout.session.async_payment_failed", "evt_async_failed"),
  );
  assert.equal(failed.state.payments[0].status, "FAILED");
  assert.equal(failed.state.invoice.paidAmount.toFixed(2), "0.00");

  const succeeded = createHarness({ existingPayments: [{ amount: "100.00" }] });
  await succeeded.service.processWebhookEvent(
    checkoutLifecycleEvent("checkout.session.async_payment_succeeded", "evt_async_succeeded"),
  );
  assert.equal(succeeded.state.payments[0].status, "SUCCEEDED");
  assert.equal(succeeded.state.invoice.status, "PAID");
});

test("invalid webhook signature is rejected using the raw body", () => {
  const harness = createHarness();
  assert.throws(
    () => harness.service.validateWebhookSignature(Buffer.from("{}"), "invalid"),
    (error) => error instanceof AppError && error.code === "INVALID_STRIPE_SIGNATURE",
  );
  const rawBody = Buffer.from(JSON.stringify(checkoutEvent()));
  assert.equal(
    harness.service.validateWebhookSignature(rawBody, "valid-signature").id,
    "evt_checkout_1",
  );
});

test("duplicate webhook delivery and a second success event never apply money twice", async () => {
  const harness = createHarness({ existingPayments: [{ amount: "100.00" }] });
  const event = checkoutEvent();
  await Promise.all([
    harness.service.processWebhookEvent(event),
    harness.service.processWebhookEvent(event),
  ]);
  await harness.service.processWebhookEvent({
    id: "evt_intent_success",
    type: "payment_intent.succeeded",
    created: 3,
    data: {
      object: {
        id: "pi_test_123",
        object: "payment_intent",
        amount: 10000,
        amount_received: 10000,
        currency: "usd",
        metadata: { paymentId, invoiceId },
      },
    },
  });
  assert.equal(harness.state.events.length, 2);
  assert.equal(harness.state.invoice.paidAmount.toFixed(2), "100.00");
  assert.equal(harness.state.invoice.status, "PAID");
});

test("validly signed but mismatched webhook amount or currency is rejected", async () => {
  const harness = createHarness({ existingPayments: [{ amount: "100.00" }] });
  await assert.rejects(
    harness.service.processWebhookEvent({
      ...checkoutEvent(),
      data: { object: { ...checkoutEvent().data.object, amount_total: 9999 } },
    }),
    (error) => error.code === "PAYMENT_EVENT_MISMATCH",
  );
  await assert.rejects(
    harness.service.processWebhookEvent({
      ...checkoutEvent({ id: "evt_invoice_mismatch" }),
      data: {
        object: {
          ...checkoutEvent().data.object,
          metadata: { paymentId, invoiceId: "99999999-9999-4999-8999-999999999999" },
        },
      },
    }),
    (error) => error.code === "PAYMENT_EVENT_MISMATCH",
  );
  await assert.rejects(
    harness.service.processWebhookEvent({
      ...checkoutEvent({ id: "evt_pi_mismatch" }),
      data: { object: { ...checkoutEvent().data.object, payment_intent: "pi_other" } },
    }),
    (error) => error.code === "PAYMENT_EVENT_MISMATCH",
  );
  await assert.rejects(
    harness.service.processWebhookEvent({
      ...checkoutEvent({ id: "evt_currency_mismatch" }),
      data: { object: { ...checkoutEvent().data.object, currency: "eur" } },
    }),
    (error) => error.code === "PAYMENT_EVENT_MISMATCH",
  );
  await assert.rejects(
    harness.service.processWebhookEvent({
      ...checkoutEvent({ id: "evt_session_mismatch" }),
      data: { object: { ...checkoutEvent().data.object, id: "cs_other" } },
    }),
    (error) => error.code === "PAYMENT_EVENT_MISMATCH",
  );
  await assert.rejects(
    harness.service.processWebhookEvent({
      ...checkoutEvent({ id: "evt_metadata_missing" }),
      data: { object: { ...checkoutEvent().data.object, metadata: {} } },
    }),
    (error) => error.code === "PAYMENT_EVENT_MISMATCH",
  );
});

test("Checkout Session webhooks reject missing financial and identification fields", async () => {
  const missingAmount = createHarness({ existingPayments: [{ amount: "100.00" }] });
  await assert.rejects(
    missingAmount.service.processWebhookEvent({
      ...checkoutEvent(),
      data: { object: { ...checkoutEvent().data.object, amount_total: null } },
    }),
    (error) => error.code === "PAYMENT_EVENT_MISMATCH",
  );

  const missingCurrency = createHarness({ existingPayments: [{ amount: "100.00" }] });
  await assert.rejects(
    missingCurrency.service.processWebhookEvent({
      ...checkoutEvent(),
      data: { object: { ...checkoutEvent().data.object, currency: null } },
    }),
    (error) => error.code === "PAYMENT_EVENT_MISMATCH",
  );

  for (const object of [
    { ...checkoutEvent().data.object, id: "" },
    { ...checkoutEvent().data.object, metadata: { invoiceId } },
    { ...checkoutEvent().data.object, metadata: { paymentId } },
  ]) {
    const harness = createHarness({ existingPayments: [{ amount: "100.00" }] });
    await assert.rejects(
      harness.service.processWebhookEvent({
        ...checkoutEvent(),
        data: { object },
      }),
      (error) => error.code === "PAYMENT_EVENT_MISMATCH",
    );
  }
});

test("PaymentIntent webhooks require event-specific amounts and match invoice currency", async () => {
  const intentSuccess = {
    id: "evt_intent_success_fields",
    type: "payment_intent.succeeded",
    created: 3,
    data: {
      object: {
        id: "pi_test_123",
        object: "payment_intent",
        amount: 10000,
        amount_received: 10000,
        currency: "usd",
        metadata: { paymentId, invoiceId },
      },
    },
  };
  for (const object of [
    { ...intentSuccess.data.object, id: "" },
    { ...intentSuccess.data.object, amount: null },
    { ...intentSuccess.data.object, amount_received: null },
    { ...intentSuccess.data.object, currency: null },
    { ...intentSuccess.data.object, metadata: {} },
  ]) {
    const harness = createHarness({ existingPayments: [{ amount: "100.00" }] });
    await assert.rejects(
      harness.service.processWebhookEvent({ ...intentSuccess, data: { object } }),
      (error) => error.code === "PAYMENT_EVENT_MISMATCH",
    );
  }

  const invoiceCurrencyMismatch = createHarness({
    invoice: { currency: "EUR" },
    existingPayments: [{ amount: "100.00" }],
  });
  await assert.rejects(
    invoiceCurrencyMismatch.service.processWebhookEvent(checkoutEvent()),
    (error) => error.code === "PAYMENT_EVENT_MISMATCH",
  );
});

test("Stripe environment accepts complete Test Mode configuration and rejects incomplete or live configuration", () => {
  const valid = {
    STRIPE_SECRET_KEY: "sk_test_example",
    STRIPE_WEBHOOK_SECRET: "whsec_example",
    STRIPE_SUCCESS_URL: "https://fieldora.example/payment/success?session_id={CHECKOUT_SESSION_ID}",
    STRIPE_CANCEL_URL: "http://localhost:5173/payment/cancelled",
  };
  assert.equal(validateEnvironmentConfiguration(valid).STRIPE_SECRET_KEY, valid.STRIPE_SECRET_KEY);
  for (const configuration of [
    { ...valid, STRIPE_SECRET_KEY: "sk_live_sensitive-value" },
    { ...valid, STRIPE_WEBHOOK_SECRET: "bad-sensitive-value" },
    { ...valid, STRIPE_SUCCESS_URL: "https://fieldora.example/success" },
    { ...valid, STRIPE_CANCEL_URL: "ftp://fieldora.example/cancelled" },
    { STRIPE_SECRET_KEY: "sk_test_example" },
  ]) {
    assert.throws(
      () => validateEnvironmentConfiguration(configuration),
      (error) => {
        assert.equal(error.message.includes("sensitive-value"), false);
        return true;
      },
    );
  }
  assert.equal(validateEnvironmentConfiguration({}).STRIPE_SECRET_KEY, undefined);
});

test("verified payment cannot overpay an invoice whose balance changed after checkout", async () => {
  const harness = createHarness({
    invoice: { paidAmount: decimal("20.00"), status: "PARTIALLY_PAID" },
    existingPayments: [{ amount: "100.00" }],
  });
  await assert.rejects(
    harness.service.processWebhookEvent(checkoutEvent()),
    (error) => error.code === "PAYMENT_OVERPAYMENT",
  );
  assert.equal(harness.state.invoice.paidAmount.toFixed(2), "20.00");
  assert.equal(harness.state.payments[0].status, "PROCESSING");
  assert.equal(harness.state.events.length, 0);
});

test("customer history is scoped to the authenticated profile and list query is strict", async () => {
  const harness = createHarness({ existingPayments: [{ amount: "100.00" }] });
  const result = await harness.service.listMine(userId, customerPaymentListQuerySchema.parse({}));
  assert.equal(result.items.length, 1);
  assert.equal((await harness.service.getMine(userId, paymentId)).id, paymentId);
  await assert.rejects(
    harness.service.getMine("c646550d-e3c7-4bf0-aae1-a112ec461f12", paymentId),
    (error) => error.code === "CUSTOMER_PROFILE_NOT_FOUND",
  );
  await assert.rejects(
    harness.service.getMine(userId, "33333333-3333-4333-8333-333333333333"),
    (error) => error.code === "PAYMENT_NOT_FOUND",
  );
  assert.equal(
    adminPaymentListQuerySchema.safeParse({ page: "1", status: "PROCESSING" }).success,
    true,
  );
  assert.equal(
    customerPaymentListQuerySchema.safeParse({ customerProfileId: customerId }).success,
    false,
  );
});

test("only ADMIN is authorized for admin payment routes", () => {
  for (const [role, allowed] of [
    ["ADMIN", true],
    ["CUSTOMER", false],
    ["TECHNICIAN", false],
  ]) {
    let error;
    authorizeRoles("ADMIN")({ authenticatedUser: { id: userId, role } }, {}, (nextError) => {
      error = nextError;
    });
    assert.equal(error === undefined, allowed);
    if (!allowed) assert.equal(error.statusCode, 403);
  }
});
