-- SKY CARGO SERVICES enhancements
-- Adds: merchant per receiving line, transfer fees, expense type/recurrence

-- 1. ExpenseType enum
CREATE TYPE "ExpenseType" AS ENUM ('FIXED', 'VARIABLE');

-- 2. Merchant on receiving lines (nullable — inherits parent receiving's merchant when null)
ALTER TABLE "receiving_lines"
  ADD COLUMN "merchant_id" UUID REFERENCES "merchants"("id");

CREATE INDEX "receiving_lines_merchant_id_idx" ON "receiving_lines"("merchant_id");

-- 3. Transfer fee fields
ALTER TABLE "transfers"
  ADD COLUMN "received_amount" DECIMAL(18,2),
  ADD COLUMN "fee_amount"      DECIMAL(18,2) NOT NULL DEFAULT 0,
  ADD COLUMN "fee_description" TEXT;

-- Backfill: for existing rows received_amount = amount (no fee was charged)
UPDATE "transfers" SET "received_amount" = "amount" WHERE "received_amount" IS NULL;

-- Make received_amount NOT NULL now that it's backfilled
ALTER TABLE "transfers" ALTER COLUMN "received_amount" SET NOT NULL;

-- 4. Expense type and recurrence
ALTER TABLE "expenses"
  ADD COLUMN "expense_type"    "ExpenseType" NOT NULL DEFAULT 'VARIABLE',
  ADD COLUMN "is_recurring"    BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN "recurrence_day"  INTEGER;
