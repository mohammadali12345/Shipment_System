ALTER TABLE "shipments" ADD COLUMN "archived_at" TIMESTAMPTZ;

CREATE INDEX "shipments_archived_at_idx" ON "shipments"("archived_at");
