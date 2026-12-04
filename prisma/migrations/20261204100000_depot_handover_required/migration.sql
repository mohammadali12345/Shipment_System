-- Owner decision 4 Dec 2026: depot handover is mandatory before dispatch for every NEW load.
-- Additive only. Existing loads get false (their current rules stay); the application sets true on every load it creates.
ALTER TABLE "loads" ADD COLUMN IF NOT EXISTS "depot_handover_required" BOOLEAN NOT NULL DEFAULT false;
