# Progress

Last updated: 14/10/2026. Read this first when resuming work.

## Ground rules (agreed with the owner)
* Never touch the `ship_erp` business database. All write tests use `ship_erp_test`.
* New financial rules apply to new transactions only. Historical corrections are proposed separately.
* No deploy, no push. Local Git only (baseline commit `f4e3813`).
* Simple English in the UI, dates as DD/MM/YYYY.
* Receiving and shipment creation stay available separately; a combined flow is optional.

## BLOCKED / DECIDED — owner
1. **`ship_erp_test` does not exist.** The `ship_erp` role cannot create databases. Run once (type the `postgres` password when asked):
   `& "C:\Program Files\PostgreSQL\15\bin\psql.exe" -h 127.0.0.1 -U postgres -d postgres -c "CREATE DATABASE ship_erp_test OWNER ship_erp;"`
2. (Resolved 15/10/2026 - migration applied with approval.) ~~The app must not be started against `ship_erp` yet.~~ The Prisma client was regenerated for the new schema and the migration `20261014120000_finance_rules_and_customer_policy` has **not** been applied to `ship_erp` (it is additive; only one unique index is replaced). Until it is applied the business database is missing the new columns and the API will fail on customers, receivings, accounts and ledger entries. Applying it needs the owner's approval and a fresh `pg_dump` first (the last backup is `backups/ship_erp_20261006_185344.dump`).

## CURRENT STATE (15/10/2026)
* **The new code is live on the real `ship_erp` database.** Migration `20261014120000_finance_rules_and_customer_policy` was applied on 15/10/2026 with `prisma migrate deploy` (status: up to date, 12 migrations, none unfinished).
* Backup taken first: `backups\ship_erp_before_finance_rules_20261015.dump` (SHA-256 `42C60C7A38825A3A8B0783E22EECF61B71B130D02A56D32E7A11FB819978B5C2`). Verified by `pg_restore --list` only (a full test restore was not possible: no permission to create a scratch database).
* Before/after proof: `backups\pre-migration-snapshot.json` holds row counts and fingerprints of the financial tables. After the migration all 32 values were identical (ledger totals 985.00 debit / 847.50 credit unchanged).
* Run it: `npm run dev:server:tsx` and `npm run dev` in `Shipment_System`. App: http://127.0.0.1:5173, API: http://127.0.0.1:3001
* The old baseline copy in `..\Shipment_System_baseline` (git worktree) is no longer needed and its servers are stopped. Remove it with `git worktree remove ..\Shipment_System_baseline --force` when you like.
* Restoring the backup would lose anything entered after it. Check for new business transactions before ever restoring.
* No test transactions were created in the real database. The only writes during checking were the "last login" time on the users who signed in.

## Environment notes
* Dev servers are stopped. Start with `npm run dev:server:tsx` and `npm run dev` (only after the database question above is settled).
* To use the test database set `DATABASE_URL` in the shell (dotenv does not override it). Never edit `.env`.
* After `ship_erp_test` exists: set `DATABASE_URL` to it, run `npx prisma migrate deploy`, `npm run db:seed`, confirm `SELECT current_database()` says `ship_erp_test`, then `RUN_DB_INTEGRATION=1 npm run test:server`.
  The new suite refuses to run if the connected database is called `ship_erp`.

## Decisions (see docs/FINANCIAL_DEFINITIONS.md)
Driver money kept as 4 separate balances; default full hand over; netting only explicit, reasoned, permissioned.
Shortages stay outstanding. Goods: customer-direct vs company-advances. Revenue = shipping collected only.
Customer status Active/On Hold/Blocked, payment rule, credit limit, logged exceptions.

## Done (code written; typechecks; unit-tested where marked; NOT run against a database)
Backend
* Schema + migration (not applied anywhere).
* Driver money: `driverMoney.ts`, `handoverPlan.ts` (unit-tested), `driverFinance.ts`, routes `routes/driverMoney.ts` (`/handovers`, `/handovers/overview`, `/drivers/me/money`, `/drivers/:id/money|advances|advance-repayments|earnings-payouts`).
* Driver earnings post a payable on the driver earnings account when a delivery is delivered.
* Collections: a driver keeps the cash until hand over; office staff must name a cashbox (or leave it with the assigned driver); customer ledger entry marked Shipping.
* C1: customer cash payments now debit the cashbox (cash in); merchant payments credit it (cash out). Payments and charges on driver, employee and cashbox accounts are refused. API requires Shipping/Goods on customer payments.
* Settlements no longer post to the ledger (no silent write-off).
* Goods: `goodsPlan.ts` (unit-tested), `goodsService.ts`, `POST /receivings/:id/confirm-goods`.
* Customer rules: `customerPolicy.ts` (unit-tested) enforced on shipment creation, driver assignment and out-for-delivery; logged exceptions; changing rules/limits or lifting a hold needs `customers:override`; archiving a held customer is blocked for staff.
* Company profit rebuilt on the customer ledger (Shipping Charged / Shipping Collected / Goods Money / Old Payments).
* `GET /cashboxes`: role-scoped cashbox list (Lebanon Operations had no way to pick a cashbox before).
* DD/MM/YYYY: shared server formatter (`utils/dateFormat.ts`, unit-tested) used in PDFs/exports.
* New permissions: `customers:override`, `handovers:read|write|net`.

Frontend
* Customer form: "How does this customer pay for shipping?", credit limit, Active/On Hold/Blocked with reason; list filter shows On Hold/Blocked (default view no longer hides them); badges.
* Manager-approval dialog (`useCustomerRuleGuard`) on create shipment, assign driver, out for delivery.
* Record Payment → "Customer Pays Us" / "Pay Merchant" with Shipping/Goods choice and correct cash wording.
* Collection modal: driver sees no cashbox; office chooses "driver is holding it" or a cashbox.
* New **Hand Over Money** page (`/hand-over`): drivers' four balances, hand over, "money is missing", manager-only "keep earnings/advance back", give advance, advance paid back, pay earnings, history.
* Driver screen: "Cash I am holding / My earnings / Advances I owe" strip.
* Receiving drawer: "Confirm who pays the merchant".
* Settlements reworded to "Record a Count" (check only).
* Reports: plain-English column titles; DD/MM/YYYY formatters on the client.

## Verified so far
* 41 unit tests pass (`npm run test:server`, no database needed).
* Server and frontend typecheck clean; lint has no errors (existing React warnings remain).
* New integration suite written: `server/src/tests/phase-m-money-rules.integration.test.ts` (NOT run).

## Outstanding
1. Create `ship_erp_test`; migrate; seed; verify; run all integration suites; fix failures.
2. Run Playwright and browser checks of every screen and button; fix what is broken.
3. Responsive pass at 1920, 1440, 1024, 768, 430, 390, 375.
4. Navigation simplification (merge finance pages into one "Money" page, role-based menus, Turkey/Lebanon dashboards). Currently only added Hand Over Money and renamed Settlements to Counts.
5. Remaining DD/MM/YYYY: native date inputs show the browser's own format; check `BusinessDateInput`. File names still use ISO dates.
6. Cashboxes exist only for USD (Turkey, Lebanon). LBP/TRY collections cannot be received into a cashbox until cashboxes are added (needs a small Settings action).
7. Customer/driver/employee accounts are single-currency (USD); goods in another currency are refused with a clear message.
8. Delivery payment status only changes through collections. A customer paying at the office should use Record Collection on the delivery so "Pay before release" is satisfied.
9. Optional combined "receive + create shipment" flow (kept separate as agreed; combined version still to do).
10. Historical corrections to propose for approval (not applied): old unsorted customer payments, driver settlements that already cleared balances, receivings with no goods responsibility.

## Workflow status
| Workflow | Status |
|---|---|
| Customer rules (status, payment rule, credit limit, exceptions) | Built (backend + UI). Logic unit-tested. Not run against a database. |
| Receiving → Shipment | NOT TESTED (code unchanged except customer rule check) |
| Goods payment responsibility | Built (backend + UI). Logic unit-tested. Not run against a database. |
| Shipment → Load → Arrival | NOT TESTED |
| Delivery → Collection (driver holds cash) | Built. Not run against a database. |
| Driver hand over / advances / earnings payout | Built (backend + UI). Math unit-tested. Not run against a database. |
| Customer & merchant payments | Fixed. Not run against a database. |
| Cashboxes, expenses, transfers | NOT TESTED |
| Counts (settlements) | Changed to record-only. Not run against a database. |
| Reports / profit | Rewritten. Not run against a database. |
| Navigation simplification, role dashboards | NOT STARTED |
| Responsive layouts, browser buttons | NOT TESTED |

## Found while activating on the real database (15/10/2026)
* The real `ship_erp` has 5 cashboxes (USD x3, LBP, TRY), all **without a name/label**. They show as "Cashbox USD", etc. Two USD cashboxes are hard to tell apart (one holds 217.50). Naming them would be a change to real records: **waiting for owner approval** (suggested: Turkey Cashbox USD, Lebanon Cashbox USD, ...).
* The cashbox list now falls back to showing every cashbox to office staff when none is labelled for their office (fixed in `routes/finance.ts`).
* Old customer payments with no purpose: 210.00 USD, shown on the profit report as "Old Payments (Not Sorted)" and not counted as income. Needs the owner's decision.
* Driver "ali" holds 100.00 USD from an existing collection; it appears on Hand Over Money.
* Driver role triggers harmless 403s in the browser console on the deliveries page (areas and drivers lists the driver may not read).

## Phase report 15/10/2026 (after the owner approved the next steps)

### Accounts and logins
* All 6 accounts are byte-identical to the pre-update backup (email, name, role, active flag, driver link, password hash). Owner, Admin, Finance, Turkey Operations, Lebanon Operations and Driver all log in with their original credentials. Nothing was reset or recreated.
* Owner login email: **owner@dev.shiperp.local**. Other logins: admin@, finance@, turkey@, lebanon@, driver@ (all `@dev.shiperp.local`).

### Priority 1 - financial workflows verified on an ISOLATED database
* A throwaway PostgreSQL cluster (port 5433, own data folder `%LOCALAPPDATA%\ShipErpIsolatedTestDb`) holds `ship_erp_test`. It needed no password for the real instance and never touches `ship_erp`.
  * Start: `pg_ctl start -D "$env:LOCALAPPDATA\ShipErpIsolatedTestDb\data" -l "$env:LOCALAPPDATA\ShipErpIsolatedTestDb\server.log" -o "-p 5433 -c listen_addresses=127.0.0.1"` (run it in the background; it keeps the console open).
  * Stop: `pg_ctl stop -D "$env:LOCALAPPDATA\ShipErpIsolatedTestDb\data"`.
  * Use: set `DATABASE_URL=postgresql://ship_erp:<isolated password>@127.0.0.1:5433/ship_erp_test?schema=public` and `RUN_DB_INTEGRATION=1` **in the same command only**, then `npx prisma migrate deploy`, `npx tsx prisma/seed.ts`, `npm run test:server`.
* All 12 migrations apply cleanly from scratch.
* Result: **189 tests pass, 0 fail, 3 skipped by design** (whole suite, including the older suites).
  * `phase-m-money-rules` (17): cash direction, driver-held cash, part hand over, shortages, keeping earnings back, idempotent hand over, goods posting, customer rules, profit definitions, settlements.
  * `phase-m2-money-api` (9): the same rules through the HTTP API as real roles (who may approve exceptions, set limits, record hand overs, see cashboxes; advance, repayment and payout limits).
* Integration runs are now serial (`vitest.config.ts`) because the suites share a database.
* 4 older tests were updated: three recorded a collection with no cashbox and no driver (the old code silently created a customer credit with no cash side; now refused), one looked for its record on page 1 of a list that grows.
* The real `ship_erp` was re-checked after every run: still identical to the pre-migration snapshot.

### Priority 2 - role-based navigation and dashboards
* Menus per role (`src/config/navigation.ts`): Owner/Admin 17 items (was 20, grouped Goods / Lebanon / Money & business), Finance 10, Turkey Operations 9, Lebanon Operations 10, Driver 1 ("My Deliveries"). Any page a person is permitted to open but the role layout does not list is added under "More", so nothing is unreachable.
* One "Money" menu entry replaces Accounts, Debts, Cashboxes and Counts. Those pages keep their addresses and share a tab bar (`MoneyLayout`) with Hand Over Money.
* "Today" panel at the top of the dashboard (`GET /api/dashboard/today`): Turkey block for people who receive goods, Lebanon block for arrival/delivery staff, Money block for finance/owner, with an office switch for the owner. Drivers get nothing from it.

### Priority 3 - responsive testing (real Chrome)
* 5 roles x their pages x 7 widths (1920, 1440, 1024, 768, 430, 390, 375): **371 checks, 0 horizontal overflow, 0 console or server errors.**
* Fixed from the screenshots: KPI cards now sit two per row on phones (they stacked one per row on every page), figure sizes step down so "USD 100.00" is not cut off (the original size-stepping never worked because `.metric-value` is not in a Tailwind layer), Hand Over Money has card layouts on phones.

### Waiting for the owner
1. **Cashboxes - cannot rename yet.** The real office of each of the 5 cashboxes cannot be proven from the data. Evidence: only cashbox #4 (USD, created 31/08 14:41:40) has ever been used - 7 entries, all recorded by the Owner. #1 and #2 (USD, created 31/08 14:40:52), #3 (TRY) and #5 (LBP) have no entries. No Turkey or Lebanon user ever recorded anything, and there are no transfers. Please say which office each one is (currency is known: #1 USD, #2 USD, #3 TRY, #4 USD in use, #5 LBP).
2. **Historical payments (210.00 USD) - review only, nothing changed.** Both are on the owner's own test customer C-002, recorded by the Owner on 07/10/2026: LED-00009 10.00 (14:48) and LED-00012 200.00 (14:50), both "Payment via Cash". The customer's only shipping charge is 30.00 (SHP-00003); their goods receiving RCV-0002 is worth 40.00 (2.00 recorded as paid). The 10.00 could be Shipping (30.00 was owed); the 200.00 is more than either the shipping or the goods value, so it cannot be a plain Shipping or Goods payment: genuinely unknown. The customer is now 180.00 in credit.
3. **The same two payments posted cash OUT of cashbox #4** (the old direction bug, fixed for new payments). If they were real customer cash, the cashbox is understated by 420.00 (it shows 217.50 and would be 637.50). This is a correction to historical records: needs owner approval.
4. Expense EXP-0001 (200.00 USD, "sad", ref "123123aw", company, 07/10/2026) looks like a test entry and lowers reported profit. Needs the owner's decision.
5. Driver "ali" holds 100.00: left outstanding until a real hand over (decided).

## UI/UX redesign phases A–G (15/10/2026)
Done and committed (no financial or shipping rules were changed by the UI work):
- **A–B Money area:** one Money menu (Overview, Customers & Merchants, Hand Over Money, Cash, Payment History, Check Balances). Plain-English wording on money pages. Animated numbers.
- **C Search and alerts:** Ctrl K command palette (customers, shipments, quick actions), live alerts bell, "next step" card on shipment pages.
- **D Dashboards:** "Today" panel, 7-day money in / costs chart (palette validated, table view available), quick actions per role.
- **E Driver app:** drivers get their own slim app (no office menu). Job cards with Call, Directions, progress steps, "Customer still owes" box, big buttons. To do / Done tabs. Card-shaped loading placeholder.
- **F Motion:** step bars fill, toast shows a shrinking timer line, job lists enter with a light stagger. All of it stops when the device asks for reduced motion. Page, tab, modal, drawer, toast and skeleton motion already existed and was kept.
- Fixes: login bounce to /login, shipment status kept in step with delivery, hook-dependency warning in DeliveriesCollectionsPage.

Verification (G):
- Typecheck clean; lint has 0 errors (some older warnings remain in other pages, e.g. CreateShipment, LoadDetail).
- Server tests on the ISOLATED database: 207 passed, 0 failed, 3 skipped.
- Browser (real Chrome, read-only on the real app): 5 roles x 21 pages x 7 widths (1920 to 375) = 385 checks, 0 horizontal overflow, 0 console errors. Role menus and blocked pages match permissions (driver reaches only Deliveries).
- Driver screen checked at 390px on the test copy: all buttons 44px or taller, no errors.

Test copy (for later sessions): isolated Postgres on port 5433, backend 3002, Vite 5175. Never point it at `ship_erp`.

Remaining limitations / not done:
- Driver actions (Start delivery, Collect payment) were not tapped in this session; they use the existing tested delivery and collection code.
- Toasts have no exit animation (they disappear when the timer ends).
- The old "Operations & Delivery" KPI row on ops dashboards is kept.
- Combined "receive + create shipment" flow is not built.
- Still waiting on the owner: names/offices for the 5 cashboxes, the 210.00 old payments and cash-direction correction (cashbox #4, 420.00), test-looking expense EXP-0001, and Ali's 100.00 until a real hand over.

## Simplification round (15/10/2026)
See docs/SIMPLIFICATION.md. Menu is now 7 sections with tabs (Home, Shipping, Deliveries, People, Money, Reports, Settings). No page or financial rule was deleted or changed. Verified: typecheck clean, lint 0 errors, 5 roles x 21 pages x 7 widths with no overflow or console errors (385 checks). E2E test selectors updated for the new labels but not run (they write data; run them only against the isolated test copy).

## Manual test preparation (15/10/2026)
Guide in docs/manual-test/ (README, cleanup plan, test data, step-by-step, financial verification, checklist, findings and questions). Verified backup: backups/ship_erp_before_clean_test_20261015.dump (restored into a throwaway database, all 30 tables matched, then dropped). **UPDATE 15/10/2026: owner confirmed all records were test data and approved clearing the REAL database's business data. Done and verified (see docs/manual-test/00). Fresh backup: backups/ship_erp_before_clear_20261015.dump. Users, Dev Driver login, reference data, pricing and the 5 cashboxes (now 0.00, unnamed) kept. The 73 manual steps have NOT been started; the owner enters everything by hand. Next: owner approves cashbox names, then starts at A1.** The owner enters all test data by hand. The isolated Postgres (port 5433) is running again; stop it with pg_ctl if not needed.

## Arrival and shipment workflow fix (15/10/2026)
Reported by the owner during manual testing. Root causes: (1) Arrival page showed only deliveries plus a 2-item list of unprocessed loads, so a load marked Arrived (empty, or already checked in) disappeared; (2) no create button on Shipments, Create Shipment hidden in a row menu, load page "Add Shipments" only navigated away; (3) hidden bug: currency list needed a finance permission, so Turkey/Lebanon forms said "No currency configured". Fixed: Arrival page with On the Way / Waiting to Check In / Checked In; New Shipment button and how-to; visible Create Shipment on receivings and after saving one; Add Shipments picker on the load; five-step journey strip on Shipping pages; empty loads cannot leave/arrive; arrived loads cannot take shipments; currency list readable by all signed-in users. Tests: new phase-p-arrival-flow (4), phase-n made independent of leftover test data. Your own test records were not changed.

## Admin, record management, themes, offline assessment (15-16/10/2026)
- Only the Admin role manages users, roles, permissions and enable/disable of accounts (backend and screen). Owner no longer has `users:manage`. The last active Admin cannot be disabled or demoted. "Manage users" cannot be granted to anyone but an Admin.
- New rights `records:archive` and `records:delete`, set per role by the Admin in Settings > Users & Access. Enforced on customers, merchants, employees and drivers (archive/restore need the first, delete the second; delete only when there is no history; a driver with a login cannot be deleted). New employee delete + archive/restore screens.
- Light and Dark themes with a System option, saved per browser, no flash on load, smooth switch. Contrast audit: 0 text elements below WCAG AA in dark, 4 near-misses in light. Text muted/faint colours were darkened for AA.
- docs/OFFLINE_ASSESSMENT.md: assessment and recommendation only. No sync code changed. Waiting for approval.
- Home now shows counts for Customers, Active Shipments, Active Loads and Ready for Delivery.
- Tests (isolated database): phase-q (11) permissions and records; full suite green before the last small UI edits. Responsive checks: 385 per theme, 0 overflow, 0 browser errors.

## Business features, phase 1-2 (16/10/2026)
Audit and approval list: docs/BUSINESS_FEATURES_AUDIT.md.
- Done: Admin can choose a customer number when creating a customer (code keeps the prefix format, e.g. C-200); automatic numbering skips taken numbers; imports too; existing codes never change. A "Created" date (DD/MM/YYYY) in the lists of customers, merchants, employees, drivers, shipments, loads, receivings, deliveries, expenses and on the detail pages. Descriptions optional for expenses, extra charges, advances, shipments (backend and screens); reasons that protect money or access stay required. Admin/records rights now cover shipments (archive/restore/delete) and loads (new safe delete: only empty loads without expenses or arrival; audit entry written).
- Tests (isolated DB): phase-r customer codes (4), phase-s optional notes (3), phase-q extended (12).
- Waiting for approval: goods funding + commission (C1), invoice allocation and saved copies, Unloading/Ready steps and status update of already checked-in loads, expense categories list.

## Approved features: Phase A, expense categories (16/10/2026)
- Admin/Owner manage expense categories in Settings > Expense Categories: add, rename, switch off. The 12 original categories are kept as "Built in" rows; every old expense keeps its category and amount. Switched-off categories disappear from new expense forms only. Custom categories are stored as OTHER in reports, so existing totals and the driver-cost logic are unchanged.
- Database: additive migration 20261016120000_expense_categories (new table + one empty column on expenses). Real database backed up first (backups/ship_erp_before_expense_categories_20261016.dump), migration applied, record counts identical before and after (5 expenses, 4 customers, 4 shipments, 5 loads, 12 ledger entries).
- Tests (isolated DB): phase-t-expense-categories (6). Typecheck (app + server) clean.
- Next: Phase B (Unloading and Ready for Delivery), C (goods funding + commission), D (invoices).

## Approved features: Phase B, Unloading and Ready for Delivery (16/10/2026)
- New load steps Arrived → Unloading → Ready for Delivery → Closed with timestamps. Arrived-time charging and delivery creation unchanged. Drivers cannot be assigned or start delivery until the load is Ready for Delivery (backend rule, clear message). Unloading only after check-in. Lebanon side (arrival:write) runs the new steps. Arrival page Checked In tab has Start Unloading / Mark Ready for Delivery; load page buttons and stepper updated; Home warning for checked-in loads not yet Ready.
- No existing load changed. Three real loads need manual confirmation: SEA-0001, AIR-0002, AIR-0003 (see docs/LOAD_STAGES_REPORT.md). Real DB backed up first (backups/ship_erp_before_unloading_ready_20261016.dump); migration additive; counts unchanged.
- Tests (isolated DB): phase-u (5); five older tests updated to move the load to Ready for Delivery before assigning drivers. Full server suite 241 passed. Note: run isolated-DB tests with 127.0.0.1 (not localhost) or new connections are slow on this PC.

## Approved features: Phase C, goods funding and commission (16/10/2026)
- Confirm goods payment now supports partial funding: "Amount we fund (F)"; the rest is paid by the customer to the merchant directly and is never posted. Customer owes F + commission; we owe the merchant F; cash paid to the merchant (up to F) moves the cashbox and reduces the merchant payable. Posted once per receiving (existing guard). No double counting.
- Commission = percentage of F only. Standard % set by the Admin in Settings > Pricing (starts at 1%, can be 0). Staff use the standard; only Admin/Owner can use another % for one receiving. Earned when the funding is posted (new ledger type COMMISSION), shown as its own line "Commission Earned (Income)" in the profit report, separate from "Shipping Collected" (cash). Profit = shipping collected + commission earned − expenses. Home Profit tile follows the same rule.
- Worked example verified by test: goods 2,000, customer paid 1,000 direct, we fund 1,000 at 1% → customer owes 1,010, merchant payable 1,000, income 10.
- Older confirmed receivings behave as before (whole value funded, no commission); none of the 5 real receivings has been confirmed yet. Real DB backed up (backups/ship_erp_before_goods_funding_20261016.dump), migration additive, counts unchanged.
- Tests (isolated DB): phase-v-goods-funding (5). docs/FINANCIAL_DEFINITIONS.md updated.

## Approved features: Phase D, customer invoices (16/10/2026)
- People > Customer > Invoices tab (Admin by default; Admin can grant "Create customer invoices" / "See, download and print saved customer invoices" to others). New Invoice drawer: pick shipments, Check Invoice (nothing saved), Save Invoice.
- Content: customer, code, phone, invoice number and date, shipments with parcels, weight (one decimal, e.g. 8.0 kg), Air/Sea, rate, goods type, shipping, delivery fee, discount; goods bought in Turkey (value, paid by customer, paid by us, commission, owed); totals; payments; remaining to collect.
- Saved copy: invoices table stores the exact snapshot; a database rule blocks any edit or delete, so reprints are identical. Saving posts no money. Idempotent save (retry gives the same invoice).
- PDFs from the saved copy: branded Download PDF and plain black-and-white Print copy (both checked visually).
- Payments: RECORDED (driver collections on the shipment) vs ESTIMATED (account payments spread oldest receiving first, display only, labelled). Ledger untouched.
- Real DB backed up (backups/ship_erp_before_invoices_20261016.dump); migration additive; counts unchanged. Tests (isolated DB): phase-w-invoices (7), invoiceMath unit tests (6). docs/INVOICES.md.
- Note: Owner does not get invoice rights by default (Admin only, as specified); the Admin can grant them.

## Final verification (16/10/2026)
- Server suite on isolated DB: 35 files, 259 tests passed. App and server typecheck clean. Lint: 0 errors. Browser checks on the isolated copy: Settings (expense categories, commission), invoices (list, PDF download, new invoice, save), Arrival (Start Unloading, Ready for Delivery), funding form, no console errors, no horizontal overflow at 390px on 5 pages.
- Incident: one browser check run briefly used the REAL database (launcher quoting mistake) and created one test expense category there. It was removed the same minute (12 categories, 5 expenses, as before); its audit-log line remains. Process fixed (see launcher scripts, DB check before any browser write).

## Owner decisions applied (17/10/2026)
- Owner and Admin can both create, view, download and print customer invoices; only Admin manages users and permissions. The three arrived loads (SEA-0001, AIR-0002, AIR-0003) were NOT changed; the owner confirms their stages by hand. No more offline work for now. The audit line from the accidental test action is kept. Manual guide (docs/manual-test) rewritten to match the app: commission and goods funding numbers, load stages (E2a, E2b), expense categories (A9), invoices (Part K, 84 steps). None of the owner's own test records were touched.

## Production remediation, Phase 1: financial concurrency and idempotency (17/10/2026)
- Fixed the two audit bugs (both reproduced first, then fixed, with regression tests that fail on the old code and pass on the new): simultaneous collections on one delivery, and simultaneous goods confirmations. Method: one transaction per posting, the business record is locked first (`SELECT … FOR UPDATE`) and re-read after the lock, accounts locked in ascending id order, deadlock retry, parallel same-key requests return the first result. New module `server/src/services/finance/concurrency.ts`.
- Applied to every money-writing path: collections, payments, charges, expenses, advances and repayments, transfers, settlements, driver hand overs and driver cash legs, goods confirmation, driver earning on Delivered (posted once), arrival check-in, load status, assign and bulk assign, shipment-from-receiving, invoice issue. Audit rows are now written inside the same transaction as the money (`writeAudit` accepts the transaction).
- Database safety net (migration `20261017100000_financial_safety_constraints`): one shipping charge, one goods charge, one commission and one collection posting per event and account (partial unique indexes); CHECK rules (no negative or two-sided ledger entries, collected never above due, positive collection/expense/transfer amounts, commission not negative). Existing rows only validated, never changed.
- Clear answers instead of 500 errors: duplicate/conflict 409, vanished record 422, database rule 422.
- Front end: an identical change that is already on its way is not sent twice (double click).
- Test safety: `globalSetup` refuses every write-based test run unless the live connection is the isolated test database (name ending `_test`, port 5433); `scripts/reset-isolated-test-db.ps1` recreates it; `scripts/rehearse-migration.ps1` rehearses migrations on a restored copy of a real backup.
- Real database: backed up (backups/ship_erp_before_phase1_20261017.dump), rehearsed on a restored copy (all balances and counts identical), then migrated. No real record was changed by the tests.
- Tests: new phase-x1 (13). Full server suite on the isolated DB: 272 passed.
- Remaining risk: idempotency still relies on state guards and unique indexes rather than a generic idempotency-key table (judged sufficient: every money path is now at-most-once at the database level).

## Production remediation, Phase 2: permissions, authentication, dependencies, secrets (18/10/2026)
- 2a (commit b82f41c): Admin-first permission model (Owner has an explicit list, cannot grant itself rights, new permissions are not inherited), route table with a generated negative authorization test (phase-x2), driver dispatch fixes, server-side sessions (idle 60 min, max 8 h), lockout, password policy (old shared password refused), forced password change, Admin reset/unlock/sign-out-everywhere, auth audit with IP, httpOnly cookie auth with Origin check, safe environment checks.
- 2b (commit d01bbfd): all dependency vulnerabilities fixed (JWT library, Fastify, test runner, uuid, Prisma CLI chain); `npm audit` reports 0 in both packages.
- 2c: secret hygiene. Credentials moved out of the repo; seed refuses any database not named *_test or *_dev and takes its password from SEED_PASSWORD; test accounts use a test-only password; `scripts/scan-secrets.mjs` + pre-commit hook (`npm run hooks:install`) + `npm run scan:secrets`; `docs/GIT_HISTORY_EXPOSURE.md` (13 commits hold the old dev password, 3 the old dev DB password, no remote, real secrets never committed; verified `git bundle` backup made; history NOT rewritten); `scripts/rotate-credentials.ps1` prepared and NOT run (needs the owner's approval); `docs/PERMISSION_MATRIX.md` generated from the route table (154 routes, 50 permissions).
- Verification: full server suite on the isolated DB 313 passed / 3 skipped (38 files); app and server typecheck clean; lint 0 errors (old warnings only); build OK; secret scan clean. Real passwords were not changed. Not yet done: a browser walk-through of the new sign-in/change-password screens (planned in the Phase 6 Playwright run).

## Production remediation, Phase 3: reversals, money limits, cash control (18/10/2026)
- Audited reversals (D-1): collections, customer/merchant payments, expenses, transfers, hand overs, goods funding (with commission and cash paid), advances, repayments, driver payouts and cash movements. One transaction, original untouched, cancelling entries linked to it, written reason, `finance:reverse` right (Admin by default, Owner only if granted). One reversal per original (database unique key), no reversal of a reversal, refused with a clear message when later money depends on it (account would leave its normal range). Reports net them out (shipping collected, commission), reversed collections and expenses are shown but never counted.
- Hard limits (D-2): a cashbox never goes below zero (locked check, same for concurrent requests, no Admin/Owner bypass); a merchant is never paid more than we owe; a customer overpays only as confirmed credit written on the entry; strict amount parsing on server and screen (no rounding, no "1,5", 1,000,000,000.00 typing guard); Admin-set approval limit per currency (nothing set by default, never skips the cash check, audited).
- Cash control (D-3): opening balance (once per cashbox), owner/company injections and owner withdrawals (never income or expense), cash counts with explanation and approval (counter cannot approve own difference unless Admin), history, duplicate protection; read-only Data checks (negative cash, wrong-side balances, customer credit, delivery vs collections, collections without ledger, reversal not cancelling, goods flags vs postings, currency mix, waiting counts, old driver cash).
- New permissions: `finance:reverse`, `finance:approve`, `cash:write` (Admin default, grantable), `cash:count` (Admin, Owner, Finance). Permission matrix regenerated (165 routes, 54 permissions).
- Screens: Reverse with a reason (payments received, expenses, Payment History lines, Cash), Cash page (money in/out, counts, approvals), Data checks, Settings → Approval Limits, credit confirmation in the payment form. Checked in a browser on the isolated copy (including 390px width).
- Migration `20261018100000_reversals_cash_control`: additive (new tables and columns, empty for existing rows).
- Tests (isolated DB): new phase-y1 limits (8), phase-y2 reversals (12), phase-y3 cash control (9). Full suite 342 passed, 3 skipped (41 files). Existing tests that pay cash out now fund the cashbox first (`testFunding.ts`).
- Decisions needing you (not invented): paying a merchant ahead (advance process), reversing shipping charges/additional fees, reversing a goods choice where nothing was posted, and the size of any approval limit.

## Production remediation, Phase 4: delivery states, invoice void, goods value, weights (18/10/2026)
- Delivery states (D-5): Delayed, Rescheduled, Cancelled, Returned with reasons, new day for Rescheduled, valid-move table, driver may only Delay their own job, dispatch rights for the rest, Assigned/Out/Delayed/Rescheduled always have a driver (database rule), no automatic money change, nothing collectable on Cancelled/Returned, lists and KPIs adjusted, driver phone cards and Deliveries screen updated.
- Invoice void (D-4): void record (reason, who, when) with the invoice and its saved copy untouched (database triggers), VOID mark on both PDFs with the replacement number, replacement linked once, shipments freed, `invoices:void` right (Admin by default, grantable).
- Goods value (D-7): above zero or explicit "No goods value" (flag + CHECK rule on receivings and shipments, screens, API); negative refused; the two real zero-value receivings (RCV-0004, RCV-0006) and their shipments kept unchanged and only flagged; nothing to confirm for "No goods value". Customer list export button follows the export right.
- Weights (D-9): strict parsing (0.001 to 1,000,000 kg, 3 decimals, never rounded), database rule weight > 0, exact decimal totals (were floating point in 6 places and cut to 2 decimals in 2), screen preview uses exact arithmetic identical to the server, invoice shows the billed weight (8.46, not 8.5). Billing formula documented in docs/BILLING_FORMULA.md; one difference (rates with more than 2 decimals are rounded to 2) waits for your decision and is pinned by a test.
- Also fixed: expenses that were reversed are no longer counted in load profit (missed in Phase 3).
- Tests (isolated DB): phase-z1 (11), phase-z2 (10), phase-z3 (5), screen-rules-match-server (53); full suite passes. Existing e2e specs that save a receiving without a goods value need the new field (done in the Phase 6 e2e update).

## Production remediation, Phase 5: validation, searchable pickers, audit viewer, field matrix (18/10/2026)
- Shared input rules (`server/src/utils/inputRules.ts`, mirrored in `src/lib/inputRules.ts`, same inputs run through both by `screen-rules-match-server.test.ts`): names and text with length limits, phone (6–15 digits), email, real calendar dates in a window (2020 to tomorrow; planning dates up to 400 days ahead), amounts (≤ 2 decimals, ≤ 1,000,000,000), rates (≤ 4 decimals), whole numbers in ranges, weights. Applied to every route that takes text, phone, date or amount (customers, merchants, drivers, employees, receivings, shipments, loads, deliveries, expenses and money screens, settings, users). Server messages now reach the person (the form no longer says only "Please check the form").
- No 500 from bad input: the error handler turns broken JSON, wrong-type filters, bad ids and unparsable numbers into 4xx; a fuzz test sends garbage in every field to every route and fails on any server error (~165 routes).
- Database rules repeat the input rules (migration `20261018220000_input_rule_constraints`: counts above zero, charge and fees never negative, capacity, credit limit, due days, rates, earnings) — added only after checking existing rows; discount larger than the charge is refused.
- Searchable pickers: merchants, loads and accounts are looked up by typing (20 at a time, "type to find the rest"); drivers and employees are loaded in full (the server caps one page at 100 and the screens used to ask for 200–500, silently losing records). Fixed: the settlements list could miss drivers behind customers' balances; the add-shipments list lost its total weight when searching; the expense cashbox list ignored the chosen currency; expense and other "today" dates could be a day off near midnight.
- Audit viewer (Settings → Audit log, `GET /api/audit`): filters by record, person, kind, dates; Admin sees everything including security events and IP; others with the audit right see business events only; secrets removed from every record.
- Screens: dates in new forms use DD/MM/YYYY; tick boxes in drawers were stretched to full width (fixed); pickers only appear for lists the person may read.
- `docs/FIELD_MATRIX.md` (generated): every form with the rule on the screen, in the API and in the database, every report, and every stored field.
- Tests (isolated DB): phase-v1 fuzz (2), phase-v2 input rules (8), phase-v3 audit viewer (5), more cases in screen-rules-match-server (88 now). Full suite passes.

## Production remediation, Phase 6: automated testing on the isolated stack (18/10/2026)
- Browser tests can no longer touch the real application: they run only on the isolated stack (screens 5175, API 3002, test database 5433), `scripts/start-isolated-stack.ps1` starts it, and `e2e/globalSetup.ts` refuses a real address (5173/3001), a database that is not `*_test` on 5433, or a password the test database does not accept. The specs no longer have any fallback to the real API.
- Browser specs were updated to the current screens (Home heading, People menu, New Customer page, Customer Pays Us, goods value / "No goods value", text weight fields, cookie sign-in) and made reliable (waits for searched rows, API-only routes so the dev server's own files are not blocked).
- New browser spec `responsive-a11y`: every main screen at phone, tablet and desktop width has no sideways scrolling, no server error, a heading and a title, and every button, link and field has a name; found and fixed unnamed tick boxes (shipments, deliveries, Lebanon arrival lists) and the goods value field on New Shipment.
- Real bug found and fixed: after a customer was saved while offline (waiting in the queue), the unsent draft stayed behind and came back as "Draft restored", inviting a duplicate customer. The draft is now cleared when the customer is saved or queued.
- New server test `phase-p2-performance` (5,000 extra customers on the isolated database: lists and searches answer within 1.5 s, a search returns one page only).
- CI (`.github/workflows/ci.yml`): database renamed `ship_erp_test` (the seed refuses any other name), secret scan and lint steps, and a separate `e2e` job on its own throw-away database. README e2e instructions rewritten.
- Results (isolated database): server 49 files, 473 passed, 3 skipped; browser 18 passed, 4 skipped (3 known gaps below + the opt-in visual capture); build and type check clean; read-only data checks on the test database: all invariant checks OK (the two warnings are unapproved cash-count differences created by the cash-control tests).
- Known gaps found by the browser tests, NOT changed because they need an owner decision (docs/PRODUCTION_DECISIONS.md, Q-1 and Q-2): offline work is erased when someone signs in again after the sign-in expired; a customer that is only waiting offline cannot be chosen in "Receive goods". Three tests are marked `fixme` for them.
- Deployment: the only app code changes are the draft fix and tick-box names (screens only, no database change, no migration).

## Production remediation, Phase 7: staging preparation, local files only (18/10/2026)
- Nothing was deployed or bought: no hosting account, server, domain, payment, public address or real-data transfer. Docker is not installed on this computer, so the images were not built here (CI job `supply-chain` builds them; first real build is on the staging server).
- Prepared: `deploy/Dockerfile.api`, `deploy/Dockerfile.web`, `deploy/Caddyfile` (HTTPS, shared gate, `/ready` open for the monitor, noindex, security headers), `docker-compose.staging.yml` (database with no published port; only 80 and 443 open), `deploy/staging.env.example` (placeholders only), `.dockerignore`.
- `prisma/seed-staging.ts`: reference data + one test account per role with a new random 20-character password (printed once, stored nowhere, forced change at first sign in); never deletes; refuses unless `APP_ENV=staging` and the database name contains "staging". Rehearsed on a throw-away database; the compiled server in staging mode rejected the development credentials and refused three bad settings.
- Server build repaired: `npm run build:server` never produced a `dist` (it ran the references-only root config), so CI's build step was a no-op. It now compiles `server/dist` and the compiled server starts.
- STAGING banner (orange strip + label on every page, including sign-in), driven by `/health` `environment`; browser-tested.
- Operations scripts in `scripts/staging/`: `backup.sh` (dump, list-check, 7 days, optional encrypted offsite copy), `restore-drill.sh` (restore into a scratch database, compare counts, run data checks, drop), `check-uptime.sh` (alert + disk), `nightly-checks.sh`. Rehearsed on the isolated Postgres.
- CI: `supply-chain` job (npm audit high, compose validation, image builds). `npm audit --omit=dev`: 0 vulnerabilities in screens and server.
- Docs: `STAGING_DEPLOYMENT_PLAN.md` section 0 (what is prepared and how each piece was proven or not), new `STAGING_TESTER_GUIDE.md` (rules, known gaps, bug-report template, daily check, end of week).
- Tests: `phase-s7-staging-config` (6: compose settings pass the boot guards, no published db port, only 80/443, no secrets in files, proxy order); browser `staging-banner` (2). Totals: server 50 files, 479 passed, 3 skipped; browser 20 passed, 4 skipped.
- Blocked on you (not started): host and account (D-8), web address, gate password, alert recipients, go/no-go. Provable only on the real server: certificate, gate, headers, external port scan, uptime alert, first restore drill there.

## Production remediation, Phase 8: final audit and report (18/10/2026)
- `docs/FINAL_PRODUCTION_READINESS_REPORT.md`: original score 53, new evidence-based score **75 / 100 (conditionally ready)**, status of every audit finding, financial and security verification, permission matrix summary, full test results, database integrity, field and workflow coverage, staging readiness, production readiness, outstanding decisions, exact steps required from the owner, GO / NO-GO.
- Follow-up status added to `PRODUCTION_READINESS_AUDIT.md` (original kept unchanged), `PRODUCTION_REMEDIATION_PLAN.md`, `PRODUCTION_DECISIONS.md` (status of D-1 to D-9) and `STAGING_DEPLOYMENT_PLAN.md` (gate status).
- Fresh read-only check of the real database: 10 of 10 data checks OK; 6 of 8 real accounts still use the old development password (counts only, nothing printed or written); real settings still development mode.
- Verdict: GO for a secure staging test on the software side (staging itself does not exist yet and waits for your answers); NO-GO for real production today.

## Staging deployment preparation: Cloudflare Pages + Render + Supabase (18/10/2026)
- GitHub: the clean single-commit snapshot was pushed to the private repository (commit 30bf6e1); the original 44-commit history stays only on the owner's computer with a verified backup.
- Staging gate: the API itself refuses every `/api` request until the shared gate password is entered (Argon2 hash in `STAGING_GATE_PASSWORD_HASH`, signed HttpOnly Secure SameSite=Strict cookie, 8 attempts per minute); staging refuses to start without the hash. The screens show a gate page first.
- Cloudflare Pages: `functions/` forwards `/api`, `/health`, `/ready` to Render so cookies stay first-party; `public/_headers` (security headers, noindex), `_redirects`, `_routes.json`, `wrangler.toml`. Vercel files removed.
- Staging database tools: `prisma/seed-staging.ts` (reference data and test accounts), `prisma/seed-staging-demo.ts` (sample business data built through the real services: customers, merchants, drivers, employees, receivings, goods funding and commission, shipments, air and sea loads, arrivals, deliveries, collections, hand over, payments, transfer, advances, expenses, a reversal, invoices, a cash count), `prisma/reset-staging.ts`, `scripts/staging/setup-database.mjs`, `make-gate-hash.mjs`, `backup-staging.mjs`, `restore-staging-check.mjs`. All refuse anything that is not the confirmed staging database. Rehearsed on a throw-away database: demo data passes all 10 data checks; backup, restore into a scratch database (36 tables, row counts equal) and reset (built-in expense categories kept) work.
- Tests: server 51 files, 488 passed, 3 skipped; browser 21 passed, 4 skipped (staging gate screen and banner included); type check, builds and the clean-clone Render-style build pass.

## Staging deployment, final (19/10/2026)
- Live staging on Cloudflare Pages + Render + Supabase (Tokyo), private GitHub repository, security gate enforced by the API, six new accounts, clean demo data after an approved reset. Details and results: docs/STAGING_DEPLOYMENT_REPORT.md. GO for the one-week client trial; NO-GO for real production.
