-- Merchant goods returns and refunds (owner decisions 26 Nov 2026). Additive only: two new tables, three enums and one
-- new ledger reference type. No existing row changes.
ALTER TYPE "LedgerReferenceType" ADD VALUE IF NOT EXISTS 'GOODS_RETURN';

CREATE TYPE "GoodsReturnStatus" AS ENUM ('REQUESTED', 'SENT_BACK', 'RECEIVED_BY_MERCHANT', 'REJECTED_BY_MERCHANT', 'CANCELLED');
CREATE TYPE "GoodsRefundStatus" AS ENUM ('NOT_APPLICABLE', 'PENDING_APPROVAL', 'REJECTED', 'APPROVED', 'PARTLY_SETTLED', 'SETTLED', 'CLOSED_COMPANY_ABSORBED', 'CLOSED_CUSTOMER_BEARS');
CREATE TYPE "GoodsRefundMethod" AS ENUM ('MERCHANT_DEDUCTION', 'MERCHANT_CASH', 'COMPANY_WRITE_OFF');

CREATE TABLE "goods_returns" (
    "id" UUID NOT NULL,
    "return_number" TEXT NOT NULL,
    "receiving_id" UUID NOT NULL,
    "receiving_line_id" UUID,
    "customer_id" UUID NOT NULL,
    "merchant_id" UUID NOT NULL,
    "currency_id" UUID NOT NULL,
    "basis_value" DECIMAL(18,2) NOT NULL,
    "basis_funded" DECIMAL(18,2) NOT NULL,
    "basis_commission" DECIMAL(18,2) NOT NULL,
    "returned_value" DECIMAL(18,2) NOT NULL,
    "pieces" INTEGER,
    "reason" TEXT NOT NULL,
    "physical_status" "GoodsReturnStatus" NOT NULL DEFAULT 'REQUESTED',
    "refund_status" "GoodsRefundStatus" NOT NULL,
    "approved_value" DECIMAL(18,2),
    "refund_goods" DECIMAL(18,2),
    "refund_commission" DECIMAL(18,2),
    "decided_by_id" UUID,
    "decided_at" TIMESTAMPTZ,
    "decision_note" TEXT,
    "closed_by_id" UUID,
    "closed_at" TIMESTAMPTZ,
    "close_reason" TEXT,
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,
    "client_mutation_id" TEXT,
    CONSTRAINT "goods_returns_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "goods_returns_return_number_key" ON "goods_returns"("return_number");
CREATE UNIQUE INDEX "goods_returns_client_mutation_id_key" ON "goods_returns"("client_mutation_id");
CREATE INDEX "goods_returns_receiving_id_idx" ON "goods_returns"("receiving_id");
CREATE INDEX "goods_returns_customer_id_idx" ON "goods_returns"("customer_id");
CREATE INDEX "goods_returns_merchant_id_idx" ON "goods_returns"("merchant_id");
ALTER TABLE "goods_returns" ADD CONSTRAINT "goods_returns_receiving_id_fkey" FOREIGN KEY ("receiving_id") REFERENCES "receivings"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "goods_returns" ADD CONSTRAINT "goods_returns_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "goods_returns" ADD CONSTRAINT "goods_returns_merchant_id_fkey" FOREIGN KEY ("merchant_id") REFERENCES "merchants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "goods_return_settlements" (
    "id" UUID NOT NULL,
    "settlement_number" TEXT NOT NULL,
    "goods_return_id" UUID NOT NULL,
    "method" "GoodsRefundMethod" NOT NULL,
    "goods_amount" DECIMAL(18,2) NOT NULL,
    "commission_amount" DECIMAL(18,2) NOT NULL,
    "cashbox_account_id" UUID,
    "note" TEXT,
    "occurred_at" TIMESTAMPTZ NOT NULL,
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "client_mutation_id" TEXT,
    "reversed_at" TIMESTAMPTZ,
    CONSTRAINT "goods_return_settlements_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "goods_return_settlements_settlement_number_key" ON "goods_return_settlements"("settlement_number");
CREATE UNIQUE INDEX "goods_return_settlements_client_mutation_id_key" ON "goods_return_settlements"("client_mutation_id");
CREATE INDEX "goods_return_settlements_goods_return_id_idx" ON "goods_return_settlements"("goods_return_id");
ALTER TABLE "goods_return_settlements" ADD CONSTRAINT "goods_return_settlements_goods_return_id_fkey" FOREIGN KEY ("goods_return_id") REFERENCES "goods_returns"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
