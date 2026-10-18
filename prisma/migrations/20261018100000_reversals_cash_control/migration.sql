-- Phase 3: audited reversals, cash movements and cash counts. Additive only: no existing row is changed or removed.
-- New tables, new columns (all empty/NULL for existing rows) and new enum values. Nothing is posted by this migration.

-- CreateEnum
CREATE TYPE "CashMovementKind" AS ENUM ('OPENING_BALANCE', 'OWNER_INJECTION', 'COMPANY_INJECTION', 'OWNER_WITHDRAWAL');

-- CreateEnum
CREATE TYPE "CashCountStatus" AS ENUM ('MATCHED', 'PENDING_APPROVAL', 'APPROVED', 'REJECTED');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "AuditAction" ADD VALUE 'REVERSAL';
ALTER TYPE "AuditAction" ADD VALUE 'APPROVAL';
ALTER TYPE "AuditAction" ADD VALUE 'CASH_MOVEMENT';
ALTER TYPE "AuditAction" ADD VALUE 'CASH_COUNT';
ALTER TYPE "AuditAction" ADD VALUE 'SETTING_CHANGE';

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "LedgerEntryType" ADD VALUE 'OPENING_BALANCE';
ALTER TYPE "LedgerEntryType" ADD VALUE 'CAPITAL_IN';
ALTER TYPE "LedgerEntryType" ADD VALUE 'CAPITAL_OUT';

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "LedgerReferenceType" ADD VALUE 'REVERSAL';
ALTER TYPE "LedgerReferenceType" ADD VALUE 'CASH_MOVEMENT';
ALTER TYPE "LedgerReferenceType" ADD VALUE 'CASH_COUNT';

-- AlterTable
ALTER TABLE "collections" ADD COLUMN     "reversed_at" TIMESTAMPTZ;

-- AlterTable
ALTER TABLE "expenses" ADD COLUMN     "reversed_at" TIMESTAMPTZ;

-- AlterTable
ALTER TABLE "ledger_entries" ADD COLUMN     "reversal_id" UUID,
ADD COLUMN     "reverses_entry_id" UUID;

-- CreateTable
CREATE TABLE "financial_reversals" (
    "id" UUID NOT NULL,
    "reversal_number" TEXT NOT NULL,
    "original_type" TEXT NOT NULL,
    "original_id" UUID NOT NULL,
    "reason" TEXT NOT NULL,
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "financial_reversals_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "cash_movements" (
    "id" UUID NOT NULL,
    "movement_number" TEXT NOT NULL,
    "kind" "CashMovementKind" NOT NULL,
    "account_id" UUID NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,
    "currency_id" UUID NOT NULL,
    "occurred_at" TIMESTAMPTZ NOT NULL,
    "person" TEXT,
    "reason" TEXT NOT NULL,
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "client_mutation_id" TEXT,
    "reversed_at" TIMESTAMPTZ,

    CONSTRAINT "cash_movements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "cash_counts" (
    "id" UUID NOT NULL,
    "count_number" TEXT NOT NULL,
    "account_id" UUID NOT NULL,
    "currency_id" UUID NOT NULL,
    "counted_amount" DECIMAL(18,2) NOT NULL,
    "system_balance" DECIMAL(18,2) NOT NULL,
    "difference" DECIMAL(18,2) NOT NULL,
    "status" "CashCountStatus" NOT NULL,
    "explanation" TEXT,
    "counted_at" TIMESTAMPTZ NOT NULL,
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decided_by_id" UUID,
    "decided_at" TIMESTAMPTZ,
    "decision_note" TEXT,
    "adjustment_entry_id" UUID,
    "client_mutation_id" TEXT,

    CONSTRAINT "cash_counts_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "financial_reversals_reversal_number_key" ON "financial_reversals"("reversal_number");

-- CreateIndex
CREATE UNIQUE INDEX "financial_reversals_original_type_original_id_key" ON "financial_reversals"("original_type", "original_id");

-- CreateIndex
CREATE UNIQUE INDEX "cash_movements_movement_number_key" ON "cash_movements"("movement_number");

-- CreateIndex
CREATE UNIQUE INDEX "cash_movements_client_mutation_id_key" ON "cash_movements"("client_mutation_id");

-- CreateIndex
CREATE INDEX "cash_movements_account_id_occurred_at_idx" ON "cash_movements"("account_id", "occurred_at");

-- CreateIndex
CREATE UNIQUE INDEX "cash_counts_count_number_key" ON "cash_counts"("count_number");

-- CreateIndex
CREATE UNIQUE INDEX "cash_counts_client_mutation_id_key" ON "cash_counts"("client_mutation_id");

-- CreateIndex
CREATE INDEX "cash_counts_account_id_counted_at_idx" ON "cash_counts"("account_id", "counted_at");

-- CreateIndex
CREATE UNIQUE INDEX "ledger_entries_reverses_entry_id_key" ON "ledger_entries"("reverses_entry_id");

-- CreateIndex
CREATE INDEX "ledger_entries_reversal_id_idx" ON "ledger_entries"("reversal_id");

-- AddForeignKey
ALTER TABLE "ledger_entries" ADD CONSTRAINT "ledger_entries_reversal_id_fkey" FOREIGN KEY ("reversal_id") REFERENCES "financial_reversals"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "financial_reversals" ADD CONSTRAINT "financial_reversals_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cash_movements" ADD CONSTRAINT "cash_movements_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cash_movements" ADD CONSTRAINT "cash_movements_currency_id_fkey" FOREIGN KEY ("currency_id") REFERENCES "currencies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cash_movements" ADD CONSTRAINT "cash_movements_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cash_counts" ADD CONSTRAINT "cash_counts_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cash_counts" ADD CONSTRAINT "cash_counts_currency_id_fkey" FOREIGN KEY ("currency_id") REFERENCES "currencies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cash_counts" ADD CONSTRAINT "cash_counts_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cash_counts" ADD CONSTRAINT "cash_counts_decided_by_id_fkey" FOREIGN KEY ("decided_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- A reversal entry points at the entry it cancels. One reversal per entry (unique index above).
ALTER TABLE "ledger_entries" ADD CONSTRAINT "ledger_entries_reverses_entry_fkey"
  FOREIGN KEY ("reverses_entry_id") REFERENCES "ledger_entries"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ledger_entries" ADD CONSTRAINT "ledger_reversal_link_valid"
  CHECK ("reverses_entry_id" IS NULL OR "reversal_id" IS NOT NULL) NOT VALID;
ALTER TABLE "ledger_entries" VALIDATE CONSTRAINT "ledger_reversal_link_valid";

-- Goods funding can be posted again after it was reversed: the "one posting per receiving" rule now ignores
-- entries that belong to a completed reversal (the originals and their cancelling entries).
DROP INDEX "ux_ledger_goods_and_commission";
CREATE UNIQUE INDEX "ux_ledger_goods_and_commission" ON "ledger_entries" ("account_id", "reference_id", "type")
  WHERE "reference_type" = 'RECEIVING' AND "type" IN ('GOODS_CHARGE', 'COMMISSION') AND "reference_id" IS NOT NULL AND "reversal_id" IS NULL;

ALTER TABLE "financial_reversals" ADD CONSTRAINT "financial_reversals_reason_present" CHECK (length(btrim("reason")) >= 3);
ALTER TABLE "cash_movements" ADD CONSTRAINT "cash_movements_amount_positive" CHECK ("amount" > 0);
ALTER TABLE "cash_movements" ADD CONSTRAINT "cash_movements_reason_present" CHECK (length(btrim("reason")) >= 3);
ALTER TABLE "cash_counts" ADD CONSTRAINT "cash_counts_amounts_valid" CHECK ("counted_amount" >= 0);
-- A cashbox has at most one opening balance (a reversed one can be entered again).
CREATE UNIQUE INDEX "ux_cash_opening_balance" ON "cash_movements" ("account_id") WHERE "kind" = 'OPENING_BALANCE' AND "reversed_at" IS NULL;
