-- Draft only. Do not run before reviewing the preflight output and resolving duplicates.
-- Prisma model/table: Payment. Enum: PaymentStatus. Columns: invoiceId, status.

-- Preflight: return every invoice with more than one active payment.
SELECT
  "invoiceId",
  COUNT(*) AS "activePaymentCount",
  ARRAY_AGG("id" ORDER BY "createdAt", "id") AS "paymentIds"
FROM "Payment"
WHERE "status" IN ('PENDING'::"PaymentStatus", 'PROCESSING'::"PaymentStatus")
GROUP BY "invoiceId"
HAVING COUNT(*) > 1
ORDER BY "invoiceId";

-- Stop and reconcile every row returned by the preflight before creating this index.
CREATE UNIQUE INDEX "Payment_one_active_per_invoice"
  ON "Payment" ("invoiceId")
  WHERE "status" IN ('PENDING'::"PaymentStatus", 'PROCESSING'::"PaymentStatus");

-- Rollback draft:
-- DROP INDEX IF EXISTS "Payment_one_active_per_invoice";
