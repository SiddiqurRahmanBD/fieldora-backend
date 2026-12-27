-- Fieldora active payment per invoice partial unique index (0003_payment_active_per_invoice)
-- Applied via Prisma migrate deploy after 0001_init and 0002_custom_constraints.

CREATE UNIQUE INDEX "Payment_one_active_per_invoice"
  ON "Payment" ("invoiceId")
  WHERE "status" IN ('PENDING'::"PaymentStatus", 'PROCESSING'::"PaymentStatus");
