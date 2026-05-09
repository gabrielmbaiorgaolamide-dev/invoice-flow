-- CreateEnum
CREATE TYPE "AccountType" AS ENUM ('BUSINESS', 'SUSPENSE');

-- DropForeignKey
ALTER TABLE "Account" DROP CONSTRAINT "Account_businessId_fkey";

-- AlterTable: Account.businessId becomes nullable, add Account.type
ALTER TABLE "Account" ALTER COLUMN "businessId" DROP NOT NULL;
ALTER TABLE "Account" ADD COLUMN "type" "AccountType" NOT NULL DEFAULT 'BUSINESS';

-- AddForeignKey
ALTER TABLE "Account" ADD CONSTRAINT "Account_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Partial unique index: at most one suspense account per currency
CREATE UNIQUE INDEX "Account_suspense_currency_unique" ON "Account"("currency") WHERE "type" = 'SUSPENSE';

-- Rename WebhookLog.recievedAt -> receivedAt
ALTER TABLE "WebhookLog" RENAME COLUMN "recievedAt" TO "receivedAt";
