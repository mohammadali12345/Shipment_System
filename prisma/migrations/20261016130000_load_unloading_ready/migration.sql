-- Two new load steps after Arrived. Additive only: no existing load is changed.
ALTER TYPE "LoadStatus" ADD VALUE 'UNLOADING';
ALTER TYPE "LoadStatus" ADD VALUE 'READY_FOR_DELIVERY';

ALTER TABLE "loads" ADD COLUMN "unloading_started_at" TIMESTAMPTZ;
ALTER TABLE "loads" ADD COLUMN "ready_for_delivery_at" TIMESTAMPTZ;
