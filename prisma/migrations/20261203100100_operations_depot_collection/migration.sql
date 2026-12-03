-- Operations (3 Dec 2026), part 2. Additive only: nullable columns, new enums and new tables. No existing row changes.
ALTER TABLE "customers" ADD COLUMN IF NOT EXISTS "land_shipping_rate_per_kg" DECIMAL(18,4);
ALTER TABLE "shipments" ADD COLUMN IF NOT EXISTS "planned_delivery_date" DATE;
ALTER TABLE "loads" ADD COLUMN IF NOT EXISTS "carrier_name" TEXT;
ALTER TABLE "loads" ADD COLUMN IF NOT EXISTS "transport_reference" TEXT;
ALTER TABLE "loads" ADD COLUMN IF NOT EXISTS "arrival_location" TEXT;
ALTER TABLE "loads" ADD COLUMN IF NOT EXISTS "verified_at" TIMESTAMPTZ;
ALTER TABLE "loads" ADD COLUMN IF NOT EXISTS "verified_by_id" UUID;
CREATE INDEX IF NOT EXISTS "loads_transport_reference_idx" ON "loads"("transport_reference");

CREATE TYPE "CollectionInstruction" AS ENUM ('FULL', 'PARTIAL_ALLOWED', 'NONE_ON_ACCOUNT', 'SPECIAL_AMOUNT');
ALTER TABLE "deliveries" ADD COLUMN IF NOT EXISTS "planned_delivery_date" DATE;
ALTER TABLE "deliveries" ADD COLUMN IF NOT EXISTS "goods_handed_over_at" TIMESTAMPTZ;
ALTER TABLE "deliveries" ADD COLUMN IF NOT EXISTS "goods_handed_over_by_id" UUID;
ALTER TABLE "deliveries" ADD COLUMN IF NOT EXISTS "goods_handed_over_driver_id" UUID;
ALTER TABLE "deliveries" ADD COLUMN IF NOT EXISTS "collection_instruction" "CollectionInstruction";
ALTER TABLE "deliveries" ADD COLUMN IF NOT EXISTS "collection_amount" DECIMAL(18,2);
ALTER TABLE "deliveries" ADD COLUMN IF NOT EXISTS "collection_reason" TEXT;
ALTER TABLE "deliveries" ADD COLUMN IF NOT EXISTS "collection_set_by_id" UUID;
ALTER TABLE "deliveries" ADD COLUMN IF NOT EXISTS "collection_set_at" TIMESTAMPTZ;

CREATE TYPE "DepotCheckStatus" AS ENUM ('RECEIVED', 'PARTIAL', 'MISSING', 'DAMAGED');
CREATE TABLE "depot_checks" (
    "id" UUID NOT NULL,
    "shipment_id" UUID NOT NULL,
    "load_id" UUID NOT NULL,
    "expected_parcels" INTEGER NOT NULL,
    "received_parcels" INTEGER NOT NULL,
    "damaged_parcels" INTEGER NOT NULL DEFAULT 0,
    "status" "DepotCheckStatus" NOT NULL,
    "note" TEXT,
    "checked_by_id" UUID NOT NULL,
    "checked_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "depot_checks_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "depot_checks_shipment_id_key" ON "depot_checks"("shipment_id");
CREATE INDEX "depot_checks_load_id_idx" ON "depot_checks"("load_id");
ALTER TABLE "depot_checks" ADD CONSTRAINT "depot_checks_shipment_id_fkey" FOREIGN KEY ("shipment_id") REFERENCES "shipments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "depot_checks" ADD CONSTRAINT "depot_checks_load_id_fkey" FOREIGN KEY ("load_id") REFERENCES "loads"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TYPE "DepotIssueKind" AS ENUM ('MISSING', 'DAMAGED', 'UNEXPECTED', 'MISMATCH');
CREATE TYPE "DepotIssueStatus" AS ENUM ('OPEN', 'ESCALATED', 'RESOLVED');
CREATE TABLE "depot_issues" (
    "id" UUID NOT NULL,
    "issue_number" TEXT NOT NULL,
    "load_id" UUID NOT NULL,
    "shipment_id" UUID,
    "kind" "DepotIssueKind" NOT NULL,
    "status" "DepotIssueStatus" NOT NULL DEFAULT 'OPEN',
    "parcels" INTEGER NOT NULL DEFAULT 0,
    "reference" TEXT,
    "description" TEXT NOT NULL,
    "reported_by_id" UUID NOT NULL,
    "reported_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolved_by_id" UUID,
    "resolved_at" TIMESTAMPTZ,
    "resolution" TEXT,
    CONSTRAINT "depot_issues_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "depot_issues_issue_number_key" ON "depot_issues"("issue_number");
CREATE INDEX "depot_issues_load_id_idx" ON "depot_issues"("load_id");
ALTER TABLE "depot_issues" ADD CONSTRAINT "depot_issues_load_id_fkey" FOREIGN KEY ("load_id") REFERENCES "loads"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "goods_cost_adjustments" (
    "id" UUID NOT NULL,
    "adjustment_number" TEXT NOT NULL,
    "receiving_id" UUID NOT NULL,
    "receiving_line_id" UUID,
    "customer_id" UUID NOT NULL,
    "merchant_id" UUID NOT NULL,
    "currency_id" UUID NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,
    "reason" TEXT NOT NULL,
    "reference" TEXT,
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "client_mutation_id" TEXT,
    "reversed_at" TIMESTAMPTZ,
    CONSTRAINT "goods_cost_adjustments_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "goods_cost_adjustments_adjustment_number_key" ON "goods_cost_adjustments"("adjustment_number");
CREATE UNIQUE INDEX "goods_cost_adjustments_client_mutation_id_key" ON "goods_cost_adjustments"("client_mutation_id");
CREATE INDEX "goods_cost_adjustments_receiving_id_idx" ON "goods_cost_adjustments"("receiving_id");
CREATE INDEX "goods_cost_adjustments_customer_id_idx" ON "goods_cost_adjustments"("customer_id");
