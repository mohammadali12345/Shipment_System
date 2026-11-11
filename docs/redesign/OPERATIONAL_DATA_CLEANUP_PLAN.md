# SKY CARGO — Operational data clean-up plan

Status (11/11/2026): **prepared and rehearsed on a disposable copy only. No real, staging or production database has been cleared.**

Goal: the client starts on a system that is fully configured (users, roles, permissions, settings, reference data, cashboxes, schema) but has **no operational records** (no customers, merchants, shipments, money, …).

## 1. Tools

| File | What it is |
|---|---|
| `scripts/cleanup/clear-operational-data.sql` | The clean-up itself. One transaction. Refuses unless the connected database name equals the approved name. Fingerprints every kept table before, re-checks after, and rolls back on any difference. |
| `scripts/cleanup/run-cleanup.ps1` | The only supported way to run it. Exact confirmation phrase, backup, **backup proven by restore**, clean-up, before/after report. |

## 2. What is removed and what is kept

Derived from the current schema (39 tables, 30 migrations) and every foreign key in it.

| Removed (business records) | Kept (verified unchanged by fingerprint) |
|---|---|
| customers, customer pricing exceptions, customer exceptions | **users** (ids, emails, password hashes, roles, permissions, driver links) |
| merchants | user sessions |
| employees | currencies, areas, goods types, airports/ports |
| drivers **not** linked to a login (+ their areas) | pricing rules, expense categories, app settings |
| receivings + receiving lines, shipments, loads, deliveries | import mapping templates |
| collections, hand overs, expenses, transfers, settlements | **cashboxes** (INTERNAL accounts) — balances become 0.00 because the ledger is empty |
| cash counts, cash movements | drivers linked to a login (so driver logins keep working) + their accounts and areas |
| invoices + invoice voids (see 2.1) | `_prisma_migrations` (migration history) and the schema |
| every ledger entry and financial reversal | |
| import jobs + issues, audit log | |
| every account that belonged to a removed person | |

Number sequences are reset to 0 (first new customer `C-001`, shipment `SHP-00001`, …). The driver sequence is set to the highest kept driver code (e.g. 1 when only `DRV-001` stays). **Nothing is seeded afterwards.**

### 2.1 Decisions that need your explicit OK before a real run
1. **Invoices are permanent by design** (database triggers forbid deleting them). Demo invoices belong to demo customers, so the script suspends the two invoice triggers *inside the transaction only*, deletes, switches them back on, and verifies they are on before committing. A rollback restores them too. If any real invoice was ever issued to a real customer in the target database, **do not run** this script.
2. **Audit log is emptied** (it only describes removed records). The run report in `backups/` is the record of the clean-up.
3. **Drivers linked to a login are kept** with their (now zero) accounts. All other drivers are removed.
4. **Cashboxes are kept** (the app has no screen to create them). Test-only cashboxes, junk goods types or areas created during testing (the isolated DB has e.g. goods types named `-1`, `1e999`) are reference data and are **not** removed by the script — deactivate them in Settings, or tell me to add a reviewed list.
5. **Users are kept as they are**, including any test users that exist in the target database. Removing users is a separate, explicit decision.

## 3. Rehearsal evidence (disposable copy, isolated server 127.0.0.1:5433)

- Copy: `ship_erp_cleanup_rehearsal`, restored from a fresh dump of the isolated test DB, migrated to the current schema.
- Refusal tests (nothing changed in any of them): wrong phrase → refused; SQL run with a different `expected_db` → refused; non-local host without `-AllowRemoteHost` → refused.
- Two real failures found during rehearsal and fixed, each **rolled back completely** (verified: 440 customers / 2,687 ledger rows still present): ledger unique rule on reversals; invoice permanence triggers.
- Final run: backup verified by restoring it into a throw-away DB (39 tables, identical counts), clean-up committed, all checks passed. Report: `backups/ship_erp_cleanup_rehearsal_operational_clear_20261111-144818.report.txt`.

| Table | Before | After |
|---|---:|---:|
| customers / merchants / employees | 440 / 317 / 26 | 0 / 0 / 0 |
| receivings / shipments / loads / deliveries | 358 / 335 / 260 / 218 | 0 |
| ledger entries / collections / expenses | 2,687 / 136 / 99 | 0 |
| invoices / voids | 24 / 15 | 0 |
| audit logs | 6,561 | 0 |
| drivers | 71 | 1 (linked to the driver login) |
| accounts | 960 | 97 (95 cashboxes + 2 accounts of the kept driver) |
| **users / currencies / areas / goods types / pricing / settings / migrations** | 42 / 3 / 13 / 11 / 2 / 3 / 30 | **identical** |

- App check on the cleared copy: dashboard, "today" and the new analytics services return clean zeros; the redesigned UI was opened on it (temporary local stack, API 3004 / screens 5176, since stopped) — every panel shows its empty state, no errors.

## 4. Procedure for the approved environment (when you approve it separately)

1. You name the exact environment and database in writing (e.g. "Clear operational data in `<db>` on `<host>`").
2. Stop or pause client use of that environment (maintenance window).
3. From a machine that can reach it, set `$env:PGPASSWORD` for that database (never stored in files).
4. Run:
   ```
   powershell -ExecutionPolicy Bypass -File scripts\cleanup\run-cleanup.ps1 -PgHost <host> -Port <port> -User <user> -Database <db> -Confirm 'CLEAR OPERATIONAL DATA IN <db>' [-AllowRemoteHost]
   ```
5. Keep the produced `.dump` and `.report.txt` (also copy them off the machine).
6. Sign in as owner/admin and as the driver login; open Dashboard, Customers, Shipments, Money, Settings.
7. Managed hosts (e.g. Supabase): also take the provider's own snapshot first; `pg_restore` tooling version must be ≥ the server version.

**Rollback:** create an empty database and `pg_restore --no-owner -d <new db> <backup.dump>`, then point the app at it (or restore over the original after dropping it, in a maintenance window).

## 5. Never
- Never run the SQL file directly against a real database, never skip the backup check for a real run, never run it on staging/production without your separate explicit approval.
