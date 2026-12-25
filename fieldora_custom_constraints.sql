-- Fieldora custom PostgreSQL constraints (manual review draft)
--
-- Apply only after reviewing fieldora_constraints_preflight.sql against the
-- target database and confirming there are no equivalent existing objects or
-- data violations. Prisma schema has no @@map/@map directives; the quoted
-- identifiers below are its generated PostgreSQL table/column/type names.
--
-- Compatibility: PostgreSQL 10+ btree_gist provides the UUID GiST equality
-- operator class used here; use a currently supported PostgreSQL release and
-- ensure its matching btree_gist extension package is installed on the server.
-- btree_gist is trusted in standard PostgreSQL distributions, so installation
-- requires CREATE on the current database (or an administrator can install it).
-- The role also needs ownership/DDL privileges on the affected tables/schema.
-- All statements below are transactional; no CONCURRENTLY/VACUUM operation is
-- used. Run standalone, not inside a runner-managed transaction.

-- ============================= UP =========================================

-- Run this file standalone, not inside a runner-managed transaction.
-- PostgreSQL rolls back the entire set if any statement fails.
BEGIN;

-- Check NULL hourly rates before any DDL (including extension creation).
-- Existing rows are never updated or defaulted by this migration.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM "TechnicianProfile"
    WHERE "hourlyRate" IS NULL
  ) THEN
    RAISE EXCEPTION
      'TechnicianProfile.hourlyRate contains NULL values; resolve them explicitly before applying constraints';
  END IF;
END;
$$;

-- Fail explicitly on a repeated/partially applied copy with these names.
-- The separate preflight inventory must still be reviewed for equivalent
-- objects installed under different names.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE connamespace = (
      SELECT oid FROM pg_namespace WHERE nspname = current_schema()
    )
      AND conname IN (
        'Appointment_no_overlapping_active_technician',
        'Appointment_valid_start_end',
        'TechnicianAvailability_valid_day_minutes',
        'Review_rating_between_1_and_5',
        'TechnicianProfile_hourlyRate_nonnegative',
        'Service_basePrice_nonnegative',
        'ServiceRequest_prices_nonnegative',
        'WorkOrder_agreedPrice_nonnegative',
        'Invoice_amounts_nonnegative',
        'InvoiceLine_quantity_amounts_total_valid',
        'Payment_amount_nonnegative'
      )
  ) OR EXISTS (
    SELECT 1
    FROM pg_class AS idx
    JOIN pg_namespace AS ns ON ns.oid = idx.relnamespace
    WHERE ns.nspname = current_schema()
      AND idx.relkind = 'i'
      AND idx.relname IN (
        'Address_one_active_default_per_customer',
        'Assignment_one_active_per_work_order'
      )
  ) THEN
    RAISE EXCEPTION
      'A Fieldora custom constraint/index name already exists; inspect the preflight inventory before proceeding';
  END IF;
END;
$$;

CREATE EXTENSION IF NOT EXISTS btree_gist;

-- One default, non-soft-deleted Address per customer.
CREATE UNIQUE INDEX "Address_one_active_default_per_customer"
  ON "Address" ("customerId")
  WHERE ("isDefault" = TRUE AND "deletedAt" IS NULL);

-- At most one active (pending or accepted) Assignment per WorkOrder.
CREATE UNIQUE INDEX "Assignment_one_active_per_work_order"
  ON "Assignment" ("workOrderId")
  WHERE (
    "status" IN (
      'PENDING'::"AssignmentStatus",
      'ACCEPTED'::"AssignmentStatus"
    )
  );

-- Exclude overlaps only for active appointments. Half-open [start, end)
-- intervals allow one appointment to start exactly when another ends.
ALTER TABLE "Appointment"
  ADD CONSTRAINT "Appointment_no_overlapping_active_technician"
  EXCLUDE USING GIST (
    "technicianProfileId" WITH =,
    tstzrange("startsAt", "endsAt", '[)') WITH &&
  )
  WHERE (
    "status" IN (
      'SCHEDULED'::"AppointmentStatus",
      'CONFIRMED'::"AppointmentStatus",
      'IN_PROGRESS'::"AppointmentStatus"
    )
  );

ALTER TABLE "Appointment"
  ADD CONSTRAINT "Appointment_valid_start_end"
  CHECK ("endsAt" > "startsAt") NOT VALID;
ALTER TABLE "Appointment"
  VALIDATE CONSTRAINT "Appointment_valid_start_end";

-- Application convention: dayOfWeek is Sunday=0 through Saturday=6.
-- This range check cannot remap or establish the meaning of existing values.
-- Availability that crosses midnight must be represented as two day intervals.
ALTER TABLE "TechnicianAvailability"
  ADD CONSTRAINT "TechnicianAvailability_valid_day_minutes"
  CHECK (
    "dayOfWeek" BETWEEN 0 AND 6
    AND "startMinute" BETWEEN 0 AND 1439
    AND "endMinute" BETWEEN 1 AND 1440
    AND "endMinute" > "startMinute"
  ) NOT VALID;
ALTER TABLE "TechnicianAvailability"
  VALIDATE CONSTRAINT "TechnicianAvailability_valid_day_minutes";

ALTER TABLE "Review"
  ADD CONSTRAINT "Review_rating_between_1_and_5"
  CHECK ("rating" BETWEEN 1 AND 5) NOT VALID;
ALTER TABLE "Review"
  VALIDATE CONSTRAINT "Review_rating_between_1_and_5";

-- TechnicianProfile.hourlyRate is required with DEFAULT 0 in the Prisma
-- schema. This custom check rejects negative values; nullability/default are
-- managed by the schema migration, not duplicated here.
ALTER TABLE "TechnicianProfile"
  ADD CONSTRAINT "TechnicianProfile_hourlyRate_nonnegative"
  CHECK ("hourlyRate" >= 0) NOT VALID;
ALTER TABLE "TechnicianProfile"
  VALIDATE CONSTRAINT "TechnicianProfile_hourlyRate_nonnegative";

ALTER TABLE "Service"
  ADD CONSTRAINT "Service_basePrice_nonnegative"
  CHECK ("basePrice" >= 0) NOT VALID;
ALTER TABLE "Service"
  VALIDATE CONSTRAINT "Service_basePrice_nonnegative";

ALTER TABLE "ServiceRequest"
  ADD CONSTRAINT "ServiceRequest_prices_nonnegative"
  CHECK (
    "servicePriceSnapshot" >= 0
    AND ("estimatedPrice" IS NULL OR "estimatedPrice" >= 0)
  ) NOT VALID;
ALTER TABLE "ServiceRequest"
  VALIDATE CONSTRAINT "ServiceRequest_prices_nonnegative";

ALTER TABLE "WorkOrder"
  ADD CONSTRAINT "WorkOrder_agreedPrice_nonnegative"
  CHECK ("agreedPrice" >= 0) NOT VALID;
ALTER TABLE "WorkOrder"
  VALIDATE CONSTRAINT "WorkOrder_agreedPrice_nonnegative";

ALTER TABLE "Invoice"
  ADD CONSTRAINT "Invoice_amounts_nonnegative"
  CHECK (
    "subtotal" >= 0
    AND "tax" >= 0
    AND "discountAmount" >= 0
    AND "total" >= 0
    AND "paidAmount" >= 0
  ) NOT VALID;
ALTER TABLE "Invoice"
  VALIDATE CONSTRAINT "Invoice_amounts_nonnegative";

ALTER TABLE "InvoiceLine"
  ADD CONSTRAINT "InvoiceLine_quantity_amounts_total_valid"
  CHECK (
    "quantity" > 0
    AND "unitPrice" >= 0
    AND "lineTotal" >= 0
    -- PostgreSQL NUMERIC rounds exact decimal products to cents, with ties
    -- away from zero. The app must use the same policy and avoid float math.
    AND "lineTotal" = ROUND("quantity" * "unitPrice", 2)
  ) NOT VALID;
ALTER TABLE "InvoiceLine"
  VALIDATE CONSTRAINT "InvoiceLine_quantity_amounts_total_valid";

ALTER TABLE "Payment"
  ADD CONSTRAINT "Payment_amount_nonnegative"
  CHECK ("amount" >= 0) NOT VALID;
ALTER TABLE "Payment"
  VALIDATE CONSTRAINT "Payment_amount_nonnegative";

COMMIT;
