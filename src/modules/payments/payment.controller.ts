import type { Request, RequestHandler } from "express";
import type { ValidationMiddleware } from "../../middleware/validate.js";
import { AppError } from "../../shared/errors/app-error.js";
import { sendPaginated, sendSuccess } from "../../shared/utils/api-response.js";
import { extractAuditContext } from "../audit/audit.service.js";
import type {
  adminPaymentListQuerySchema,
  checkoutParamsSchema,
  customerPaymentListQuerySchema,
  paymentIdParamsSchema,
} from "./payment.schemas.js";
import { paymentService } from "./payment.service.js";

type CheckoutValidation = ValidationMiddleware<{ params: typeof checkoutParamsSchema }>;
type PaymentValidation = ValidationMiddleware<{ params: typeof paymentIdParamsSchema }>;
type AdminListValidation = ValidationMiddleware<{ query: typeof adminPaymentListQuerySchema }>;
type CustomerListValidation = ValidationMiddleware<{
  query: typeof customerPaymentListQuerySchema;
}>;

function userId(request: Request): string {
  const id = request.authenticatedUser?.id;
  if (!id) throw new AppError("Authentication is required.", 401, "AUTHENTICATION_REQUIRED");
  return id;
}

export function createCheckoutController(validation: CheckoutValidation): RequestHandler {
  return async (request, response) => {
    const { invoiceId } = validation.getData(request).params;
    const result = await paymentService.createCheckout(
      userId(request),
      invoiceId,
      extractAuditContext(request),
    );
    sendSuccess(response, "Checkout session created.", result, 201);
  };
}

export function createCustomerPaymentListController(
  validation: CustomerListValidation,
): RequestHandler {
  return async (request, response) => {
    const result = await paymentService.listMine(
      userId(request),
      validation.getData(request).query,
    );
    sendPaginated(response, "Payments retrieved.", result.items, result);
  };
}

export function createCustomerPaymentGetController(validation: PaymentValidation): RequestHandler {
  return async (request, response) => {
    const { paymentId } = validation.getData(request).params;
    sendSuccess(
      response,
      "Payment retrieved.",
      await paymentService.getMine(userId(request), paymentId),
    );
  };
}

export function createAdminPaymentListController(validation: AdminListValidation): RequestHandler {
  return async (request, response) => {
    const result = await paymentService.listAdmin(validation.getData(request).query);
    sendPaginated(response, "Payments retrieved.", result.items, result);
  };
}

export function createAdminPaymentGetController(validation: PaymentValidation): RequestHandler {
  return async (request, response) => {
    const { paymentId } = validation.getData(request).params;
    sendSuccess(response, "Payment retrieved.", await paymentService.getAdmin(paymentId));
  };
}

export const stripeWebhookController: RequestHandler = async (request, response) => {
  if (!Buffer.isBuffer(request.body)) {
    throw new AppError("Raw Stripe webhook body is unavailable.", 400, "INVALID_WEBHOOK_BODY");
  }
  const event = paymentService.validateWebhookSignature(
    request.body,
    request.get("stripe-signature"),
  );
  const result = await paymentService.processWebhookEvent(event, {
    actorId: null,
    requestId: request.requestId ?? null,
    ipAddress: request.ip ?? null,
  });
  sendSuccess(response, "Webhook received.", result);
};
