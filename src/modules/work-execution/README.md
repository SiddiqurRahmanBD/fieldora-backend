# Technician work execution

## Technician endpoints

All technician endpoints are mounted under `/api/v1/technicians`, require `authenticate`, and authorize only the database-backed `TECHNICIAN` role:

- `GET /me/work-orders` — paginated work assigned to the authenticated technician.
- `GET /me/work-orders/:workOrderId` and `GET /me/work-orders/:workOrderId/reports`.
- `POST /me/work-orders/:workOrderId/arrival`.
- `PATCH /me/work-orders/:workOrderId/start`.
- `PATCH /me/work-orders/:workOrderId/progress`.
- `POST /me/work-orders/:workOrderId/report`.
- `PATCH /me/work-orders/:workOrderId/complete`.

Technician IDs come from the active profile linked to the authenticated user. Reads are scoped to that technician's accepted or completed assignment; execution writes require their accepted assignment and a matching active appointment. Request bodies do not accept assignment, technician, actor, or WorkOrder status fields.

## Lifecycle and persistence

The supported execution sequence is `SCHEDULED` → arrival recorded → `IN_PROGRESS` → progress/report updates → `COMPLETED`. Arrival and progress are persisted as `WorkOrderStatusHistory` events using the existing `metadata` JSON field. Arrival is a `SCHEDULED` to `SCHEDULED` event, so it does not invent a WorkOrder status or an arrival timestamp column. Progress values are integers from 0 through 99, are monotonic, and cannot complete work by themselves. `ON_HOLD`, `CANCELLED`, and `COMPLETED` WorkOrders cannot be started or modified through execution endpoints.

Starting work atomically changes the WorkOrder from `SCHEDULED` to `IN_PROGRESS`, changes the matching Appointment to `IN_PROGRESS`, and writes status history. Completion requires an in-progress matching appointment and a ServiceReport by the assigned technician; it atomically completes the WorkOrder, Appointment, and Assignment and writes status history. Conditional updates and Serializable transactions with bounded `P2034` retries protect concurrent transitions.

Service reports are append-only records. A WorkOrder may have multiple reports, and its assigned technician may submit additional reports while the WorkOrder is `IN_PROGRESS`. Each submission creates a new record linked to that WorkOrder and the authenticated technician; reports are not overwritten or deleted by these endpoints. Completed and cancelled WorkOrders reject new reports. Completion requires at least one report linked to the WorkOrder and assigned technician; when selecting the report associated with completion, the service uses the latest `createdAt` first, with `id` as a deterministic tie-breaker.

Reports use only existing fields: `summary` for work performed, `findings` for structured diagnosis/details, `recommendations`, and `materialsUsed`. The schema has no separate technician-notes or completion-summary columns; notes supplied with progress updates are stored in status history.

## Admin monitoring and attachments

ADMIN-only endpoints are mounted under `/api/v1/admin/work-orders`:

- `GET /execution` — paginated list with WorkOrder status and number filters.
- `GET /:workOrderId/execution` — execution details and history.
- `GET /:workOrderId/reports`.
- `GET /:workOrderId/attachments` — safe attachment metadata only.

Responses use explicit selections. Attachment `storageKey` is not returned, and byte sizes are serialized as decimal strings. The repository has no Cloudinary SDK, Multer middleware, upload route, or download authorization flow. No upload behavior is claimed or implemented; existing attachment metadata can only be monitored by ADMIN.
