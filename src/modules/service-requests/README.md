# Service requests

## Customer routes

All customer routes require authentication and the `CUSTOMER` role.

- `POST /api/v1/service-requests`
- `GET /api/v1/service-requests/my`
- `GET /api/v1/service-requests/:requestId`
- `PATCH /api/v1/service-requests/:requestId/cancel`

The customer profile ID and actor ID come from the verified authentication context. Creation validates an active service and an address owned by that customer, then snapshots the service name, Decimal price, currency, and address.

## Admin routes

All admin routes require authentication and the `ADMIN` role.

- `GET /api/v1/admin/service-requests`
- `GET /api/v1/admin/service-requests/:requestId`
- `PATCH /api/v1/admin/service-requests/:requestId/approve`
- `PATCH /api/v1/admin/service-requests/:requestId/reject` with `{ "reason": "..." }`

Only `REQUESTED` requests may be cancelled, approved, or rejected. Every transition creates an immutable status history row. Approval creates the WorkOrder and both status histories in one serializable transaction. The unique `WorkOrder.serviceRequestId` relation and conditional request update prevent duplicate approval.

`ServiceRequest.currencySnapshot` is nullable only for compatibility with existing rows. New requests always capture the service currency, and approval uses that snapshot rather than the current service currency. Existing requests with a WorkOrder can be backfilled from that WorkOrder's required currency. Older requests without a WorkOrder are left NULL and cannot be approved until their historical currency is reconciled explicitly.

## Currency snapshot migration operations

The manual draft is `fieldora_service_request_currency_snapshot_migration.sql`. Review it against the target database and apply it once before deploying code generated from the schema that reads or writes `currencySnapshot`. The draft has no `IF NOT EXISTS` clause; confirm the column is absent before applying it. Take and verify a restorable backup first.

The nullable `ADD COLUMN` has no default and is a metadata-only column addition, but PostgreSQL still takes an `ACCESS EXCLUSIVE` lock on `ServiceRequest`. Because the draft includes the historical backfill in the same transaction, that lock is held until the update and transaction commit complete; ordinary reads and writes to the table can be blocked while it runs. The backfill locks updated request rows and generates WAL in proportion to the rows changed. Check table size, available disk/WAL capacity, and replication lag; schedule a maintenance window with low traffic. If many rows need backfilling, assess a separately reviewed batched backfill rather than running a long all-in-one transaction.

## Legacy currency reconciliation

After the migration, inventory requests still missing currency and see whether a WorkOrder exists:

```sql
SELECT
  request."id",
  request."status",
  request."serviceId",
  request."createdAt",
  work_order."id" AS "workOrderId",
  work_order."currency" AS "workOrderCurrency"
FROM "ServiceRequest" AS request
LEFT JOIN "WorkOrder" AS work_order
  ON work_order."serviceRequestId" = request."id"
WHERE request."currencySnapshot" IS NULL
ORDER BY request."createdAt", request."id";
```

Requests with WorkOrders should have been backfilled from `WorkOrder.currency`, which is the persisted currency used for the agreed WorkOrder price. If any such row remains NULL, investigate it rather than substituting another value.

For requests without WorkOrders, verify currency from an authoritative historical record tied to that specific request, such as an immutable quote, payment record, or auditable customer agreement. The current Service configuration is not an authoritative source for a past request and must never be used to infer its currency. If no authoritative source exists, leave the field NULL; the request must remain blocked from approval.

Update only individually verified records. Review the candidate IDs and evidence first, then use a transaction with an explicit ID, a `currencySnapshot IS NULL` guard, and a `NOT EXISTS` guard for WorkOrders. Inspect the `RETURNING` rows and affected-row count before committing; roll back if the result does not match the reviewed candidates. Run the statements interactively so you can inspect the result before issuing `COMMIT` or `ROLLBACK`; do not paste the whole example as an unattended batch. Example for one verified record (replace the placeholders with reviewed values):

```sql
BEGIN;

UPDATE "ServiceRequest" AS request
SET "currencySnapshot" = 'USD'
WHERE request."id" = '<verified-request-uuid>'
  AND request."currencySnapshot" IS NULL
  AND NOT EXISTS (
    SELECT 1
    FROM "WorkOrder" AS work_order
    WHERE work_order."serviceRequestId" = request."id"
  )
RETURNING request."id", request."status", request."currencySnapshot";
```

After reviewing the returned row and count, issue `COMMIT` only if they match the verified record; otherwise issue `ROLLBACK`.

Do not set a guessed or default currency to clear the NULL. Unresolved legacy requests remain unapprovable until their currency is established from an authoritative source.
