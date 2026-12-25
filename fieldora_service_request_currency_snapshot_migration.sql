-- Fieldora ServiceRequest currency snapshot migration draft (manual review only).
--
-- The nullable CHAR(3) column matches Service.currency and WorkOrder.currency.
-- Existing requests with a WorkOrder are backfilled only from that WorkOrder's
-- persisted currency, which is the historical agreed-currency record. Requests
-- without a WorkOrder remain NULL because their historical currency cannot be
-- reliably inferred from the current Service row.
--
-- Apply-once preflight:
--   * Confirm the target schema is the intended PostgreSQL schema and that
--     "ServiceRequest" and "WorkOrder" have the exact columns referenced here.
--   * Confirm "ServiceRequest"."currencySnapshot" does not already exist. This
--     draft intentionally has no IF NOT EXISTS clause and is not idempotent.
--   * Take and verify a restorable backup before applying the draft.
--
-- Locking and transaction duration:
--   * ADD COLUMN without a default is a metadata change, but ALTER TABLE takes
--     an ACCESS EXCLUSIVE lock on "ServiceRequest". Because this draft wraps
--     the backfill in the same transaction, that table lock is held through
--     the UPDATE and until COMMIT. Ordinary reads and writes can wait behind it.
--   * The UPDATE scans matching WorkOrder rows and updates linked request rows.
--     Its duration depends on the number of matches and current database load.
--     Updated rows are locked until commit.
--
-- WAL and operations:
--   * The backfill generates WAL proportional to the rows updated, in addition
--     to normal transactional overhead. Allow for WAL retention, replication
--     lag, disk headroom, and subsequent vacuum work before applying it.
--   * Review the expected row count first and apply during a maintenance window
--     with low application traffic. For a large table, plan and review a
--     separately batched backfill instead of extending this all-in-one
--     transaction without assessing its lock and WAL impact.
--
-- Deployment order:
--   1. Review and apply this SQL draft once, before deploying code generated
--      from the Prisma schema that reads or writes currencySnapshot.
--   2. Deploy the application only after the column is present.
--   3. Follow the legacy request reconciliation procedure in
--      src/modules/service-requests/README.md. Requests that remain NULL are
--      intentionally blocked from approval by the application.
--
-- Do not execute until reviewed against the target database. No migration was
-- applied as part of this change.

BEGIN;

ALTER TABLE "ServiceRequest"
  ADD COLUMN "currencySnapshot" CHAR(3);

UPDATE "ServiceRequest" AS request
SET "currencySnapshot" = work_order."currency"
FROM "WorkOrder" AS work_order
WHERE work_order."serviceRequestId" = request."id"
  AND request."currencySnapshot" IS NULL;

COMMIT;
