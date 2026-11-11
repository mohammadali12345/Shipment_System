-- =============================================================================
-- SKY CARGO — READ-ONLY report of configuration that looks like test data.
-- It changes nothing (SELECT only, inside a READ ONLY transaction).
-- Kept configuration (users, reference data, cashboxes) survives the operational clean-up,
-- so test-made entries must be reviewed and deactivated/renamed by a person before go-live.
--
--   psql -X -v ON_ERROR_STOP=1 -f scripts/cleanup/report-test-config.sql <database>
-- =============================================================================
BEGIN TRANSACTION READ ONLY;

\echo '--- Users that look like test accounts (test domains or phase/e2e names) ---'
SELECT email, role, active
FROM users
WHERE email ~* '(@t\.local$|@example\.com$|@qa\.|@dev\.shiperp\.local$|phase-|e2e)'
ORDER BY email;

\echo '--- Goods types with suspicious names (numbers only, very long, phase/e2e/test) ---'
SELECT name, active FROM goods_types
WHERE name ~ '^[-+0-9.eE ]+$' OR length(name) > 40 OR name ~* '(phase|e2e|test|fuzz)'
ORDER BY name;

\echo '--- Areas with suspicious names ---'
SELECT name, active FROM areas
WHERE name ~ '^[-+0-9.eE ]+$' OR length(name) > 40 OR name ~* '(phase|e2e|test|fuzz)'
ORDER BY name;

\echo '--- Expense categories with suspicious names ---'
SELECT name, key, active FROM expense_categories
WHERE name ~ '^[-+0-9.eE ]+$' OR length(name) > 40 OR name ~* '(phase|e2e|test|fuzz)'
ORDER BY name;

\echo '--- Airports / ports with suspicious names ---'
SELECT name, method, active FROM airports_ports
WHERE name ~ '^[-+0-9.eE ]+$' OR length(name) > 40 OR name ~* '(phase|e2e|test|fuzz)'
ORDER BY name;

\echo '--- Cashboxes (INTERNAL accounts): test-made or unnamed ---'
SELECT coalesce(a.label, '(no name)') AS cashbox, c.code AS currency, a.status
FROM accounts a JOIN currencies c ON c.id = a.currency_id
WHERE a.type = 'INTERNAL' AND (a.label IS NULL OR a.label ~* '(phase|e2e|test|fuzz)')
ORDER BY 1;

\echo '--- Cashbox totals (kept by the clean-up) ---'
SELECT count(*) FILTER (WHERE label !~* '(phase|e2e|test|fuzz)' AND label IS NOT NULL) AS named_cashboxes,
       count(*) FILTER (WHERE label ~* '(phase|e2e|test|fuzz)' OR label IS NULL) AS test_or_unnamed
FROM accounts WHERE type = 'INTERNAL';

\echo '--- Company settings to review (company name etc.) ---'
SELECT key, left(value::text, 120) AS value FROM app_settings ORDER BY key;

\echo '--- Pricing rules in force ---'
SELECT p.method, p.rate_per_kg, c.code, coalesce(g.name, '(all goods)') AS goods_type, p.active
FROM pricing_rules p JOIN currencies c ON c.id = p.currency_id LEFT JOIN goods_types g ON g.id = p.goods_type_id
ORDER BY p.method, goods_type;

ROLLBACK;
