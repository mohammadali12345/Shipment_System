-- Requirement 12: a driver can be planned for a shipment before its load arrives. Additive only: a nullable column,
-- its foreign key and an index. No existing row changes. The delivery copies it when it is created at arrival.
ALTER TABLE "shipments"
  ADD COLUMN IF NOT EXISTS "planned_driver_id" UUID;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'shipments_planned_driver_id_fkey') THEN
    ALTER TABLE "shipments"
      ADD CONSTRAINT "shipments_planned_driver_id_fkey" FOREIGN KEY ("planned_driver_id") REFERENCES "drivers"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS "shipments_planned_driver_id_idx" ON "shipments"("planned_driver_id");
