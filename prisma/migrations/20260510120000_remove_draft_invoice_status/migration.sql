-- Remove DRAFT from InvoiceStatus enum.
-- Postgres has no ALTER TYPE ... DROP VALUE, so we rebuild the type and
-- migrate every column that references it.

ALTER TYPE "InvoiceStatus" RENAME TO "InvoiceStatus_old";

CREATE TYPE "InvoiceStatus" AS ENUM (
  'PENDING_NRS_VERIFICATION',
  'ISSUED',
  'PARTIALLY_PAID',
  'PAID',
  'CANCELLED'
);

ALTER TABLE "Invoice"
  ALTER COLUMN "status" TYPE "InvoiceStatus"
  USING ("status"::text::"InvoiceStatus");

ALTER TABLE "InvoiceStatusHistory"
  ALTER COLUMN "fromStatus" TYPE "InvoiceStatus"
  USING ("fromStatus"::text::"InvoiceStatus");

ALTER TABLE "InvoiceStatusHistory"
  ALTER COLUMN "toStatus" TYPE "InvoiceStatus"
  USING ("toStatus"::text::"InvoiceStatus");

DROP TYPE "InvoiceStatus_old";
