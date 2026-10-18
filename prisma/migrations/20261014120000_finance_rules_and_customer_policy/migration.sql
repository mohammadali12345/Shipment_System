-- CreateEnum
CREATE TYPE "PaymentRule" AS ENUM ('PAY_BEFORE_RELEASE', 'PAY_ON_DELIVERY', 'PAY_LATER', 'PARTIAL_ALLOWED');

-- CreateEnum
CREATE TYPE "GoodsResponsibility" AS ENUM ('CUSTOMER_DIRECT', 'COMPANY_ADVANCES');

-- CreateEnum
CREATE TYPE "LedgerAppliesTo" AS ENUM ('SHIPPING', 'GOODS');

-- CreateEnum
CREATE TYPE "AccountPurpose" AS ENUM ('MAIN', 'DRIVER_EARNINGS', 'DRIVER_ADVANCE', 'DRIVER_SHORTAGE');

-- CreateEnum
CREATE TYPE "CustomerExceptionKind" AS ENUM ('CREATE_SHIPMENT', 'CREDIT_LIMIT', 'RELEASE_DELIVERY');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "CustomerStatus" ADD VALUE 'ON_HOLD';
ALTER TYPE "CustomerStatus" ADD VALUE 'BLOCKED';

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "LedgerEntryType" ADD VALUE 'HANDOVER';
ALTER TYPE "LedgerEntryType" ADD VALUE 'DRIVER_EARNING';
ALTER TYPE "LedgerEntryType" ADD VALUE 'SHORTAGE';

-- AlterEnum
ALTER TYPE "LedgerReferenceType" ADD VALUE 'HANDOVER';

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "AuditAction" ADD VALUE 'HANDOVER';
ALTER TYPE "AuditAction" ADD VALUE 'EXCEPTION_GRANTED';

-- DropIndex
DROP INDEX "accounts_driver_id_key";

-- AlterTable
ALTER TABLE "customers" ADD COLUMN     "credit_limit" DECIMAL(18,2),
ADD COLUMN     "payment_due_days" INTEGER,
ADD COLUMN     "payment_rule" "PaymentRule" NOT NULL DEFAULT 'PAY_ON_DELIVERY',
ADD COLUMN     "status_reason" TEXT;

-- AlterTable
ALTER TABLE "receivings" ADD COLUMN     "goods_posted_at" TIMESTAMPTZ,
ADD COLUMN     "goods_responsibility" "GoodsResponsibility";

-- AlterTable
ALTER TABLE "accounts" ADD COLUMN     "purpose" "AccountPurpose" NOT NULL DEFAULT 'MAIN';

-- AlterTable
ALTER TABLE "ledger_entries" ADD COLUMN     "applies_to" "LedgerAppliesTo";

-- CreateTable
CREATE TABLE "handovers" (
    "id" UUID NOT NULL,
    "handover_number" TEXT NOT NULL,
    "driver_id" UUID NOT NULL,
    "cash_held_account_id" UUID NOT NULL,
    "cashbox_account_id" UUID NOT NULL,
    "currency_id" UUID NOT NULL,
    "held_before" DECIMAL(18,2) NOT NULL,
    "amount_received" DECIMAL(18,2) NOT NULL,
    "earnings_applied" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "advance_applied" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "shortage_recorded" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "still_holding" DECIMAL(18,2) NOT NULL,
    "deduction_reason" TEXT,
    "shortage_reason" TEXT,
    "notes" TEXT,
    "handed_over_at" TIMESTAMPTZ NOT NULL,
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "client_mutation_id" TEXT,

    CONSTRAINT "handovers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "customer_exceptions" (
    "id" UUID NOT NULL,
    "customer_id" UUID NOT NULL,
    "kind" "CustomerExceptionKind" NOT NULL,
    "reason" TEXT NOT NULL,
    "reference_id" UUID,
    "granted_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "customer_exceptions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "handovers_handover_number_key" ON "handovers"("handover_number");

-- CreateIndex
CREATE UNIQUE INDEX "handovers_client_mutation_id_key" ON "handovers"("client_mutation_id");

-- CreateIndex
CREATE INDEX "handovers_driver_id_handed_over_at_idx" ON "handovers"("driver_id", "handed_over_at");

-- CreateIndex
CREATE INDEX "customer_exceptions_customer_id_created_at_idx" ON "customer_exceptions"("customer_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "accounts_driver_id_purpose_key" ON "accounts"("driver_id", "purpose");

-- AddForeignKey
ALTER TABLE "handovers" ADD CONSTRAINT "handovers_driver_id_fkey" FOREIGN KEY ("driver_id") REFERENCES "drivers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "handovers" ADD CONSTRAINT "handovers_cash_held_account_id_fkey" FOREIGN KEY ("cash_held_account_id") REFERENCES "accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "handovers" ADD CONSTRAINT "handovers_currency_id_fkey" FOREIGN KEY ("currency_id") REFERENCES "currencies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "handovers" ADD CONSTRAINT "handovers_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_exceptions" ADD CONSTRAINT "customer_exceptions_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_exceptions" ADD CONSTRAINT "customer_exceptions_granted_by_id_fkey" FOREIGN KEY ("granted_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
