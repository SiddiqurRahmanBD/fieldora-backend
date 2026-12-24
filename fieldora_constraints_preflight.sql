-- Fieldora custom-constraint preflight (read-only; manual review draft)
-- Run against the intended database before applying
-- fieldora_custom_constraints.sql. These statements only SELECT data/catalogs.
--
-- No schema name is hardcoded. Data queries use unqualified Prisma table names,
-- resolved by the connection's search_path. The relation-resolution query
-- below reports where each name resolves; inventory queries use those same
-- relation OIDs. Before relying on results, confirm every table resolves in
-- the intended schema (and that all 12 resolve consistently). Run the file on
-- one connection so the search_path stays the same for inventory and data
-- queries.
-- The application source is not present in this workspace; weekday numbering
-- cannot be verified here. Query 7 retains the migration's Sunday=0..Saturday=6
-- assumption for comparison only.

-- 0) Report schema/search_path and the actual relation selected for each
-- unqualified name. A NULL resolved_relation means the table was not found.
WITH target_table_names(table_name) AS (
  VALUES
    ('Address'), ('Assignment'), ('Appointment'),
    ('TechnicianAvailability'), ('Review'), ('TechnicianProfile'),
    ('Service'), ('ServiceRequest'), ('WorkOrder'), ('Invoice'),
    ('InvoiceLine'), ('Payment')
), resolved_tables AS (
  SELECT
    table_name,
    to_regclass(format('%I', table_name)) AS relation_oid
  FROM target_table_names
)
SELECT
  current_schema() AS current_schema,
  current_setting('search_path') AS search_path,
  r.table_name,
  n.nspname AS resolved_schema,
  r.relation_oid::text AS resolved_relation
FROM resolved_tables AS r
LEFT JOIN pg_class AS tbl ON tbl.oid = r.relation_oid
LEFT JOIN pg_namespace AS n ON n.oid = tbl.relnamespace
ORDER BY r.table_name;

-- 1) Inventory existing constraints on the exact relations selected by
-- search_path. Review equivalent CHECK/EXCLUDE definitions before adding them.
WITH target_table_names(table_name) AS (
  VALUES
    ('Address'), ('Assignment'), ('Appointment'),
    ('TechnicianAvailability'), ('Review'), ('TechnicianProfile'),
    ('Service'), ('ServiceRequest'), ('WorkOrder'), ('Invoice'),
    ('InvoiceLine'), ('Payment')
), resolved_tables AS (
  SELECT
    table_name,
    to_regclass(format('%I', table_name)) AS relation_oid
  FROM target_table_names
)
SELECT
  n.nspname AS schema_name,
  tbl.relname AS table_name,
  con.conname AS constraint_name,
  con.contype AS constraint_type,
  pg_get_constraintdef(con.oid) AS definition
FROM pg_constraint AS con
JOIN pg_class AS tbl ON tbl.oid = con.conrelid
JOIN pg_namespace AS n ON n.oid = tbl.relnamespace
JOIN resolved_tables AS r ON r.relation_oid = tbl.oid
ORDER BY r.table_name, con.conname;

-- 2) Inventory indexes on those same resolved relations. Prisma's ordinary
-- indexes are not substitutes for partial unique indexes/exclusion indexes.
WITH target_table_names(table_name) AS (
  VALUES
    ('Address'), ('Assignment'), ('Appointment'),
    ('TechnicianAvailability'), ('Review'), ('TechnicianProfile'),
    ('Service'), ('ServiceRequest'), ('WorkOrder'), ('Invoice'),
    ('InvoiceLine'), ('Payment')
), resolved_tables AS (
  SELECT
    table_name,
    to_regclass(format('%I', table_name)) AS relation_oid
  FROM target_table_names
)
SELECT
  n.nspname AS schema_name,
  tbl.relname AS table_name,
  index_class.relname AS index_name,
  i.indisunique AS is_unique,
  i.indisvalid AS is_valid,
  pg_get_indexdef(i.indexrelid) AS index_definition
FROM resolved_tables AS r
JOIN pg_class AS tbl ON tbl.oid = r.relation_oid
JOIN pg_namespace AS n ON n.oid = tbl.relnamespace
JOIN pg_index AS i ON i.indrelid = tbl.oid
JOIN pg_class AS index_class ON index_class.oid = i.indexrelid
ORDER BY r.table_name, index_class.relname;

-- 2a) btree_gist installed in this database (no row means not installed).
SELECT
  e.extname,
  e.extversion,
  n.nspname AS extension_schema
FROM pg_extension AS e
JOIN pg_namespace AS n ON n.oid = e.extnamespace
WHERE e.extname = 'btree_gist';

-- 2b) btree_gist available from the server installation (no row means the
-- matching extension package/control file is unavailable to this server).
SELECT name, default_version, installed_version
FROM pg_available_extensions
WHERE name = 'btree_gist';

-- 2c) CREATE EXTENSION privilege check for the current role/database only.
-- This does not check table ownership or every required DDL privilege.
SELECT
  current_user AS current_role,
  current_database() AS database_name,
  has_database_privilege(
    current_user,
    current_database(),
    'CREATE'
  ) AS has_database_create_privilege;

-- 3) Address: duplicate active default addresses.
SELECT "customerId", count(*) AS active_default_count
FROM "Address"
WHERE "isDefault" = TRUE
  AND "deletedAt" IS NULL
GROUP BY "customerId"
HAVING count(*) > 1;

-- 4) Assignment: multiple active assignments for one work order.
SELECT "workOrderId", count(*) AS active_assignment_count
FROM "Assignment"
WHERE "status" IN (
  'PENDING'::"AssignmentStatus",
  'ACCEPTED'::"AssignmentStatus"
)
GROUP BY "workOrderId"
HAVING count(*) > 1;

-- 5) Appointment: invalid intervals.
SELECT "id", "startsAt", "endsAt"
FROM "Appointment"
WHERE "startsAt" IS NULL
   OR "endsAt" IS NULL
   OR "endsAt" <= "startsAt";

-- 6) Appointment: overlapping active appointments per technician.
SELECT
  a1."id" AS appointment_id_1,
  a2."id" AS appointment_id_2,
  a1."technicianProfileId",
  a1."startsAt" AS starts_at_1,
  a1."endsAt" AS ends_at_1,
  a2."startsAt" AS starts_at_2,
  a2."endsAt" AS ends_at_2
FROM "Appointment" AS a1
JOIN "Appointment" AS a2
  ON a1."technicianProfileId" = a2."technicianProfileId"
 AND a1."id" < a2."id"
 AND tstzrange(a1."startsAt", a1."endsAt", '[)')
     && tstzrange(a2."startsAt", a2."endsAt", '[)')
WHERE a1."status" IN (
    'SCHEDULED'::"AppointmentStatus",
    'CONFIRMED'::"AppointmentStatus",
    'IN_PROGRESS'::"AppointmentStatus"
  )
  AND a2."status" IN (
    'SCHEDULED'::"AppointmentStatus",
    'CONFIRMED'::"AppointmentStatus",
    'IN_PROGRESS'::"AppointmentStatus"
  )
  AND a1."endsAt" > a1."startsAt"
  AND a2."endsAt" > a2."startsAt";

-- 7) TechnicianAvailability: numeric convention is not established by the
-- schema or available application source. This checks the migration's current
-- Sunday=0 through Saturday=6 assumption and flags NULLs as well.
SELECT "id", "dayOfWeek", "startMinute", "endMinute"
FROM "TechnicianAvailability"
WHERE "dayOfWeek" IS NULL
   OR "dayOfWeek" NOT BETWEEN 0 AND 6
   OR "startMinute" IS NULL
   OR "startMinute" NOT BETWEEN 0 AND 1439
   OR "endMinute" IS NULL
   OR "endMinute" NOT BETWEEN 1 AND 1440
   OR "endMinute" <= "startMinute";

-- 8) Review rating.
SELECT "id", "rating"
FROM "Review"
WHERE "rating" IS NULL
   OR "rating" NOT BETWEEN 1 AND 5;

-- 9) TechnicianProfile hourlyRate. NULL is reported because the Prisma field
-- is required; its default applies to future inserts, not existing rows.
SELECT "id", "hourlyRate"
FROM "TechnicianProfile"
WHERE "hourlyRate" IS NULL OR "hourlyRate" < 0;

-- 10) Service prices.
SELECT "id", "basePrice"
FROM "Service"
WHERE "basePrice" IS NULL
   OR "basePrice" < 0;

-- 11) ServiceRequest prices (estimatedPrice is optional).
SELECT "id", "servicePriceSnapshot", "estimatedPrice"
FROM "ServiceRequest"
WHERE "servicePriceSnapshot" IS NULL
   OR "servicePriceSnapshot" < 0
   OR "estimatedPrice" < 0;

-- 12) WorkOrder agreed price.
SELECT "id", "agreedPrice"
FROM "WorkOrder"
WHERE "agreedPrice" IS NULL
   OR "agreedPrice" < 0;

-- 13) Invoice monetary columns.
SELECT
  "id", "subtotal", "tax", "discountAmount", "total", "paidAmount"
FROM "Invoice"
WHERE "subtotal" IS NULL OR "subtotal" < 0
   OR "tax" IS NULL OR "tax" < 0
   OR "discountAmount" IS NULL OR "discountAmount" < 0
   OR "total" IS NULL OR "total" < 0
   OR "paidAmount" IS NULL OR "paidAmount" < 0;

-- 14) InvoiceLine quantity, amounts, and rounded product.
SELECT
  "id", "quantity", "unitPrice", "lineTotal",
  round("quantity" * "unitPrice", 2) AS expected_line_total
FROM "InvoiceLine"
WHERE "quantity" IS NULL OR "quantity" <= 0
   OR "unitPrice" IS NULL OR "unitPrice" < 0
   OR "lineTotal" IS NULL OR "lineTotal" < 0
   OR "lineTotal" <> round("quantity" * "unitPrice", 2);

-- 15) Payment amount.
SELECT "id", "amount"
FROM "Payment"
WHERE "amount" IS NULL
   OR "amount" < 0;
