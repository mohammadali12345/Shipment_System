-- Customer page (14 Dec 2026). Additive only: a new role value, a nullable link from a login to its customer,
-- and the payment notices customers send. No existing row changes.

ALTER TYPE "UserRole" ADD VALUE IF NOT EXISTS 'CUSTOMER';

ALTER TABLE "users" ADD COLUMN "customer_id" UUID;
CREATE UNIQUE INDEX "users_customer_id_key" ON "users"("customer_id");
ALTER TABLE "users" ADD CONSTRAINT "users_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TYPE "PaymentNoticeStatus" AS ENUM ('PENDING', 'CONFIRMED', 'REJECTED');

CREATE TABLE "payment_notices" (
    "id" UUID NOT NULL,
    "customer_id" UUID NOT NULL,
    "currency_id" UUID NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,
    "method" TEXT NOT NULL,
    "reference" TEXT,
    "note" TEXT,
    "paid_on" DATE NOT NULL,
    "status" "PaymentNoticeStatus" NOT NULL DEFAULT 'PENDING',
    "ledger_entry_id" UUID,
    "review_note" TEXT,
    "reviewed_by_id" UUID,
    "reviewed_at" TIMESTAMPTZ,
    "sent_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "payment_notices_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "payment_notices_amount_positive" CHECK ("amount" > 0)
);
CREATE UNIQUE INDEX "payment_notices_ledger_entry_id_key" ON "payment_notices"("ledger_entry_id");
CREATE INDEX "payment_notices_status_created_at_idx" ON "payment_notices"("status", "created_at");
CREATE INDEX "payment_notices_customer_id_created_at_idx" ON "payment_notices"("customer_id", "created_at");
ALTER TABLE "payment_notices" ADD CONSTRAINT "payment_notices_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "payment_notices" ADD CONSTRAINT "payment_notices_currency_id_fkey" FOREIGN KEY ("currency_id") REFERENCES "currencies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "payment_notices" ADD CONSTRAINT "payment_notices_reviewed_by_id_fkey" FOREIGN KEY ("reviewed_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "payment_notices" ADD CONSTRAINT "payment_notices_sent_by_id_fkey" FOREIGN KEY ("sent_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
