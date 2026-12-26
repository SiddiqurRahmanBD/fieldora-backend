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

## Attachments

The attachment APIs use Multer memory storage, allow one image per request, cap files at 5 MB, and accept JPEG, PNG, and WEBP only. The server checks the image signature against the declared MIME type. The Cloudinary asset uses the `authenticated` delivery type and a server-generated ID under `fieldora/work-orders/<workOrderId>`; `WorkOrderAttachment.storageKey` stores that Cloudinary public ID. The application does not persist or return Cloudinary's unrestricted `secure_url`.

Set all three settings together when enabling uploads:

```dotenv
CLOUDINARY_CLOUD_NAME=your-cloud-name
CLOUDINARY_API_KEY=your-api-key
CLOUDINARY_API_SECRET=your-api-secret
```

They are optional at startup. An upload without configuration returns `503 UPLOADS_NOT_CONFIGURED`. Never put real values in `.env.example` or source control.

Technician routes are mounted below `/api/v1/technicians`:

- `POST /me/work-orders/:workOrderId/attachments` — multipart field `file`; requires the technician's accepted assignment and an active matching appointment.
- `GET /me/work-orders/:workOrderId/attachments` — lists metadata and a five-minute Cloudinary private download URL after the same assignment checks.
- `DELETE /me/work-orders/:workOrderId/attachments/:attachmentId` — only the uploader can delete, after assignment checks.

Admin routes are mounted below `/api/v1/admin/work-orders`:

- `GET /:workOrderId/attachments` — safe metadata only.
- `DELETE /:workOrderId/attachments/:attachmentId` — admin deletion.

Customers can call `GET /api/v1/customers/me/work-orders/:workOrderId/attachments` for metadata on their own WorkOrders. Customer image delivery is deferred; the response contains no Cloudinary URL because no customer delivery path is enabled.

Cloudinary authenticated delivery and its `private_download_url` helper support expiring signed download URLs; the implementation requests expiry after five minutes. After a Cloudinary upload, the service rechecks technician authorization and creates the attachment in a serializable Prisma transaction. It checks authorization again in that transaction immediately before creating the upload response URL. Technician listing rechecks authorization immediately before generating each URL. Technician deletion rechecks assignment, appointment, and uploader ownership in a serializable transaction immediately before calling Cloudinary. If upload authorization fails, the database insert is not committed and the service attempts Cloudinary cleanup; a cleanup failure is logged with non-sensitive identifiers while the authorization error is preserved.

PostgreSQL and Cloudinary cannot participate in one atomic transaction. The serializable checks provide the strongest practical database consistency here, but a revocation can still commit after a check/transaction completes and before an external Cloudinary operation starts, and a signed URL already issued remains usable until its five-minute expiry. A Cloudinary failure prevents database deletion. If storage deletion succeeds but database deletion fails, the database error is returned and the inconsistency is logged for repair.

No schema change was required: the existing unique `storageKey` stores the Cloudinary public ID, and the existing file metadata, uploader, and WorkOrder relations are used. No migration draft was created or applied.

## Admin monitoring

ADMIN-only endpoints are mounted under `/api/v1/admin/work-orders`:

- `GET /execution` — paginated list with WorkOrder status and number filters.
- `GET /:workOrderId/execution` — execution details and history.
- `GET /:workOrderId/reports`.
- `GET /:workOrderId/attachments` — safe attachment metadata only.

Responses use explicit selections. Attachment `storageKey` is not returned, and byte sizes are serialized as decimal strings.
