-- Depot workspace (10 Dec 2026). Additive only: new enums, new tables and one nullable column. No existing row changes.
CREATE TYPE "DepotBatchStatus" AS ENUM ('PREPARED', 'HANDED_OVER', 'CANCELLED');
CREATE TYPE "ReturnCondition" AS ENUM ('GOOD', 'DAMAGED', 'INCOMPLETE');

ALTER TABLE "loads" ADD COLUMN "depot_assignee_id" UUID;
ALTER TABLE "loads" ADD CONSTRAINT "loads_depot_assignee_id_fkey" FOREIGN KEY ("depot_assignee_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "depot_batches" (
    "id" UUID NOT NULL,
    "batch_number" TEXT NOT NULL,
    "driver_id" UUID NOT NULL,
    "status" "DepotBatchStatus" NOT NULL DEFAULT 'PREPARED',
    "note" TEXT,
    "prepared_by_id" UUID,
    "prepared_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "handed_over_by_id" UUID,
    "handed_over_at" TIMESTAMPTZ,
    "cancelled_at" TIMESTAMPTZ,
    CONSTRAINT "depot_batches_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "depot_batches_batch_number_key" ON "depot_batches"("batch_number");
CREATE INDEX "depot_batches_driver_id_idx" ON "depot_batches"("driver_id");
CREATE INDEX "depot_batches_status_idx" ON "depot_batches"("status");
ALTER TABLE "depot_batches" ADD CONSTRAINT "depot_batches_driver_id_fkey" FOREIGN KEY ("driver_id") REFERENCES "drivers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "depot_batch_lines" (
    "id" UUID NOT NULL,
    "batch_id" UUID NOT NULL,
    "delivery_id" UUID NOT NULL,
    "cartons" INTEGER[] NOT NULL DEFAULT ARRAY[]::INTEGER[],
    "returned_at" TIMESTAMPTZ,
    "returned_by_id" UUID,
    "return_condition" "ReturnCondition",
    "return_cartons" INTEGER,
    "return_note" TEXT,
    CONSTRAINT "depot_batch_lines_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "depot_batch_lines_batch_id_delivery_id_key" ON "depot_batch_lines"("batch_id", "delivery_id");
CREATE INDEX "depot_batch_lines_delivery_id_idx" ON "depot_batch_lines"("delivery_id");
ALTER TABLE "depot_batch_lines" ADD CONSTRAINT "depot_batch_lines_batch_id_fkey" FOREIGN KEY ("batch_id") REFERENCES "depot_batches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "depot_batch_lines" ADD CONSTRAINT "depot_batch_lines_delivery_id_fkey" FOREIGN KEY ("delivery_id") REFERENCES "deliveries"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
