-- Finance review 8 Dec 2026: data checks and reversals look ledger entries up by what they belong to.
CREATE INDEX IF NOT EXISTS "ledger_entries_reference_type_reference_id_idx" ON "ledger_entries"("reference_type", "reference_id");
