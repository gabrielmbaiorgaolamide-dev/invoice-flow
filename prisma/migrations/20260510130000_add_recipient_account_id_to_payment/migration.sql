-- Add recipientAccountId FK to Payment.
-- Backfill from Invoice.businessId + Invoice.currency, then set NOT NULL.
-- The implicit lookup via (businessId, currency) is fragile long-term;
-- storing the FK explicitly makes the recipient leg auditable from the
-- Payment row alone and survives any future relaxation of the
-- "one account per (business, currency)" constraint.

ALTER TABLE "Payment" ADD COLUMN "recipientAccountId" TEXT;

UPDATE "Payment" p
SET "recipientAccountId" = a.id
FROM "Invoice" i, "Account" a
WHERE p."invoiceId" = i.id
  AND a."businessId" = i."businessId"
  AND a."currency" = i."currency"
  AND a."type" = 'BUSINESS';

ALTER TABLE "Payment" ALTER COLUMN "recipientAccountId" SET NOT NULL;

ALTER TABLE "Payment"
  ADD CONSTRAINT "Payment_recipientAccountId_fkey"
  FOREIGN KEY ("recipientAccountId") REFERENCES "Account"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE INDEX "Payment_recipientAccountId_idx" ON "Payment"("recipientAccountId");
