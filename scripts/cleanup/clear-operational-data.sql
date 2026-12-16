-- =============================================================================
-- SKY CARGO — clear operational (business) data, keep the system configured.
--
-- NEVER run this file by hand. Use scripts/cleanup/run-cleanup.ps1, which takes and verifies
-- a backup first and passes the approved database name.
--
--   psql -v ON_ERROR_STOP=1 -v expected_db=<approved database name> -f clear-operational-data.sql
--
-- Everything runs in ONE transaction. Any failed check raises an error and the whole
-- transaction is rolled back: either everything below happens, or nothing does.
--
-- REMOVED: customers (+ pricing exceptions, customer exceptions), merchants, employees,
--   drivers that are not linked to a login, receivings + receiving lines, shipments, loads,
--   deliveries, collections, hand overs, expenses, transfers, settlements, cash counts,
--   cash movements, invoices + voids (permanent-record triggers suspended inside the transaction
--   and verified re-enabled), every ledger entry and reversal, import jobs + issues,
--   the audit log, and every account that belonged to a removed person.
-- KEPT (verified unchanged by fingerprint): users (ids, emails, password hashes, roles,
--   permissions, driver links), currencies, areas, goods types, airports/ports, pricing rules,
--   expense categories, app settings, import mapping templates, cashbox (INTERNAL) accounts,
--   migration history. Drivers linked to a user login are kept with their accounts and areas,
--   so driver logins keep working. Sessions are kept.
-- RESET: number sequences go back to 0 (the driver sequence to the highest kept driver code),
--   so the first new customer is C-001, the first shipment SHP-00001, and so on.
-- Nothing is created or seeded.
-- =============================================================================

\set QUIET on
SELECT current_database() = :'expected_db' AS target_ok \gset
\if :target_ok
\else
  \echo 'REFUSED: connected database does not match expected_db. Nothing was changed.'
  \quit
\endif
\set QUIET off

BEGIN;
-- Money records and the audit log are protected against deletion (migration 20261215100000); this planned clean-up
-- switches that guard off for this transaction only.
SET LOCAL ship_erp.maintenance = 'on';
SET LOCAL lock_timeout = '10s';
SET LOCAL statement_timeout = '15min';

-- ---------------------------------------------------------------- fingerprints
CREATE TEMP TABLE _keep_fp (name text PRIMARY KEY, fp text, n bigint) ON COMMIT DROP;
INSERT INTO _keep_fp
SELECT 'users', md5(coalesce(string_agg(u::text, '|' ORDER BY u.id), '')), count(*) FROM users u
UNION ALL SELECT 'currencies', md5(coalesce(string_agg(t::text, '|' ORDER BY t.id), '')), count(*) FROM currencies t
UNION ALL SELECT 'areas', md5(coalesce(string_agg(t::text, '|' ORDER BY t.id), '')), count(*) FROM areas t
UNION ALL SELECT 'goods_types', md5(coalesce(string_agg(t::text, '|' ORDER BY t.id), '')), count(*) FROM goods_types t
UNION ALL SELECT 'airports_ports', md5(coalesce(string_agg(t::text, '|' ORDER BY t.id), '')), count(*) FROM airports_ports t
UNION ALL SELECT 'pricing_rules', md5(coalesce(string_agg(t::text, '|' ORDER BY t.id), '')), count(*) FROM pricing_rules t
UNION ALL SELECT 'expense_categories', md5(coalesce(string_agg(t::text, '|' ORDER BY t.id), '')), count(*) FROM expense_categories t
UNION ALL SELECT 'app_settings', md5(coalesce(string_agg(t::text, '|' ORDER BY t.id), '')), count(*) FROM app_settings t
UNION ALL SELECT 'import_mapping_templates', md5(coalesce(string_agg(t::text, '|' ORDER BY t.id), '')), count(*) FROM import_mapping_templates t
UNION ALL SELECT '_prisma_migrations', md5(coalesce(string_agg(t::text, '|' ORDER BY t.id), '')), count(*) FROM _prisma_migrations t
UNION ALL SELECT 'cashboxes', md5(coalesce(string_agg(a::text, '|' ORDER BY a.id), '')), count(*) FROM accounts a WHERE a.type = 'INTERNAL';

-- Drivers that a login points at stay (with their accounts and areas).
CREATE TEMP TABLE _keep_drivers ON COMMIT DROP AS
SELECT DISTINCT driver_id AS id FROM users WHERE driver_id IS NOT NULL;

-- --------------------------------------------------------------- money records
-- A reversal row points at the row it reverses (RESTRICT), so remove leaf rows first, repeatedly,
-- until the ledger is empty. Rows are never edited (unique rules on the ledger stay respected).
DO $$
DECLARE removed bigint; guard int := 0;
BEGIN
  LOOP
    DELETE FROM ledger_entries le
    WHERE NOT EXISTS (SELECT 1 FROM ledger_entries r WHERE r.reverses_entry_id = le.id);
    GET DIAGNOSTICS removed = ROW_COUNT;
    EXIT WHEN NOT EXISTS (SELECT 1 FROM ledger_entries);
    guard := guard + 1;
    IF removed = 0 OR guard > 100 THEN
      RAISE EXCEPTION 'ABORTED: ledger has a reversal cycle; nothing was changed.';
    END IF;
  END LOOP;
END $$;
DELETE FROM financial_reversals;
DELETE FROM cash_counts;
DELETE FROM cash_movements;
DELETE FROM settlements;
DELETE FROM transfers;
DELETE FROM handovers;
DELETE FROM collections;
-- Invoices and their void records are permanent by design (database triggers block edits and deletes).
-- Demo invoices belong to the demo customers removed below, so the two guard triggers are switched off
-- for THIS transaction only, and switched back on before COMMIT (checked below). A rollback restores them too.
ALTER TABLE invoice_voids DISABLE TRIGGER invoice_voids_no_update_delete;
ALTER TABLE invoices DISABLE TRIGGER invoices_no_update_delete;
DELETE FROM invoice_voids;
UPDATE invoices SET replaces_invoice_id = NULL WHERE replaces_invoice_id IS NOT NULL;
DELETE FROM invoices;
ALTER TABLE invoices ENABLE TRIGGER invoices_no_update_delete;
ALTER TABLE invoice_voids ENABLE TRIGGER invoice_voids_no_update_delete;
DELETE FROM expenses;

-- ---------------------------------------------------------- shipping records
DELETE FROM deliveries;
DELETE FROM shipments;
DELETE FROM receiving_lines;
DELETE FROM receivings;
DELETE FROM loads;

-- ------------------------------------------------------------------- people
DELETE FROM customer_exceptions;
DELETE FROM customer_pricing_exceptions;
DELETE FROM accounts
WHERE type <> 'INTERNAL'
  AND (driver_id IS NULL OR driver_id NOT IN (SELECT id FROM _keep_drivers));
DELETE FROM driver_areas WHERE driver_id NOT IN (SELECT id FROM _keep_drivers);
DELETE FROM drivers WHERE id NOT IN (SELECT id FROM _keep_drivers);
DELETE FROM employees;
DELETE FROM merchants;
DELETE FROM customers;

-- ------------------------------------------------------------- housekeeping
DELETE FROM import_issues;
DELETE FROM import_jobs;
DELETE FROM audit_logs;

UPDATE number_sequences SET last_value = 0 WHERE entity_key <> 'driver';
UPDATE number_sequences
SET last_value = coalesce((SELECT max(nullif(regexp_replace(code, '\D', '', 'g'), '')::int) FROM drivers), 0)
WHERE entity_key = 'driver';

-- ------------------------------------------------------------------ checks
DO $$
DECLARE
  r record;
  now_fp text;
  now_n bigint;
  leftover bigint;
BEGIN
  -- 1. Everything that must be kept is byte-for-byte unchanged.
  FOR r IN SELECT * FROM _keep_fp LOOP
    EXECUTE CASE r.name
      WHEN 'cashboxes' THEN 'SELECT md5(coalesce(string_agg(a::text, ''|'' ORDER BY a.id), '''')), count(*) FROM accounts a WHERE a.type = ''INTERNAL'''
      WHEN 'users' THEN 'SELECT md5(coalesce(string_agg(u::text, ''|'' ORDER BY u.id), '''')), count(*) FROM users u'
      ELSE format('SELECT md5(coalesce(string_agg(t::text, ''|'' ORDER BY t.id), '''')), count(*) FROM %I t', r.name)
    END INTO now_fp, now_n;
    IF now_fp IS DISTINCT FROM r.fp THEN
      RAISE EXCEPTION 'ABORTED: kept table % changed (rows before %, after %). Rolled back.', r.name, r.n, now_n;
    END IF;
  END LOOP;

  -- 2. Business tables are empty.
  SELECT (SELECT count(*) FROM customers) + (SELECT count(*) FROM merchants) + (SELECT count(*) FROM employees)
       + (SELECT count(*) FROM receivings) + (SELECT count(*) FROM receiving_lines) + (SELECT count(*) FROM shipments)
       + (SELECT count(*) FROM loads) + (SELECT count(*) FROM deliveries) + (SELECT count(*) FROM collections)
       + (SELECT count(*) FROM handovers) + (SELECT count(*) FROM expenses) + (SELECT count(*) FROM transfers)
       + (SELECT count(*) FROM settlements) + (SELECT count(*) FROM cash_counts) + (SELECT count(*) FROM cash_movements)
       + (SELECT count(*) FROM invoices) + (SELECT count(*) FROM ledger_entries) + (SELECT count(*) FROM financial_reversals)
    INTO leftover;
  IF leftover <> 0 THEN
    RAISE EXCEPTION 'ABORTED: % business rows remain. Rolled back.', leftover;
  END IF;

  -- 3. Only login-linked drivers remain, and every login still finds its driver.
  IF EXISTS (SELECT 1 FROM drivers WHERE id NOT IN (SELECT id FROM _keep_drivers)) THEN
    RAISE EXCEPTION 'ABORTED: unlinked drivers remain. Rolled back.';
  END IF;
  IF EXISTS (SELECT 1 FROM users u WHERE u.driver_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM drivers d WHERE d.id = u.driver_id)) THEN
    RAISE EXCEPTION 'ABORTED: a driver login lost its driver. Rolled back.';
  END IF;

  -- 4. Invoice protection is back on.
  IF EXISTS (
    SELECT 1 FROM pg_trigger
    WHERE tgname IN ('invoices_no_update_delete', 'invoice_voids_no_update_delete') AND tgenabled = 'D'
  ) OR (SELECT count(*) FROM pg_trigger WHERE tgname IN ('invoices_no_update_delete', 'invoice_voids_no_update_delete')) <> 2 THEN
    RAISE EXCEPTION 'ABORTED: invoice protection triggers are not active. Rolled back.';
  END IF;

  RAISE NOTICE 'All checks passed.';
END $$;

COMMIT;

\echo 'Operational data cleared. Rows left in kept tables:'
SELECT 'users' AS kept, count(*) FROM users
UNION ALL SELECT 'drivers (linked to a login)', count(*) FROM drivers
UNION ALL SELECT 'cashboxes', count(*) FROM accounts WHERE type = 'INTERNAL'
UNION ALL SELECT 'other accounts (kept drivers)', count(*) FROM accounts WHERE type <> 'INTERNAL'
UNION ALL SELECT 'currencies', count(*) FROM currencies
UNION ALL SELECT 'areas', count(*) FROM areas
UNION ALL SELECT 'goods_types', count(*) FROM goods_types
UNION ALL SELECT 'pricing_rules', count(*) FROM pricing_rules
UNION ALL SELECT 'migrations', count(*) FROM _prisma_migrations;
