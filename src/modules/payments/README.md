# Stripe payments

## Test Mode setup

Install/configure Stripe Test Mode credentials only. Set `STRIPE_SECRET_KEY` to an `sk_test_` key and `STRIPE_WEBHOOK_SECRET` to a `whsec_` signing secret for the local or deployed test webhook. When any Stripe setting is present, all four settings are required. Set `STRIPE_SUCCESS_URL` and `STRIPE_CANCEL_URL` to valid HTTP or HTTPS client URLs (localhost is suitable for local development); the success URL must preserve Stripe's `{CHECKOUT_SESSION_ID}` placeholder. Configuration errors identify the setting without printing its value.

Never put real secrets in source control. `.env.example` contains placeholders; use a local `.env` or a secret manager for actual values.

## Checkout flow

1. An authenticated `CUSTOMER` starts checkout for an invoice they own.
2. The service reads invoice status, total, paid amount, and currency from Prisma. The request cannot provide an amount or currency.
3. A serializable transaction rejects ineligible invoices, calculates the outstanding amount with Prisma Decimal, and reserves a `PENDING` Stripe payment. Retries reuse that payment's persisted Stripe idempotency key. If a session ID is already stored, the server retrieves that session instead of creating another one.
4. Stripe Checkout is created with Test Mode credentials and metadata containing the persisted payment and invoice IDs. The payment becomes `PROCESSING` after a Checkout session is returned.
5. The success redirect is only a browser navigation. It does not mark the payment successful. A verified webhook is the only path that records success.

Checkout charges the current full outstanding balance. A previously paid partial amount is supported; clients cannot set a smaller amount. Stripe amounts are converted to integer minor units with Prisma Decimal and rejected if conversion would require rounding or exceed JavaScript's safe integer range. Zero-decimal currencies use integer amounts. ISK and UGX are special: their charge amount is represented with two decimals, but fractional whole currency units are rejected. HUF and TWD retain two-decimal charge amounts; their zero-decimal payout restrictions do not apply to Checkout charges. The currency allowlist and conversion follow the [Stripe currency documentation](https://docs.stripe.com/currencies). Availability and amount limits may depend on the account country and payment method.

## Webhooks and local testing

The endpoint is `POST /api/v1/payments/stripe/webhook`. Express applies `express.raw({ type: "application/json" })` only to this route before the normal JSON parser. The handler uses Stripe's official SDK `constructEvent` with the exact raw Buffer and `STRIPE_WEBHOOK_SECRET`.

For local development, run Stripe CLI in test mode and forward events to the local API, for example:

```sh
stripe listen --forward-to localhost:3000/api/v1/payments/stripe/webhook
```

Copy the CLI's `whsec_` value into the local environment. Use Stripe test cards and never a live key. Automated tests mock both Prisma and Stripe; they do not contact Stripe or PostgreSQL.

Relevant events are `checkout.session.completed`, `checkout.session.expired`, `checkout.session.async_payment_succeeded`, `checkout.session.async_payment_failed`, `payment_intent.succeeded`, and `payment_intent.payment_failed`. Handled Checkout Session events require a non-empty session ID, `amount_total`, `currency`, and payment/invoice metadata. PaymentIntent events require a non-empty intent ID, amount, currency, and payment/invoice metadata; successful intents also require a valid `amount_received`. These values and any supplied provider IDs are checked against the stored Payment and Invoice. The Checkout Session's `payment_intent` field remains optional because Stripe may not provide it for every supported payment method or event. Checkout completion with a non-paid session moves the payment to `PROCESSING`; it does not apply money. A failed PaymentIntent attempt is recorded but leaves the Checkout payment non-terminal so a later attempt can succeed. Only an async Checkout failure or an expired Checkout Session makes that payment terminally failed/cancelled.

## Lifecycle and idempotency

The lifecycle uses the existing `PaymentStatus` values: `PENDING` then `PROCESSING`, followed by `SUCCEEDED`, `FAILED`, or `CANCELLED`. A `payment_intent.payment_failed` event cannot reverse a success or close an open Checkout session. Verified success updates `Invoice.paidAmount`, `Invoice.status` (`PARTIALLY_PAID` or `PAID`), and `paidAt` in one serializable transaction. Failed and expired sessions do not change the invoice balance. Refunds are not implemented.

Stripe Checkout creation uses a Stripe idempotency key tied to the persisted payment. The schema's unique `Payment.providerSessionId`, `Payment.providerPaymentId`, and `Payment.idempotencyKey` prevent duplicate provider identifiers. `PaymentEvent.providerEventId` is unique and webhook event creation and financial changes share a database transaction, so repeated deliveries cannot apply the same successful payment twice.

The schema does not have a unique constraint for one active payment per invoice. The service checks pending/processing payments within a serializable transaction and maps the proposed partial-index conflict to `409 PAYMENT_ALREADY_IN_PROGRESS`. The migration draft is [20261226_payment_active_per_invoice.sql](../../../prisma/migration-drafts/20261226_payment_active_per_invoice.sql); it is outside Prisma's automatic migration directory and has not been run.

Deployment order for that draft:

1. Deploy the application code. It safely reuses pending reservations and open Checkout Sessions.
2. Run the draft's preflight query in an approved database change window and stop if it returns rows.
3. Reconcile duplicate active payments with an operator decision. Do not arbitrarily delete or cancel payment history.
4. Apply the reviewed partial unique index through the normal migration/change process.
5. Verify the index exists and exercise a concurrent checkout in the deployed environment.

The index enforces one `PENDING` or `PROCESSING` row per invoice. A concurrent insert that violates it is returned to the API as `409 PAYMENT_ALREADY_IN_PROGRESS`. The preflight and rollback SQL are drafts only. Mock tests do not prove production PostgreSQL concurrency behavior. No schema change is required for webhook event idempotency; the existing unique event constraint is present.

## API endpoints

| Method | Endpoint | Access | Purpose |
| --- | --- | --- | --- |
| POST | `/api/v1/customers/me/invoices/:invoiceId/payments/checkout` | CUSTOMER | Create a test-mode Checkout session for the invoice's outstanding balance |
| GET | `/api/v1/customers/me/payments` | CUSTOMER | Paginated, status-filterable own payment history |
| GET | `/api/v1/customers/me/payments/:paymentId` | CUSTOMER | Retrieve an own payment |
| GET | `/api/v1/admin/payments` | ADMIN | Paginated payment list with status, customer, invoice, and sort filters |
| GET | `/api/v1/admin/payments/:paymentId` | ADMIN | Retrieve a payment |
| POST | `/api/v1/payments/stripe/webhook` | Stripe signature | Receive verified Stripe events |

API responses do not expose provider session/payment IDs, event payloads, card data, or Stripe secrets. Technicians have no payment routes.

## Security and limitations

Ownership is derived from the authenticated user and `CustomerProfile`. Invoice amount and currency always come from persisted records. Payment status and invoice status are never changed by the return URL. Webhook events must have a valid signature and match stored payment/invoice metadata, currency, amount, and provider identifiers.

There is no database constraint for one active payment per invoice. Serializable service transactions are used, but deployment-level concurrency guarantees must be confirmed with PostgreSQL. Existing webhook event uniqueness and provider ID uniqueness are defined in Prisma. The integration does not support refunds or automatic overdue status changes.
