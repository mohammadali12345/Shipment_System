-- Financial completeness (owner decisions 27 Nov 2026), part 2. Additive only: new columns with defaults, two new
-- tables, one new enum, and three built-in expense categories. No existing row changes meaning.
ALTER TABLE "expenses" ADD COLUMN IF NOT EXISTS "non_cash" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "expenses" ADD COLUMN IF NOT EXISTS "source_type" TEXT;
ALTER TABLE "expenses" ADD COLUMN IF NOT EXISTS "source_id" UUID;
CREATE INDEX IF NOT EXISTS "expenses_source_type_source_id_idx" ON "expenses"("source_type", "source_id");

CREATE TABLE "cashbox_day_closes" (
    "id" UUID NOT NULL,
    "account_id" UUID NOT NULL,
    "business_date" DATE NOT NULL,
    "opening_balance" DECIMAL(18,2) NOT NULL,
    "money_in" DECIMAL(18,2) NOT NULL,
    "money_out" DECIMAL(18,2) NOT NULL,
    "closing_balance" DECIMAL(18,2) NOT NULL,
    "count_id" UUID NOT NULL,
    "closed_by_id" UUID NOT NULL,
    "closed_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reopened_at" TIMESTAMPTZ,
    "reopened_by_id" UUID,
    "reopen_reason" TEXT,
    CONSTRAINT "cashbox_day_closes_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "cashbox_day_closes_account_id_business_date_idx" ON "cashbox_day_closes"("account_id", "business_date");
-- At most one close in force per cashbox and day.
CREATE UNIQUE INDEX "cashbox_day_closes_in_force_key" ON "cashbox_day_closes"("account_id", "business_date") WHERE "reopened_at" IS NULL;

CREATE TYPE "DriverShortageActionKind" AS ENUM ('REPAYMENT', 'EARNINGS_DEDUCTION', 'WRITE_OFF');
CREATE TABLE "driver_shortage_actions" (
    "id" UUID NOT NULL,
    "action_number" TEXT NOT NULL,
    "driver_id" UUID NOT NULL,
    "kind" "DriverShortageActionKind" NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,
    "currency_id" UUID NOT NULL,
    "cashbox_account_id" UUID,
    "reason" TEXT NOT NULL,
    "driver_acknowledged" BOOLEAN NOT NULL DEFAULT false,
    "acknowledged_name" TEXT,
    "occurred_at" TIMESTAMPTZ NOT NULL,
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "client_mutation_id" TEXT,
    "reversed_at" TIMESTAMPTZ,
    CONSTRAINT "driver_shortage_actions_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "driver_shortage_actions_action_number_key" ON "driver_shortage_actions"("action_number");
CREATE UNIQUE INDEX "driver_shortage_actions_client_mutation_id_key" ON "driver_shortage_actions"("client_mutation_id");
CREATE INDEX "driver_shortage_actions_driver_id_idx" ON "driver_shortage_actions"("driver_id");

INSERT INTO "expense_categories" ("id", "name", "key", "active", "sort_order")
SELECT gen_random_uuid(), v.name, v.key::"ExpenseCategory", true, v.ord
FROM (VALUES ('Cash difference (count)', 'CASH_DIFFERENCE', 90), ('Driver shortage written off', 'DRIVER_SHORTAGE_WRITE_OFF', 91), ('Goods refund written off', 'GOODS_REFUND_WRITE_OFF', 92)) AS v(name, key, ord)
WHERE NOT EXISTS (SELECT 1 FROM "expense_categories" c WHERE c."key" = v.key::"ExpenseCategory");
