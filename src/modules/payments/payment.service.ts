import { randomUUID } from "node:crypto";
import { PaymentStatus, Prisma, type PrismaClient } from "@prisma/client";
import Stripe from "stripe";
import type { z } from "zod";
import { env } from "../../config/env.js";
import { logger } from "../../lib/logger.js";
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
  adminPaymentListQuerySchema,
  customerPaymentListQuerySchema,
} from "./payment.schemas.js";

type PaymentPrisma = Pick<
  PrismaClient,
  "customerProfile" | "invoice" | "payment" | "paymentEvent" | "$transaction"
> &
  AuditLogClient &
  NotificationClient;
type AdminPaymentQuery = z.output<typeof adminPaymentListQuerySchema>;
type CustomerPaymentQuery = z.output<typeof customerPaymentListQuerySchema>;

interface CheckoutReservation {
  id: string;
  amount: Prisma.Decimal;
  currency: string;
  idempotencyKey: string;
  amountMinor: number;
}

type CheckoutWork =
  | { kind: "create-session"; reservation: CheckoutReservation }
  | { kind: "existing-session"; sessionId: string; reservation: CheckoutReservation };

export interface PaymentServiceDependencies {
  getPrismaClient: () => PaymentPrisma;
  getStripeClient: () => Stripe;
  getConfiguration: () => {
    secretKey: string | undefined;
    webhookSecret: string | undefined;
    successUrl: string | undefined;
    cancelUrl: string | undefined;
  };
  auditLogger?: AuditLogWriter;
  notificationWriter?: NotificationWriter;
}

const paymentSelect = {
  id: true,
  invoiceId: true,
  customerProfileId: true,
  provider: true,
  status: true,
  amount: true,
  currency: true,
  createdAt: true,
  updatedAt: true,
  paidAt: true,
} satisfies Prisma.PaymentSelect;

type PaymentRecord = Prisma.PaymentGetPayload<{ select: typeof paymentSelect }>;

const activeStatuses = [PaymentStatus.PENDING, PaymentStatus.PROCESSING];

function isActiveStatus(status: PaymentStatus): boolean {
  return status === PaymentStatus.PENDING || status === PaymentStatus.PROCESSING;
}

function appError(message: string, statusCode: number, code: string): AppError {
  return new AppError(message, statusCode, code);
}

function conflict(message: string, code: string): AppError {
  return appError(message, 409, code);
}

function isPrismaCode(error: unknown, code: string): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === code;
}

async function serializable<T>(
  prisma: PaymentPrisma,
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
        throw conflict("Payment data changed concurrently. Try again.", "PAYMENT_WRITE_CONFLICT");
      }
    }
  }
  throw conflict("The payment operation could not be completed.", "PAYMENT_WRITE_CONFLICT");
}

function stripeCurrency(currency: string): string {
  const normalized = currency.trim().toLowerCase();
  if (!/^[a-z]{3}$/.test(normalized) || !supportedCurrencies.has(normalized)) {
    throw conflict("The invoice currency is invalid for payment.", "INVALID_PAYMENT_CURRENCY");
  }
  return normalized;
}

const supportedCurrencies = new Set(
  "usd aed afn all amd ang aoa ars aud awg azn bam bbd bdt bif bmd bnd bob brl bsd bwp byn bzd cad cdf chf clp cny cop crc cve czk djf dkk dop dzd egp etb eur fjd fkp gbp gel gip gmd gnf gtq gyd hkd hnl htg huf idr ils inr isk jmd jpy kes kgs khr kmf krw kyd kzt lak lbp lkr lrd lsl mad mdl mga mkd mmk mnt mop mur mvr mwk mxn myr mzn nad ngn nio nok npr nzd pab pen pgk php pkr pln pyg qar ron rsd rub rwf sar sbd scr sek sgd shp sle sos srd std szl thb tjs top try ttd twd tzs uah ugx uyu uzs vnd vuv wst xaf xcd xcg xof xpf yer zar zmw".split(
    " ",
  ),
);
const zeroDecimalCurrencies = new Set([
  "bif",
  "clp",
  "djf",
  "gnf",
  "jpy",
  "kmf",
  "krw",
  "mga",
  "pyg",
  "rwf",
  "vnd",
  "vuv",
  "xaf",
  "xof",
  "xpf",
]);

function currencyExponent(currency: string): number {
  if (zeroDecimalCurrencies.has(currency)) return 0;
  return 2;
}

export function stripeAmountInMinorUnits(amount: Prisma.Decimal, currencyInput: string): number {
  const currency = stripeCurrency(currencyInput);
  if ((currency === "isk" || currency === "ugx") && !amount.isInteger()) {
    throw conflict(
      `${currency.toUpperCase()} charges require a whole-unit invoice amount.`,
      "INVALID_PAYMENT_AMOUNT",
    );
  }
  const exponent = currencyExponent(currency);
  const scale = new Prisma.Decimal(10).pow(exponent);
  const scaled = amount.mul(scale);
  if (!scaled.isInteger() || scaled.lte(0) || scaled.gt(Number.MAX_SAFE_INTEGER)) {
    throw conflict("The payment amount is not valid for this currency.", "INVALID_PAYMENT_AMOUNT");
  }
  return scaled.toNumber();
}

function validateExistingSession(
  session: Stripe.Checkout.Session,
  reservation: CheckoutReservation,
  invoiceId: string,
  sessionId: string,
): void {
  const currency = stripeCurrency(reservation.currency);
  if (
    session.id !== sessionId ||
    session.mode !== "payment" ||
    session.client_reference_id !== reservation.id ||
    session.metadata?.paymentId !== reservation.id ||
    session.metadata?.invoiceId !== invoiceId ||
    session.currency?.toLowerCase() !== currency ||
    session.amount_total !== reservation.amountMinor
  ) {
    throw appError(
      "Stripe Checkout session does not match the payment.",
      409,
      "PAYMENT_SESSION_MISMATCH",
    );
  }
}

function paymentOrderBy(query: AdminPaymentQuery | CustomerPaymentQuery) {
  switch (query.sortBy) {
    case "amount":
      return { amount: query.sortOrder } as const;
    case "status":
      return { status: query.sortOrder } as const;
    default:
      return { createdAt: query.sortOrder } as const;
  }
}

function serializePayment(payment: PaymentRecord) {
  return {
    id: payment.id,
    invoiceId: payment.invoiceId,
    customerProfileId: payment.customerProfileId,
    provider: payment.provider,
    status: payment.status,
    amount: payment.amount.toFixed(2),
    currency: payment.currency,
    createdAt: payment.createdAt,
    updatedAt: payment.updatedAt,
    paidAt: payment.paidAt,
  };
}

function getStripeClient(): Stripe {
  const secretKey = env.STRIPE_SECRET_KEY;
  if (!secretKey?.startsWith("sk_test_")) {
    throw appError("Stripe Test Mode is not configured.", 503, "PAYMENT_PROVIDER_UNAVAILABLE");
  }
  return new Stripe(secretKey);
}

const defaultDependencies: PaymentServiceDependencies = {
  getPrismaClient,
  getStripeClient,
  getConfiguration: () => ({
    secretKey: env.STRIPE_SECRET_KEY,
    webhookSecret: env.STRIPE_WEBHOOK_SECRET,
    successUrl: env.STRIPE_SUCCESS_URL,
    cancelUrl: env.STRIPE_CANCEL_URL,
  }),
};

function eventPayload(event: Stripe.Event): Prisma.InputJsonObject {
  return { id: event.id, type: event.type, created: event.created };
}

type VerifiedPaymentOutcome = "SUCCEEDED" | "FAILED" | "CANCELLED" | "PROCESSING" | "IGNORE";

function requiredEventText(value: unknown): string {
  if (typeof value !== "string" || value.trim().length === 0) {
    throw appError(
      "Stripe event is missing required payment details.",
      400,
      "PAYMENT_EVENT_MISMATCH",
    );
  }
  return value.trim();
}

function requiredEventAmount(value: unknown): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value <= 0) {
    throw appError("Stripe event is missing valid payment details.", 400, "PAYMENT_EVENT_MISMATCH");
  }
  return value;
}

function resolveOutcome(event: Stripe.Event): {
  outcome: VerifiedPaymentOutcome;
  providerSessionId?: string;
  providerPaymentId?: string;
  paymentId?: string;
  invoiceId?: string;
  currency?: string;
  amountMinor?: number;
  intentAmountMinor?: number;
} {
  const object = event.data.object;
  if (
    event.type === "checkout.session.completed" ||
    event.type === "checkout.session.expired" ||
    event.type === "checkout.session.async_payment_succeeded" ||
    event.type === "checkout.session.async_payment_failed"
  ) {
    if (!("mode" in object) || object.mode !== "payment") {
      return { outcome: "IGNORE" };
    }
    const session = object as Stripe.Checkout.Session;
    const paymentIntentId =
      typeof session.payment_intent === "string"
        ? session.payment_intent
        : session.payment_intent?.id;
    const common = {
      providerSessionId: requiredEventText(session.id),
      paymentId: requiredEventText(session.metadata?.paymentId),
      invoiceId: requiredEventText(session.metadata?.invoiceId),
      currency: requiredEventText(session.currency).toLowerCase(),
      amountMinor: requiredEventAmount(session.amount_total),
      ...(paymentIntentId ? { providerPaymentId: paymentIntentId } : {}),
    };
    if (event.type === "checkout.session.expired") return { outcome: "CANCELLED", ...common };
    if (event.type === "checkout.session.completed") {
      return {
        outcome: session.payment_status === "paid" ? "SUCCEEDED" : "PROCESSING",
        ...common,
      };
    }
    if (event.type === "checkout.session.async_payment_succeeded") {
      return { outcome: "SUCCEEDED", ...common };
    }
    if (event.type === "checkout.session.async_payment_failed") {
      return { outcome: "FAILED", ...common };
    }
    return { outcome: "IGNORE" };
  }
  if (event.type === "payment_intent.succeeded" || event.type === "payment_intent.payment_failed") {
    const intent = object as Stripe.PaymentIntent;
    const succeeded = event.type === "payment_intent.succeeded";
    return {
      outcome: succeeded ? "SUCCEEDED" : "PROCESSING",
      providerPaymentId: requiredEventText(intent.id),
      paymentId: requiredEventText(intent.metadata?.paymentId),
      invoiceId: requiredEventText(intent.metadata?.invoiceId),
      currency: requiredEventText(intent.currency).toLowerCase(),
      amountMinor: succeeded
        ? requiredEventAmount(intent.amount_received)
        : requiredEventAmount(intent.amount),
      ...(succeeded ? { intentAmountMinor: requiredEventAmount(intent.amount) } : {}),
    };
  }
  return { outcome: "IGNORE" };
}

export function createPaymentService(dependencies: PaymentServiceDependencies) {
  const auditLogger = dependencies.auditLogger ?? auditService;
  const notificationWriter = dependencies.notificationWriter ?? notificationService;
  return {
    async createCheckout(userId: string, invoiceId: string, auditContext?: AuditContext) {
      const prisma = dependencies.getPrismaClient();
      const profile = await prisma.customerProfile.findUnique({
        where: { userId },
        select: { id: true },
      });
      if (!profile)
        throw appError("Customer profile was not found.", 404, "CUSTOMER_PROFILE_NOT_FOUND");

      let checkout: CheckoutWork;
      try {
        checkout = await serializable(prisma, async (transaction) => {
          const invoice = await transaction.invoice.findFirst({
            where: { id: invoiceId, customerProfileId: profile.id },
            select: {
              id: true,
              customerProfileId: true,
              status: true,
              total: true,
              paidAmount: true,
              currency: true,
              payments: {
                where: { status: { in: activeStatuses } },
                select: {
                  id: true,
                  status: true,
                  amount: true,
                  currency: true,
                  idempotencyKey: true,
                  providerSessionId: true,
                },
                take: 1,
              },
            },
          });
          if (!invoice) throw appError("Invoice was not found.", 404, "INVOICE_NOT_FOUND");
          if (invoice.status !== "UNPAID" && invoice.status !== "PARTIALLY_PAID") {
            throw conflict("This invoice is not eligible for payment.", "INVOICE_NOT_PAYABLE");
          }
          const amount = invoice.total.minus(invoice.paidAmount);
          const currency = stripeCurrency(invoice.currency);
          const amountMinor = stripeAmountInMinorUnits(amount, currency);
          const existing = invoice.payments[0];
          if (existing) {
            if (!existing.amount.eq(amount) || stripeCurrency(existing.currency) !== currency) {
              throw conflict(
                "A payment is already in progress for this invoice.",
                "PAYMENT_ALREADY_IN_PROGRESS",
              );
            }
            if (existing.providerSessionId) {
              return {
                kind: "existing-session" as const,
                sessionId: existing.providerSessionId,
                reservation: {
                  id: existing.id,
                  amount: existing.amount,
                  currency: existing.currency,
                  idempotencyKey: existing.idempotencyKey ?? existing.id,
                  amountMinor,
                },
              };
            }
            let idempotencyKey = existing.idempotencyKey;
            if (!idempotencyKey) {
              idempotencyKey = `fieldora-checkout-${randomUUID()}`;
              const keyed = await transaction.payment.updateMany({
                where: { id: existing.id, status: { in: activeStatuses }, idempotencyKey: null },
                data: { idempotencyKey },
              });
              if (keyed.count !== 1) {
                throw conflict(
                  "The payment reservation changed concurrently.",
                  "PAYMENT_WRITE_CONFLICT",
                );
              }
            }
            return {
              kind: "create-session" as const,
              reservation: {
                id: existing.id,
                amount: existing.amount,
                currency: existing.currency,
                idempotencyKey,
                amountMinor,
              },
            };
          }
          const created = await transaction.payment.create({
            data: {
              invoiceId: invoice.id,
              customerProfileId: profile.id,
              provider: "STRIPE",
              status: "PENDING",
              amount,
              currency: invoice.currency,
              idempotencyKey: `fieldora-checkout-${randomUUID()}`,
            },
            select: { id: true, amount: true, currency: true, idempotencyKey: true },
          });
          return {
            kind: "create-session" as const,
            reservation: {
              ...created,
              idempotencyKey: created.idempotencyKey ?? created.id,
              amountMinor,
            },
          };
        });
      } catch (error) {
        if (isPrismaCode(error, "P2002")) {
          const activePayment = await prisma.payment.findFirst({
            where: {
              invoiceId,
              customerProfileId: profile.id,
              status: { in: activeStatuses },
            },
            select: { id: true },
          });
          if (activePayment) {
            throw conflict(
              "A payment is already in progress for this invoice.",
              "PAYMENT_ALREADY_IN_PROGRESS",
            );
          }
        }
        throw error;
      }

      const configuration = dependencies.getConfiguration();
      if (!configuration.secretKey?.startsWith("sk_test_")) {
        throw appError("Stripe Test Mode is not configured.", 503, "PAYMENT_PROVIDER_UNAVAILABLE");
      }
      const payment = checkout.reservation;
      if (checkout.kind === "existing-session") {
        let session: Stripe.Checkout.Session;
        try {
          session = await dependencies
            .getStripeClient()
            .checkout.sessions.retrieve(checkout.sessionId);
        } catch (error) {
          logger.error(
            {
              paymentId: payment.id,
              errorType: error instanceof Error ? error.name : typeof error,
            },
            "Stripe Checkout session retrieval failed",
          );
          throw appError(
            "Checkout could not be retrieved. Try again.",
            502,
            "CHECKOUT_RETRIEVAL_FAILED",
          );
        }
        validateExistingSession(session, payment, invoiceId, checkout.sessionId);
        if (session.status === "expired") {
          const expired = await prisma.payment.updateMany({
            where: {
              id: payment.id,
              status: { in: activeStatuses },
              providerSessionId: session.id,
            },
            data: { status: "CANCELLED" },
          });
          if (expired.count === 1) {
            await auditLogger.log(
              {
                actorId: auditContext?.actorId ?? userId,
                action: "PAYMENT_CHECKOUT_EXPIRED",
                entityType: "Payment",
                entityId: payment.id,
                metadata: {
                  invoiceId,
                  provider: "STRIPE",
                  status: "CANCELLED",
                  amount: payment.amount.toFixed(2),
                  currency: payment.currency,
                },
                requestId: auditContext?.requestId ?? null,
                ipAddress: auditContext?.ipAddress ?? null,
              },
              prisma,
            );
          }
          const persisted = await prisma.payment.findUnique({
            where: { id: payment.id },
            select: { status: true },
          });
          return {
            paymentId: payment.id,
            status: persisted?.status ?? "CANCELLED",
            amount: payment.amount.toFixed(2),
            currency: payment.currency,
            checkoutUrl: null,
          };
        }
        const persisted = await prisma.payment.findUnique({
          where: { id: payment.id },
          select: { status: true },
        });
        const checkoutUrl =
          session.status === "open" &&
          session.payment_status !== "paid" &&
          (persisted?.status === "PENDING" || persisted?.status === "PROCESSING")
            ? session.url
            : null;
        return {
          paymentId: payment.id,
          status: persisted?.status ?? "PROCESSING",
          amount: payment.amount.toFixed(2),
          currency: payment.currency,
          checkoutUrl,
        };
      }
      if (!configuration.successUrl || !configuration.cancelUrl) {
        throw appError(
          "Stripe Checkout URLs are not configured.",
          503,
          "PAYMENT_PROVIDER_UNAVAILABLE",
        );
      }
      let session: Stripe.Checkout.Session;
      try {
        session = await dependencies.getStripeClient().checkout.sessions.create(
          {
            mode: "payment",
            line_items: [
              {
                quantity: 1,
                price_data: {
                  currency: stripeCurrency(payment.currency),
                  unit_amount: payment.amountMinor,
                  product_data: { name: `Fieldora invoice ${invoiceId}` },
                },
              },
            ],
            success_url: configuration.successUrl,
            cancel_url: configuration.cancelUrl,
            client_reference_id: payment.id,
            metadata: { paymentId: payment.id, invoiceId },
            payment_intent_data: { metadata: { paymentId: payment.id, invoiceId } },
          },
          { idempotencyKey: payment.idempotencyKey ?? payment.id },
        );
      } catch (error) {
        logger.error(
          {
            paymentId: payment.id,
            errorType: error instanceof Error ? error.name : typeof error,
          },
          "Stripe Checkout session creation failed",
        );
        throw appError(
          "Checkout could not be created. Try again.",
          502,
          "CHECKOUT_CREATION_FAILED",
        );
      }
      await prisma.payment.updateMany({
        where: { id: payment.id, status: { in: activeStatuses } },
        data: {
          status: "PROCESSING",
          providerSessionId: session.id,
          ...(typeof session.payment_intent === "string"
            ? { providerPaymentId: session.payment_intent }
            : {}),
        },
      });
      const persistedPayment = await prisma.payment.findUnique({
        where: { id: payment.id },
        select: { status: true },
      });
      if (session.status === "expired") {
        await prisma.payment.updateMany({
          where: { id: payment.id, status: { in: activeStatuses } },
          data: { status: "CANCELLED" },
        });
      }
      const finalStatus =
        session.status === "expired"
          ? (
              await prisma.payment.findUnique({
                where: { id: payment.id },
                select: { status: true },
              })
            )?.status
          : persistedPayment?.status;
      if (
        !finalStatus ||
        !["PROCESSING", "SUCCEEDED", "FAILED", "CANCELLED"].includes(finalStatus)
      ) {
        throw conflict("Checkout payment is no longer active.", "PAYMENT_NOT_ACTIVE");
      }
      if (!session.url && session.status !== "complete" && session.status !== "expired") {
        throw appError(
          "Checkout URL is unavailable. Retry this checkout request.",
          502,
          "CHECKOUT_URL_UNAVAILABLE",
        );
      }
      await auditLogger.log(
        {
          actorId: auditContext?.actorId ?? userId,
          action: "PAYMENT_CHECKOUT_CREATED",
          entityType: "Payment",
          entityId: payment.id,
          metadata: {
            invoiceId,
            provider: "STRIPE",
            status: finalStatus,
            amount: payment.amount.toFixed(2),
            currency: payment.currency,
          },
          requestId: auditContext?.requestId ?? null,
          ipAddress: auditContext?.ipAddress ?? null,
        },
        prisma,
      );
      return {
        paymentId: payment.id,
        status: finalStatus,
        amount: payment.amount.toFixed(2),
        currency: payment.currency,
        checkoutUrl:
          (finalStatus === "PENDING" || finalStatus === "PROCESSING") && session.status === "open"
            ? session.url
            : null,
      };
    },
    async listMine(userId: string, query: CustomerPaymentQuery) {
      const prisma = dependencies.getPrismaClient();
      const profile = await prisma.customerProfile.findUnique({
        where: { userId },
        select: { id: true },
      });
      if (!profile)
        throw appError("Customer profile was not found.", 404, "CUSTOMER_PROFILE_NOT_FOUND");
      const where: Prisma.PaymentWhereInput = {
        customerProfileId: profile.id,
        ...(query.status ? { status: query.status } : {}),
      };
      const [items, totalItems] = await Promise.all([
        prisma.payment.findMany({
          where,
          select: paymentSelect,
          orderBy: [paymentOrderBy(query), { id: "asc" }],
          skip: (query.page - 1) * query.pageSize,
          take: query.pageSize,
        }),
        prisma.payment.count({ where }),
      ]);
      return {
        items: items.map(serializePayment),
        page: query.page,
        pageSize: query.pageSize,
        totalItems,
      };
    },
    async getMine(userId: string, paymentId: string) {
      const prisma = dependencies.getPrismaClient();
      const profile = await prisma.customerProfile.findUnique({
        where: { userId },
        select: { id: true },
      });
      if (!profile)
        throw appError("Customer profile was not found.", 404, "CUSTOMER_PROFILE_NOT_FOUND");
      const payment = await prisma.payment.findFirst({
        where: { id: paymentId, customerProfileId: profile.id },
        select: paymentSelect,
      });
      if (!payment) throw appError("Payment was not found.", 404, "PAYMENT_NOT_FOUND");
      return serializePayment(payment);
    },
    async listAdmin(query: AdminPaymentQuery) {
      const prisma = dependencies.getPrismaClient();
      const where: Prisma.PaymentWhereInput = {
        ...(query.status ? { status: query.status } : {}),
        ...(query.customerProfileId ? { customerProfileId: query.customerProfileId } : {}),
        ...(query.invoiceId ? { invoiceId: query.invoiceId } : {}),
      };
      const [items, totalItems] = await Promise.all([
        prisma.payment.findMany({
          where,
          select: paymentSelect,
          orderBy: [paymentOrderBy(query), { id: "asc" }],
          skip: (query.page - 1) * query.pageSize,
          take: query.pageSize,
        }),
        prisma.payment.count({ where }),
      ]);
      return {
        items: items.map(serializePayment),
        page: query.page,
        pageSize: query.pageSize,
        totalItems,
      };
    },
    async getAdmin(paymentId: string) {
      const payment = await dependencies.getPrismaClient().payment.findUnique({
        where: { id: paymentId },
        select: paymentSelect,
      });
      if (!payment) throw appError("Payment was not found.", 404, "PAYMENT_NOT_FOUND");
      return serializePayment(payment);
    },
    async processWebhookEvent(event: Stripe.Event, auditContext?: AuditContext) {
      const outcome = resolveOutcome(event);
      if (outcome.outcome === "IGNORE") return { received: true, ignored: true };
      if (!outcome.paymentId || !outcome.invoiceId) {
        throw appError(
          "Stripe event is missing payment or invoice metadata.",
          400,
          "PAYMENT_EVENT_MISMATCH",
        );
      }
      const prisma = dependencies.getPrismaClient();
      const payment = outcome.paymentId
        ? await prisma.payment.findUnique({
            where: { id: outcome.paymentId },
            select: {
              id: true,
              invoiceId: true,
              customerProfileId: true,
              amount: true,
              currency: true,
              status: true,
              providerSessionId: true,
              providerPaymentId: true,
            },
          })
        : outcome.providerSessionId
          ? await prisma.payment.findUnique({
              where: { providerSessionId: outcome.providerSessionId },
              select: {
                id: true,
                invoiceId: true,
                customerProfileId: true,
                amount: true,
                currency: true,
                status: true,
                providerSessionId: true,
                providerPaymentId: true,
              },
            })
          : outcome.providerPaymentId
            ? await prisma.payment.findUnique({
                where: { providerPaymentId: outcome.providerPaymentId },
                select: {
                  id: true,
                  invoiceId: true,
                  customerProfileId: true,
                  amount: true,
                  currency: true,
                  status: true,
                  providerSessionId: true,
                  providerPaymentId: true,
                },
              })
            : null;
      if (!payment) {
        logger.warn(
          { eventId: event.id, eventType: event.type },
          "Stripe event did not match a payment",
        );
        return { received: true, ignored: true };
      }
      if (outcome.paymentId && outcome.paymentId !== payment.id) {
        throw appError(
          "Stripe event does not match the payment record.",
          400,
          "PAYMENT_EVENT_MISMATCH",
        );
      }
      if (outcome.invoiceId && outcome.invoiceId !== payment.invoiceId) {
        throw appError(
          "Stripe event does not match the payment record.",
          400,
          "PAYMENT_EVENT_MISMATCH",
        );
      }
      const invoice = await prisma.invoice.findUnique({
        where: { id: payment.invoiceId },
        select: { id: true, currency: true },
      });
      if (!invoice || invoice.id !== outcome.invoiceId) {
        throw appError(
          "Stripe event does not match the invoice record.",
          400,
          "PAYMENT_EVENT_MISMATCH",
        );
      }
      const currency = stripeCurrency(payment.currency);
      if (
        stripeCurrency(invoice.currency) !== currency ||
        outcome.currency?.toLowerCase() !== currency
      ) {
        throw appError(
          "Stripe event currency does not match the payment and invoice.",
          400,
          "PAYMENT_EVENT_MISMATCH",
        );
      }
      if (
        outcome.providerSessionId &&
        payment.providerSessionId &&
        outcome.providerSessionId !== payment.providerSessionId
      ) {
        throw appError(
          "Stripe Checkout session does not match the payment.",
          400,
          "PAYMENT_EVENT_MISMATCH",
        );
      }
      if (
        outcome.providerPaymentId &&
        payment.providerPaymentId &&
        outcome.providerPaymentId !== payment.providerPaymentId
      ) {
        throw appError(
          "Stripe payment intent does not match the payment.",
          400,
          "PAYMENT_EVENT_MISMATCH",
        );
      }
      const expectedAmountMinor = stripeAmountInMinorUnits(payment.amount, currency);
      if (
        outcome.amountMinor !== expectedAmountMinor ||
        (outcome.intentAmountMinor !== undefined &&
          outcome.intentAmountMinor !== expectedAmountMinor)
      ) {
        throw appError(
          "Stripe event amount does not match the payment.",
          400,
          "PAYMENT_EVENT_MISMATCH",
        );
      }
      try {
        const auditTransition = await serializable(prisma, async (transaction) => {
          await transaction.paymentEvent.create({
            data: {
              paymentId: payment.id,
              provider: "STRIPE",
              providerEventId: event.id,
              eventType: event.type,
              payload: eventPayload(event),
              processedAt: new Date(),
            },
          });
          const current = await transaction.payment.findUnique({
            where: { id: payment.id },
            select: { id: true, invoiceId: true, amount: true, status: true },
          });
          if (!current) throw appError("Payment was not found.", 404, "PAYMENT_NOT_FOUND");
          if (outcome.outcome === "SUCCEEDED") {
            if (current.status === "SUCCEEDED") return null;
            if (!isActiveStatus(current.status)) return null;
            const invoice = await transaction.invoice.findUnique({
              where: { id: current.invoiceId },
              select: { total: true, paidAmount: true, status: true },
            });
            if (!invoice || (invoice.status !== "UNPAID" && invoice.status !== "PARTIALLY_PAID")) {
              throw conflict(
                "The invoice is no longer eligible for payment.",
                "INVOICE_NOT_PAYABLE",
              );
            }
            const paidAmount = invoice.paidAmount.plus(current.amount);
            if (paidAmount.gt(invoice.total)) {
              throw conflict(
                "Verified payment exceeds the invoice balance.",
                "PAYMENT_OVERPAYMENT",
              );
            }
            const invoiceStatus = paidAmount.eq(invoice.total) ? "PAID" : "PARTIALLY_PAID";
            const invoiceUpdate = await transaction.invoice.updateMany({
              where: {
                id: current.invoiceId,
                status: { in: ["UNPAID", "PARTIALLY_PAID"] },
                paidAmount: invoice.paidAmount,
              },
              data: {
                paidAmount,
                status: invoiceStatus,
                ...(invoiceStatus === "PAID" ? { paidAt: new Date() } : {}),
              },
            });
            if (invoiceUpdate.count !== 1) {
              throw conflict(
                "Invoice balance changed during payment processing.",
                "PAYMENT_WRITE_CONFLICT",
              );
            }
            const paymentUpdate = await transaction.payment.updateMany({
              where: { id: current.id, status: { in: activeStatuses } },
              data: {
                status: "SUCCEEDED",
                paidAt: new Date(),
                ...(outcome.providerSessionId
                  ? { providerSessionId: outcome.providerSessionId }
                  : {}),
                ...(outcome.providerPaymentId
                  ? { providerPaymentId: outcome.providerPaymentId }
                  : {}),
              },
            });
            if (paymentUpdate.count !== 1) {
              throw conflict(
                "Payment status changed during webhook processing.",
                "PAYMENT_WRITE_CONFLICT",
              );
            }
            return {
              action: "PAYMENT_SUCCEEDED" as const,
              previousStatus: current.status,
              newStatus: "SUCCEEDED" as const,
              invoiceStatus,
            };
          }
          if (outcome.outcome === "PROCESSING") {
            if (current.status === "PENDING") {
              await transaction.payment.updateMany({
                where: { id: current.id, status: "PENDING" },
                data: {
                  status: "PROCESSING",
                  ...(outcome.providerSessionId
                    ? { providerSessionId: outcome.providerSessionId }
                    : {}),
                  ...(outcome.providerPaymentId
                    ? { providerPaymentId: outcome.providerPaymentId }
                    : {}),
                },
              });
              return {
                action: "PAYMENT_PROCESSING" as const,
                previousStatus: current.status,
                newStatus: "PROCESSING" as const,
              };
            }
            return null;
          }
          if (outcome.outcome !== "FAILED" && outcome.outcome !== "CANCELLED") return null;
          const nextStatus = outcome.outcome;
          if (isActiveStatus(current.status)) {
            await transaction.payment.updateMany({
              where: { id: current.id, status: { in: activeStatuses } },
              data: { status: nextStatus },
            });
            return {
              action:
                nextStatus === "FAILED"
                  ? ("PAYMENT_FAILED" as const)
                  : ("PAYMENT_CANCELLED" as const),
              previousStatus: current.status,
              newStatus: nextStatus,
            };
          }
          return null;
        });
        if (auditTransition) {
          await auditLogger.log(
            {
              actorId: auditContext?.actorId ?? null,
              action: auditTransition.action,
              entityType: "Payment",
              entityId: payment.id,
              metadata: {
                invoiceId: payment.invoiceId,
                provider: "STRIPE",
                eventType: event.type,
                previousStatus: auditTransition.previousStatus,
                newStatus: auditTransition.newStatus,
                ...("invoiceStatus" in auditTransition
                  ? { invoiceStatus: auditTransition.invoiceStatus }
                  : {}),
                amount: payment.amount.toFixed(2),
                currency: payment.currency,
              },
              requestId: auditContext?.requestId ?? null,
              ipAddress: auditContext?.ipAddress ?? null,
            },
            prisma,
          );
          if (
            auditTransition.action === "PAYMENT_SUCCEEDED" ||
            auditTransition.action === "PAYMENT_FAILED"
          ) {
            const customerUserId = await resolveCustomerUserId(prisma, payment.customerProfileId);
            if (customerUserId) {
              const succeeded = auditTransition.action === "PAYMENT_SUCCEEDED";
              await notificationWriter.notify(
                {
                  userId: customerUserId,
                  type: "PAYMENT",
                  title: succeeded ? "Payment succeeded" : "Payment failed",
                  body: succeeded
                    ? `Your payment of ${payment.currency} ${payment.amount.toFixed(2)} succeeded.`
                    : `Your payment of ${payment.currency} ${payment.amount.toFixed(2)} could not be completed.`,
                  eventKey: `${auditTransition.action}:${payment.id}`,
                  data: {
                    paymentId: payment.id,
                    invoiceId: payment.invoiceId,
                    ...("invoiceStatus" in auditTransition
                      ? { invoiceStatus: auditTransition.invoiceStatus }
                      : {}),
                    amount: payment.amount.toFixed(2),
                    currency: payment.currency,
                  },
                },
                prisma,
              );
            }
          }
        }
        return { received: true, duplicate: false };
      } catch (error) {
        if (isPrismaCode(error, "P2002")) {
          const existing = await prisma.paymentEvent.findUnique({
            where: { providerEventId: event.id },
            select: { id: true },
          });
          if (existing) return { received: true, duplicate: true };
        }
        throw error;
      }
    },
    validateWebhookSignature(rawBody: Buffer, signature: string | undefined): Stripe.Event {
      const configuration = dependencies.getConfiguration();
      if (
        !configuration.secretKey?.startsWith("sk_test_") ||
        !configuration.webhookSecret?.startsWith("whsec_")
      ) {
        throw appError(
          "Stripe webhook verification is not configured.",
          503,
          "WEBHOOK_NOT_CONFIGURED",
        );
      }
      if (!signature) {
        throw appError("Stripe signature header is required.", 400, "INVALID_STRIPE_SIGNATURE");
      }
      try {
        return dependencies
          .getStripeClient()
          .webhooks.constructEvent(rawBody, signature, configuration.webhookSecret);
      } catch {
        throw appError("Stripe webhook signature is invalid.", 400, "INVALID_STRIPE_SIGNATURE");
      }
    },
  };
}

export const paymentService = createPaymentService(defaultDependencies);
