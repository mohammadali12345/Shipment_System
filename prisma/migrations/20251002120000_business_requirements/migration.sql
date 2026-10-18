-- Business requirements: goods payment arrangement, customer shipping rates, office expenses, cashbox labels, external docs

CREATE TYPE "GoodsPaymentArrangement" AS ENUM ('FULL_PAYMENT', 'DEPOSIT_PARTIAL', 'CREDIT_DEBT');
CREATE TYPE "ShippingRateSource" AS ENUM ('DEFAULT', 'CUSTOMER', 'MANUAL');
CREATE TYPE "ExpenseOffice" AS ENUM ('TURKEY', 'LEBANON', 'COMPANY');

ALTER TABLE "customers" ADD COLUMN "goods_payment_arrangement" "GoodsPaymentArrangement";
ALTER TABLE "customers" ADD COLUMN "air_shipping_rate_per_kg" DECIMAL(18,4);
ALTER TABLE "customers" ADD COLUMN "sea_shipping_rate_per_kg" DECIMAL(18,4);

ALTER TABLE "receivings" ADD COLUMN "goods_payment_arrangement" "GoodsPaymentArrangement";
ALTER TABLE "receivings" ADD COLUMN "goods_amount_paid" DECIMAL(18,2) NOT NULL DEFAULT 0;
ALTER TABLE "receivings" ADD COLUMN "external_document_number" TEXT;

ALTER TABLE "shipments" ADD COLUMN "shipping_rate_source" "ShippingRateSource" NOT NULL DEFAULT 'DEFAULT';
ALTER TABLE "shipments" ADD COLUMN "external_document_number" TEXT;

ALTER TABLE "accounts" ADD COLUMN "label" TEXT;

ALTER TABLE "expenses" ADD COLUMN "office" "ExpenseOffice" NOT NULL DEFAULT 'COMPANY';

CREATE INDEX "receivings_external_document_number_idx" ON "receivings"("external_document_number");
CREATE INDEX "shipments_external_document_number_idx" ON "shipments"("external_document_number");
