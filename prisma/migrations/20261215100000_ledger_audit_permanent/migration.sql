-- Money entries and the audit trail are permanent. A mistake is corrected with a reversal (new entries), never by
-- changing or deleting an old row. The only change the system itself makes to an existing ledger entry is linking it
-- to the reversal that cancels it (reversal_id), so that column alone may change.
--
-- Planned maintenance (an approved data cleanup on a copy, a local reseed) can switch the guard off for ONE
-- transaction with:  SET LOCAL ship_erp.maintenance = 'on';
-- Restoring a backup only inserts rows and is not affected.

CREATE FUNCTION "ledger_entries_are_permanent"() RETURNS trigger AS $$
BEGIN
  IF current_setting('ship_erp.maintenance', true) = 'on' THEN
    RETURN COALESCE(NEW, OLD);
  END IF;
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'A money entry cannot be deleted. Post a reversal instead.';
  END IF;
  IF (to_jsonb(NEW) - 'reversal_id') IS DISTINCT FROM (to_jsonb(OLD) - 'reversal_id') THEN
    RAISE EXCEPTION 'A money entry cannot be changed. Post a reversal instead.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "ledger_entries_no_change_delete"
BEFORE UPDATE OR DELETE ON "ledger_entries"
FOR EACH ROW EXECUTE FUNCTION "ledger_entries_are_permanent"();

CREATE FUNCTION "audit_logs_are_permanent"() RETURNS trigger AS $$
BEGIN
  IF current_setting('ship_erp.maintenance', true) = 'on' THEN
    RETURN COALESCE(NEW, OLD);
  END IF;
  RAISE EXCEPTION 'The audit trail cannot be changed or deleted.';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "audit_logs_no_update_delete"
BEFORE UPDATE OR DELETE ON "audit_logs"
FOR EACH ROW EXECUTE FUNCTION "audit_logs_are_permanent"();
