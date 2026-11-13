-- Align hand-written index / constraint names with Prisma schema expectations.

-- ── receivings: drop redundant non-unique index; rename unique constraint ────

DROP INDEX "receivings_customer_parcel_seq_idx";

ALTER INDEX "receivings_customer_parcel_seq_unique"
  RENAME TO "receivings_customer_id_customer_parcel_seq_key";

-- ── shipments: drop redundant non-unique index on receiving_line_id;
--              rebuild FK with RESTRICT/CASCADE to match Prisma @relation ─────

DROP INDEX "shipments_receiving_line_id_idx";

ALTER TABLE "shipments"
  DROP CONSTRAINT "shipments_receiving_line_id_fkey";

ALTER TABLE "shipments"
  ADD CONSTRAINT "shipments_receiving_line_id_fkey"
    FOREIGN KEY ("receiving_line_id") REFERENCES "receiving_lines"("id")
    ON DELETE SET NULL ON UPDATE CASCADE;
