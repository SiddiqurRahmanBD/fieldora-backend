# Notifications

In-app notification module backed by the existing Prisma `Notification` model and `NotificationType` enum. No email/SMS provider is configured or used. No schema changes or migrations are required.

## Endpoints and permissions

### Authenticated users (`CUSTOMER`, `TECHNICIAN`, `ADMIN`)

Mounted under `/api/v1/notifications`. Every query and mutation is strictly scoped to `userId = request.authenticatedUser.id`; attempting to access, mark read, or delete another user's notification returns `404 NOTIFICATION_NOT_FOUND`.

- `GET /api/v1/notifications` — paginated list of the caller's notifications (`page`, `pageSize`, `type`, `isRead`, `sortBy`, `sortOrder`).
- `PATCH /api/v1/notifications/read-all` — mark all unread notifications owned by the caller as read. Returns `{ updatedCount }`.
- `GET /api/v1/notifications/:notificationId` — retrieve a single owned notification.
- `PATCH /api/v1/notifications/:notificationId/read` — mark a single owned notification as read (idempotent: preserves existing `readAt`).
- `DELETE /api/v1/notifications/:notificationId` — permanently delete an owned notification (hard delete, matching `WorkOrderAttachment` conventions since `Notification` has no `deletedAt` column). Returns `{ id }`.

### Administrators (`ADMIN` only)

Mounted under `/api/v1/admin`:

- `GET /api/v1/admin/notifications` — paginated list across all users with optional `userId`, `type`, `isRead`, `startDate`, `endDate`, `sortBy`, `sortOrder` filters. `endDate` must be on or after `startDate`.
- `POST /api/v1/admin/notifications` — create a notification for an existing non-deleted user (`404 USER_NOT_FOUND` if missing; `409 NOTIFICATION_DUPLICATE` if `eventKey` already exists for the same `userId` and `type`).
- `GET /api/v1/admin/notifications/:notificationId` — retrieve any notification by UUID.
- `DELETE /api/v1/admin/notifications/:notificationId` — permanently delete any notification by UUID.

## Deduplication and failure isolation

Workflow notifications call `notificationService.notify(input, prisma)` **after** the primary business transaction commits, using deterministic `eventKey` values stored inside `Notification.data.eventKey`.

- Before inserting, `notify()` checks for an existing notification matching `(userId, type, data.eventKey)` and skips duplicates.
- Any persistence error is caught and logged safely with only `type` and `errorType` so notification failures never break primary business operations.
- Payload JSON is recursively sanitized to redact keys matching `password`, `token`, `secret`, `credential`, `card`, `cvv`, `authorization`, `cookie`, or `key` (excluding `eventKey`). Null/undefined `data` uses `Prisma.DbNull`.

## Integrated notification events

| Workflow | `type` | `eventKey` | Recipient |
| --- | --- | --- | --- |
| Service Request approved | `REQUEST` | `SERVICE_REQUEST_APPROVED:<requestId>` | Customer |
| Service Request rejected | `REQUEST` | `SERVICE_REQUEST_REJECTED:<requestId>` | Customer |
| Assignment created | `ASSIGNMENT` | `ASSIGNMENT_CREATED:<assignmentId>` | Technician |
| Assignment reassigned (new) | `ASSIGNMENT` | `ASSIGNMENT_CREATED:<newAssignmentId>` | New Technician |
| Assignment reassigned (old) | `ASSIGNMENT` | `ASSIGNMENT_REASSIGNED_AWAY:<oldAssignmentId>` | Previous Technician |
| Appointment scheduled | `APPOINTMENT` | `APPOINTMENT_CREATED:<appointmentId>` | Technician & Customer |
| Appointment rescheduled | `APPOINTMENT` | `APPOINTMENT_RESCHEDULED:<newAppointmentId>` | Technician & Customer |
| Appointment cancelled (reassignment) | `APPOINTMENT` | `APPOINTMENT_CANCELLED:<appointmentId>` | Previous Technician & Customer |
| Work Order cancelled | `WORK_ORDER` | `WORK_ORDER_CANCELLED:<workOrderId>` | Customer & affected Technicians |
| Work Order completed | `WORK_ORDER` | `WORK_ORDER_COMPLETED:<workOrderId>` | Customer |
| Invoice created | `INVOICE` | `INVOICE_CREATED:<invoiceId>` | Customer |
| Invoice finalized | `INVOICE` | `INVOICE_FINALIZED:<invoiceId>` | Customer |
| Payment succeeded (Stripe) | `PAYMENT` | `PAYMENT_SUCCEEDED:<paymentId>` | Customer |
| Payment failed (Stripe) | `PAYMENT` | `PAYMENT_FAILED:<paymentId>` | Customer |
| Review moderated | `REVIEW` | `REVIEW_MODERATED:<reviewId>:<published\|unpublished>` | Customer |
