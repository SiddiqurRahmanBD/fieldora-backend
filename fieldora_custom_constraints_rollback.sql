-- Fieldora custom constraint rollback (manual review draft)
-- Run only if intentionally rolling back fieldora_custom_constraints.sql.
-- The btree_gist extension is deliberately retained because it may be used by
-- other database objects or may have been installed before this migration.
-- Run standalone, not inside a runner-managed transaction.

BEGIN;

ALTER TABLE "Payment"
  DROP CONSTRAINT IF EXISTS "Payment_amount_nonnegative";

ALTER TABLE "InvoiceLine"
  DROP CONSTRAINT IF EXISTS "InvoiceLine_quantity_amounts_total_valid";

ALTER TABLE "Invoice"
  DROP CONSTRAINT IF EXISTS "Invoice_amounts_nonnegative";

ALTER TABLE "WorkOrder"
  DROP CONSTRAINT IF EXISTS "WorkOrder_agreedPrice_nonnegative";

ALTER TABLE "ServiceRequest"
  DROP CONSTRAINT IF EXISTS "ServiceRequest_prices_nonnegative";

ALTER TABLE "Service"
  DROP CONSTRAINT IF EXISTS "Service_basePrice_nonnegative";

ALTER TABLE "TechnicianProfile"
  DROP CONSTRAINT IF EXISTS "TechnicianProfile_hourlyRate_nonnegative";

ALTER TABLE "Review"
  DROP CONSTRAINT IF EXISTS "Review_rating_between_1_and_5";

ALTER TABLE "TechnicianAvailability"
  DROP CONSTRAINT IF EXISTS "TechnicianAvailability_valid_day_minutes";

ALTER TABLE "Appointment"
  DROP CONSTRAINT IF EXISTS "Appointment_valid_start_end";

ALTER TABLE "Appointment"
  DROP CONSTRAINT IF EXISTS "Appointment_no_overlapping_active_technician";

DROP INDEX IF EXISTS "Assignment_one_active_per_work_order";
DROP INDEX IF EXISTS "Address_one_active_default_per_customer";

COMMIT;
