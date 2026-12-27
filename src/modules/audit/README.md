# Audit logs

## Endpoints and permissions

All audit log endpoints require authentication and the database-backed `ADMIN` role. They are mounted under `/api/v1/admin`:

- `GET /api/v1/admin/audit-logs` — paginated list of audit log records with filtering, date range bounds, and sorting.
- `GET /api/v1/admin/audit-logs/:auditLogId` — retrieve a single audit log record by UUID. Returns `404 AUDIT_LOG_NOT_FOUND` when missing.

Customers and technicians have no access to audit logs.

## Query parameters

The list endpoint validates query parameters strictly (unknown parameters return `400`):

- `page` — integer `>= 1` (default `1`).
- `pageSize` — integer `1`–`100` (default `20`).
- `actorId` — optional UUID matching the actor user.
- `action` — optional case-insensitive substring match (1–120 characters).
- `entityType` — optional exact entity type match (1–120 characters).
- `entityId` — optional exact entity identifier match (1–64 characters).
- `startDate` — optional ISO 8601 datetime inclusive lower bound on `createdAt`.
- `endDate` — optional ISO 8601 datetime inclusive upper bound on `createdAt`. Must be on or after `startDate`.
- `sortBy` — allowlisted to `createdAt` (default `createdAt`).
- `sortOrder` — `asc` or `desc` (default `desc`), with `id` ascending as a deterministic tie-breaker.

## Responses

- `GET /api/v1/admin/audit-logs` returns the standard paginated envelope (`{ success: true, message, data: { items, pagination } }`).
- `GET /api/v1/admin/audit-logs/:auditLogId` returns the standard success envelope (`{ success: true, message, data }`).

## Metadata redaction and persistence

`auditService.log(data, prismaOverride?)` recursively sanitizes `metadata` before writing and again during serialization. Keys matching `password`, `token`, `secret`, `credential`, `card`, `cvv`, `authorization`, `cookie`, or `key` (case-insensitive) are replaced with `"[REDACTED]"`. `null` and `undefined` metadata are persisted using `Prisma.DbNull`. Non-finite numbers become `null`, dates are converted to ISO strings, and bigints are converted to strings.

Persistence failures inside `auditService.log()` are caught and logged as a warning containing only `action`, `entityType`, and `errorType` so audit logging never breaks the primary business operation.

## Transaction safety

Domain services invoke `auditService.log(event, prisma)` **after** the business mutation/transaction commits. In PostgreSQL, catching a failed `tx.auditLog.create()` inside an interactive transaction would still abort the transaction (`25P02`), so post-commit logging guarantees that:

- Failed, unauthorized, or rolled-back mutations never emit success audit events.
- Audit log persistence failures never abort or break the primary business operation.
- No nested transactions are introduced.

Controllers attach `{ actorId, requestId, ipAddress }` via `extractAuditContext(request)`. Stripe webhooks pass `actorId: null` with the request metadata.

## Integrated audit events

| Area | Action | Entity type | Metadata fields |
| --- | --- | --- | --- |
| Users / Technicians | `TECHNICIAN_CREATED` | `User` | `role`, `status`, `technicianProfileId` |
| Users / Technicians | `USER_STATUS_UPDATED` | `User` | `role`, `previousStatus`, `newStatus` |
| Users / Technicians | `TECHNICIAN_RATE_UPDATED` | `TechnicianProfile` | `userId`, `hourlyRate` |
| Service Requests | `SERVICE_REQUEST_APPROVED` | `ServiceRequest` | `previousStatus`, `newStatus`, `workOrderId`, `workOrderNumber` |
| Service Requests | `SERVICE_REQUEST_REJECTED` | `ServiceRequest` | `previousStatus`, `newStatus` |
| Scheduling | `ASSIGNMENT_CREATED` | `Assignment` | `workOrderId`, `technicianProfileId`, `status` |
| Scheduling | `ASSIGNMENT_REASSIGNED` | `Assignment` | `workOrderId`, `previousAssignmentId`, `previousTechnicianProfileId`, `newTechnicianProfileId`, `cancelledAppointmentsCount` |
| Scheduling | `APPOINTMENT_CREATED` | `Appointment` | `workOrderId`, `assignmentId`, `technicianProfileId`, `startsAt`, `endsAt`, `status` |
| Scheduling | `APPOINTMENT_RESCHEDULED` | `Appointment` | `workOrderId`, `assignmentId`, `technicianProfileId`, `previousAppointmentId`, `startsAt`, `endsAt` |
| Scheduling | `APPOINTMENT_CANCELLED` | `Appointment` | `workOrderId`, `reason` |
| Scheduling | `WORK_ORDER_STATUS_CHANGED` | `WorkOrder` | `previousStatus`, `newStatus`, `appointmentId` |
| Scheduling | `WORK_ORDER_CANCELLED` | `WorkOrder` | `previousStatus`, `newStatus`, `cancelledAppointmentsCount`, `cancelledAssignmentsCount` |
| Work Execution | `WORK_ORDER_STARTED` | `WorkOrder` | `previousStatus`, `newStatus`, `assignmentId`, `appointmentId` |
| Work Execution | `WORK_ORDER_COMPLETED` | `WorkOrder` | `previousStatus`, `newStatus`, `assignmentId`, `appointmentId`, `reportId` |
| Invoices | `INVOICE_CREATED` | `Invoice` | `workOrderId`, `invoiceNumber`, `status`, `total`, `currency` |
| Invoices | `INVOICE_FINALIZED` | `Invoice` | `invoiceNumber`, `previousStatus`, `newStatus`, `total`, `currency` |
| Invoices | `INVOICE_CANCELLED` | `Invoice` | `invoiceNumber`, `previousStatus`, `newStatus` |
| Payments | `PAYMENT_CHECKOUT_CREATED` | `Payment` | `invoiceId`, `provider`, `status`, `amount`, `currency` |
| Payments | `PAYMENT_CHECKOUT_EXPIRED` | `Payment` | `invoiceId`, `provider`, `status`, `amount`, `currency` |
| Payments | `PAYMENT_SUCCEEDED` | `Payment` | `invoiceId`, `provider`, `eventType`, `previousStatus`, `newStatus`, `invoiceStatus`, `amount`, `currency` |
| Payments | `PAYMENT_PROCESSING` | `Payment` | `invoiceId`, `provider`, `eventType`, `previousStatus`, `newStatus`, `amount`, `currency` |
| Payments | `PAYMENT_FAILED` | `Payment` | `invoiceId`, `provider`, `eventType`, `previousStatus`, `newStatus`, `amount`, `currency` |
| Payments | `PAYMENT_CANCELLED` | `Payment` | `invoiceId`, `provider`, `eventType`, `previousStatus`, `newStatus`, `amount`, `currency` |
| Reviews | `REVIEW_SUBMITTED` | `Review` | `workOrderId`, `rating`, `isPublished` |
| Reviews | `REVIEW_MODERATED` | `Review` | `workOrderId`, `isPublished` |
| Addresses | `ADDRESS_CREATED` | `Address` | `countryCode`, `isDefault` |
| Addresses | `ADDRESS_UPDATED` | `Address` | `countryCode`, `isDefault`, `updatedFields` |
| Addresses | `ADDRESS_DELETED` | `Address` | `softDeleted` |

Free-text reasons/comments, passwords, tokens, cookies, emails, phones, street addresses, Stripe URLs/secrets/provider IDs, and raw webhook payloads are intentionally excluded from audit metadata.
