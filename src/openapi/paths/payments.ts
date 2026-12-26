import { openApiRegistry } from "../registry.js";
import { bearerRoles, operationResponses, parameterRef, requestSchemaRef } from "./helpers.js";

openApiRegistry.registerPath({
  method: "get",
  path: "/api/v1/admin/payments",
  operationId: "adminListPayments",
  tags: ["Payments"],
  summary: "List payments",
  description:
    "Filters by payment status, customer profile, and invoice. Results sort by createdAt descending by default. Provider session and payment intent identifiers are not included in the response.",
  ...bearerRoles(["ADMIN"]),
  parameters: [
    parameterRef("PageQueryParameter"),
    parameterRef("PageSizeQueryParameter"),
    parameterRef("PaymentStatusQueryParameter"),
    parameterRef("CustomerProfileIdQueryParameter"),
    parameterRef("InvoiceIdQueryParameter"),
    parameterRef("PaymentSortByQueryParameter"),
    parameterRef("DescendingSortOrderQueryParameter"),
  ],
  responses: operationResponses("PaymentListSuccess", 200, [400, 401, 403, 500]),
});

openApiRegistry.registerPath({
  method: "get",
  path: "/api/v1/admin/payments/{paymentId}",
  operationId: "adminGetPayment",
  tags: ["Payments"],
  summary: "Get a payment",
  description:
    "Returns payment identity, invoice and customer profile identifiers, provider, status, amount, currency, and timestamps; provider session and payment intent identifiers are not selected.",
  ...bearerRoles(["ADMIN"]),
  parameters: [parameterRef("PaymentIdPathParameter")],
  responses: operationResponses("PaymentSuccess", 200, [400, 401, 403, 404, 500]),
});

openApiRegistry.registerPath({
  method: "post",
  path: "/api/v1/customers/me/invoices/{invoiceId}/payments/checkout",
  operationId: "createInvoiceCheckoutSession",
  tags: ["Payments"],
  summary: "Create or retrieve an invoice Checkout session",
  description:
    "No request body is accepted. The amount is the full outstanding invoice balance (total minus paidAmount), and the currency comes from the invoice; clients cannot set either. The response returns paymentId, status, amount, currency, and a nullable checkoutUrl. Repeated eligible requests may reuse the existing payment/session and persisted provider idempotency key; no client idempotency key is accepted.",
  ...bearerRoles(["CUSTOMER"]),
  parameters: [parameterRef("InvoiceIdPathParameter")],
  responses: operationResponses(
    "CheckoutSessionCreated",
    201,
    [400, 401, 403, 404, 409, 500, 502, 503],
  ),
});

openApiRegistry.registerPath({
  method: "get",
  path: "/api/v1/customers/me/payments",
  operationId: "listMyPayments",
  tags: ["Payments"],
  summary: "List my payments",
  description:
    "Results are scoped to the customer profile associated with the authenticated user. Pagination defaults to page 1 and pageSize 20, capped at 100; sorting defaults to createdAt descending.",
  ...bearerRoles(["CUSTOMER"]),
  parameters: [
    parameterRef("PageQueryParameter"),
    parameterRef("PageSizeQueryParameter"),
    parameterRef("PaymentStatusQueryParameter"),
    parameterRef("PaymentSortByQueryParameter"),
    parameterRef("DescendingSortOrderQueryParameter"),
  ],
  responses: operationResponses("PaymentListSuccess", 200, [400, 401, 403, 404, 500]),
});

openApiRegistry.registerPath({
  method: "get",
  path: "/api/v1/customers/me/payments/{paymentId}",
  operationId: "getMyPayment",
  tags: ["Payments"],
  summary: "Get one of my payments",
  description:
    "The payment is returned only when its customerProfileId matches the profile associated with the authenticated user.",
  ...bearerRoles(["CUSTOMER"]),
  parameters: [parameterRef("PaymentIdPathParameter")],
  responses: operationResponses("PaymentSuccess", 200, [400, 401, 403, 404, 500]),
});

openApiRegistry.registerPath({
  method: "post",
  path: "/api/v1/payments/stripe/webhook",
  operationId: "receiveStripeWebhook",
  tags: ["Payments"],
  summary: "Receive a Stripe webhook event",
  description:
    "Stripe signature verification uses the exact raw request bytes before ordinary JSON parsing. Express applies a 1 MiB raw-body parser for application/json on this route, before the application's general JSON parser. Provide Stripe-Signature through the StripeSignatureHeader security scheme; Bearer authentication is not used. Unknown events are acknowledged as ignored, and duplicate event delivery is acknowledged as a duplicate.",
  security: [{ StripeSignatureHeader: [] }],
  request: {
    body: {
      required: true,
      description:
        "A Stripe JSON event sent as application/json. The server verifies the signature against the unparsed raw body bytes.",
      content: {
        "application/json": { schema: requestSchemaRef("StripeWebhookPayload") },
      },
    },
  },
  responses: operationResponses("StripeWebhookSuccess", 200, [400, 403, 409, 500, 503]),
});
