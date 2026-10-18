# 00 · Backup and clean-up plan (nothing has been deleted)

Written 15/10/2026.

## DONE 15/10/2026: the real database was cleared (owner approved, confirmed all records were test data)

- Fresh backup taken right before: `backups/ship_erp_before_clear_20261015.dump` (restored into a throwaway database, all 30 tables matched, users table fingerprint matched, then dropped). The script that was run is `backups/clear_business_data_20261015.sql` (one transaction, with safety checks that would have rolled everything back).
- **Removed:** customers 5, merchants 2, employees 1, drivers 3 (ali, dsfsdfs, amjad) and their 7 area links, receivings 4, shipments 5, loads 2, deliveries 3, collections 6, hand overs 1, expenses 2, money entries 22, audit log rows 58, and the 11 party accounts that belonged to them (5 customer, 2 merchant, 1 employee, 3 driver). Number sequences reset to 0 (driver sequence stays 1).
- **Kept unchanged:** all 6 users (a fingerprint of ids, emails, password hashes, roles and permissions is identical before and after), driver DRV-001 Dev Driver with its login and money account, 3 currencies, 9 areas, 8 goods types, 4 airports/ports, pricing (Air 7.50, Sea 5.50), settings, 12 migrations, the 5 cashboxes (all balances now 0.00, still unnamed).
- Nothing was created or seeded. The real app (back end 3001, front end 5173) was not stopped.
- Because the real database is now the test bed, **the "clean copy" below was not built**; the sections below describe the original plan for reference only.

## Original plan (for reference)

## 1. The backup (done, verified)

| Item | Value |
|---|---|
| File | `backups/ship_erp_before_clean_test_20261015.dump` (296 KB, PostgreSQL custom format) |
| Taken from | the real database `ship_erp` (read only, nothing changed) |
| Check 1 | `pg_restore --list` reads it: 58 data sections |
| Check 2 | I restored it into a throwaway database on the isolated server, compared all 30 tables row by row against the real database: **identical counts**. The throwaway database was then dropped. |
| Older backups kept | `ship_erp_20261006_185344.dump`, `ship_erp_before_finance_rules_20261015.dump` |

To go back to this state at any time: restore this file into an empty database (I will do it for you).

## 2. What is in the real database today

| Kind | Records |
|---|---|
| Customers | 5 (and 5 customer accounts) |
| Merchants | 2 |
| Employees | 1 (hadi) |
| Drivers | 4 (DRV-001 Dev Driver has a login; ali, dsfsdfs, amjad do not) |
| Goods received (receivings) | 4 |
| Shipments | 5 |
| Loads | 2 |
| Deliveries | 3 |
| Collections (payments taken on delivery) | 6 |
| Hand overs | 1 |
| Expenses | 2 |
| Money entries (ledger) | 22 |
| Audit log rows | 58 |
| Settlements / transfers / exceptions / import jobs | 0 |
| **Keep: users** | 6 (Owner, Admin, Finance, Turkey, Lebanon, Driver) |
| **Keep: reference data** | 3 currencies, 9 areas, 8 goods types, 4 airports/ports, 2 pricing rules (Air 7.50, Sea 5.50 USD/kg), 1 setting, 15 number sequences |
| **Keep: cashboxes** | 5 (USD, USD, USD, TRY, LBP), currently unnamed |

## 3. My recommendation: do NOT clear the real database

Build a **separate clean copy** and run the whole manual test there. Your real data, real audit trail and real login history stay exactly as they are.

### How the clean copy is made (after you approve)
1. Start the isolated PostgreSQL server (port 5433, already exists on this PC, separate from the real one on 5432).
2. Create a new database `ship_erp_manual_test` there.
3. Restore the verified backup into it (so users, passwords, roles, permissions, settings and structure are identical).
4. In that copy only, remove the business records listed below.
5. Start a second copy of the app: back end on port **3002**, front end on port **5175**, pointing at `ship_erp_manual_test`. You test at `http://127.0.0.1:5175` with your normal logins. The real app stays at `http://127.0.0.1:5173`, untouched.

### What is removed in the copy only

| Remove | Records |
|---|---|
| Customers + their accounts | 5 |
| Merchants + their accounts | 2 |
| Employees + their account | 1 |
| Drivers ali, dsfsdfs, amjad + their accounts + their area links | 3 |
| Receivings, shipments, loads, deliveries | 4 / 5 / 2 / 3 |
| Collections, hand overs, expenses, transfers, settlements, customer exceptions | 6 / 1 / 2 / 0 / 0 / 0 |
| All money entries (ledger) | 22 (so every cashbox starts at 0.00) |
| Audit log | all 58 rows (they describe records that no longer exist in the copy) |
| Import jobs, issues, templates | 0 |
| Number sequences | reset so the first customer is C-001, first shipment SHP-00001, and so on. The driver sequence stays at 1 because DRV-001 stays. |

### What stays in the copy

| Keep | Why |
|---|---|
| All 6 users (names, emails, password hashes, roles, permissions, last-login) | you must log in with the same credentials |
| Driver DRV-001 "Dev Driver" and its money account and area links | it is the only driver linked to a login (the driver phone app) |
| Currencies, areas, goods types, airports/ports, pricing rules, settings | reference data |
| The 5 cashbox accounts (balance 0.00) | the app cannot create cashboxes (see 05-findings F-07) |
| Database structure and all 12 migrations | unchanged |

### Two small changes I will ask you to approve (copy only)
1. **Name the 5 cashboxes** (there is no screen for it). Proposal: `Turkey Cash USD`, `Lebanon Cash USD`, `Lebanon Safe USD`, `Turkey Cash TRY`, `Lebanon Cash LBP`. The words "Turkey" and "Lebanon" matter: the app preselects the Lebanon cashbox when a payment is collected. This reuses your earlier rule: I never merge or guess; for the copy the names are only test labels.
2. **Junk reference data** (goods types `a` and `fds`, area `chwayfat`) looks like old tests. Proposal: leave them and you deactivate them in Settings as step A3 (it tests Settings too). Or tell me to leave them.

## 4. If you really want the REAL database cleared instead (not recommended)
Same removal list, run on `ship_erp`. I would not start until you confirm in writing: "Clear the real database", after I re-take a backup that minute. The backup above would remain the way back.

## 5. What I need from you
Reply with one of:
- **"Approved: build the clean copy"** (and say yes/no to the two small changes above), or
- **"Clear the real database"** (not recommended), or
- changes you want.

Until then I will not touch any database. I will also not enter any test data. You enter everything by hand, using `02-step-by-step.md`.
