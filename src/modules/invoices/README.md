# Invoice and billing management

## Endpoints and permissions

All admin endpoints require authentication and the database-backed `ADMIN` role:

- `POST /api/v1/admin/work-orders/:workOrderId/invoice` creates a draft invoice.
- `GET /api/v1/admin/invoices` lists invoices with status/customer filters, search, pagination, and allowlisted sorting.
- `GET /api/v1/admin/invoices/:invoiceId` returns an invoice and its line items.
- `PATCH /api/v1/admin/invoices/:invoiceId` edits a draft invoice's lines, tax amount, discount amount, or due date.
- `PATCH /api/v1/admin/invoices/:invoiceId/finalize` changes a draft invoice to `UNPAID` and sets `issuedAt`.
- `PATCH /api/v1/admin/invoices/:invoiceId/cancel` cancels an eligible unpaid invoice.

Customer endpoints require authentication and the `CUSTOMER` role:

- `GET /api/v1/customers/me/invoices` lists only the authenticated customer's invoices.
- `GET /api/v1/customers/me/invoices/:invoiceId` returns only an invoice owned by that customer. Customer identity is resolved from the authenticated user; requests cannot provide a customer ID.

Technicians have no invoice management endpoints. Responses use the common success, created, and pagination envelopes. Invoice and line selections exclude payment provider identifiers, payment records, and other provider data.

## Generation and historical price

Only a non-deleted, non-cancelled `COMPLETED` WorkOrder can be invoiced. Its persisted `agreedPrice`, `serviceNameSnapshot`, and `currency` seed the first line item and invoice. The current Service price is never read. Invalid historical currency or price data blocks generation. Additional charges may be supplied explicitly by an administrator during generation.

The existing unique `Invoice.workOrderId` constraint enforces one invoice per WorkOrder. Generation runs in a Serializable transaction with up to three bounded `P2034` attempts. A repeat request returns `409 INVOICE_ALREADY_EXISTS`; it cannot overwrite the existing invoice or create a second one.

## Decimal calculation and currency

Quantity and unit price are decimal strings. Quantity must be greater than zero and supports at most three decimal places; unit prices and invoice-level amounts support at most two. Each line total is `quantity × unitPrice`, rounded to two decimal places using half-up rounding. Subtotal is the sum of rounded line totals. Total is `subtotal + tax - discountAmount`. Tax and discount are explicit non-negative absolute amounts in the invoice currency; this module does not calculate tax rates or infer tax rules. A discount cannot exceed subtotal plus tax.

Line items have no independent currency column in the existing schema. All lines use the parent invoice's currency; the API does not accept a line currency or perform conversions. Monetary arithmetic and persistence use Prisma Decimal, never JavaScript floating-point arithmetic. Client-supplied subtotal, line totals, total, paid amount, invoice number, and status are rejected by strict schemas.

## Lifecycle and audit boundaries

New invoices start as `DRAFT`. Administrators may edit only draft invoices. Providing `lines` replaces the draft's current line collection; this is an explicit draft edit, not an update to a finalized invoice. The schema has no invoice revision/history model, so draft edits do not preserve prior line versions. Finalization sets `UNPAID` and `issuedAt`; ordinary update input cannot mark an invoice `PAID`, `PARTIALLY_PAID`, or `OVERDUE`. Those payment-related states are reserved for verified payment processing in a later step.

Draft, unpaid, and overdue invoices can be cancelled only when `paidAmount` is zero and there is no active or successful payment history. Invoices are never deleted. This step does not create payments, process provider events, collect funds, or integrate Stripe. Existing pending, processing, successful, refunded, or partially refunded payment rows block cancellation.

The schema has no tax-rate configuration, invoice revision history, or payment verification flow. Those remain separate product/payment-integration work.
