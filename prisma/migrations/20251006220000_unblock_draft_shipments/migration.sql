-- Restore normal operational status for shipments created during forced-DRAFT window.
-- Safe: only promotes idle drafts (not on a load) back into the standard queue.
UPDATE "shipments"
SET "status" = 'WAITING_FOR_LOAD'
WHERE "status" = 'DRAFT'
  AND "load_id" IS NULL;
