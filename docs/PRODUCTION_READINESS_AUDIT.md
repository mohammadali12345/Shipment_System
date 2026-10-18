# Production readiness audit

Audit date: 17/10/2026. Scope: the whole application at commit `ccd1cd2` (frontend `src/`, backend `server/src/`, `prisma/`, `docs/`, tests, scripts, configuration).
This is an **audit only**. No code, configuration, financial rule or business record was changed. Nothing was deployed or pushed.

> **Follow-up, 18/10/2026.** This document is the original audit and is kept unchanged below. After the eight remediation phases the new evidence-based score is **75 / 100 (CONDITIONALLY READY)** against **53 / 100**. The status of every finding (fixed, prepared, open), the test evidence and the GO / NO-GO are in `docs/FINAL_PRODUCTION_READINESS_REPORT.md`. Summary: every critical and high finding is fixed and tested except C-1 (the six real accounts still use the old password; rotation is prepared and waits for your approval), C-5 and H-10/H-11 (prepared, not deployed), and the open items M-8 and M-13.

## How this audit was done (and how to read it)

| Label | Meaning |
|---|---|
| **VERIFIED** | I observed it by running something: an automated test, a probe against the **isolated** test database (port 5433, database `ship_erp_test`), a build, or a read-only query on the real database. |
| **CODE-VERIFIED** | I read the exact code and the behaviour follows from it, but I did not run it. |
| **POTENTIAL RISK** | Plausible from the design, not proven. Not counted as a bug. |
| **DECISION** | A business rule or policy only the owner can decide. |
| **NOT VERIFIED** | I did not or could not check it. |

What I did:
- Read the schema, ledger and finance services, all 148 API routes, the permission model, auth, configuration and the frontend forms for the main flows.
- Re-ran the full server suite on the isolated database, typecheck (app and server), lint, the production front-end build, and `npm audit` (root and server).
- Wrote **throwaway** probes (deleted afterwards) that ran only against the isolated database: concurrency races, invalid and extreme field values, driver and cross-role permission probes.
- Ran a 168-view browser sweep (28 pages × 3 widths × light/dark) on an isolated copy of the app, after proving that copy used the test database.
- Ran a **read-only** integrity scan on the real database (a read-only transaction; no writes).
- No write-based test was run against the real database. One probe left a deliberately inconsistent delivery in the *isolated* database; I repaired it so the test suite is green again.

What I did **not** do is listed in section 10 (NOT VERIFIED). In particular: I did not inspect every field of every form one by one (section 4 explains the sample and what remains), did not load-test, and did not run the Playwright end-to-end specs (they write data).

---

## 1. Executive summary

The core accounting design is good. Money lives in a ledger of immutable-by-convention entries; customer, merchant, cashbox, driver and employee balances are kept apart; goods money is never income; commission and invoices are modelled carefully; per-request permission checks come from the database; passwords use Argon2; the real database passes every integrity check I ran (section 5.1). The test suite is substantial (259 passing tests).

The application is **not ready to publish today**. The blockers are not about missing screens. They are:

1. **Six of the eight real accounts, including Owner and Admin, still use the documented development password**, and a file in the project root lists it (C-1).
2. **Two money operations can be double-posted when submitted twice at the same moment** (collections and goods confirmation). I reproduced both (C-3, C-4).
3. **A driver can assign deliveries to drivers** through the API (H-1).
4. **A critical vulnerability in the JWT library** and several high ones in the server dependencies (C-2).
5. **There is no production configuration or deployment path** (HTTPS, process management, graceful shutdown, backups, monitoring) and the real `.env` is in development mode (C-5).
6. **A wrong payment, collection or expense can never be corrected** (no void, reversal or edit anywhere) (H-2). This is a policy decision for you.
7. The API accepts **negative or zero weights and goods values**, and several bad inputs return a 500 error instead of a clear message (H-3).

None of these requires changing financial policy except H-2 and H-4 (decisions). Everything else is engineering work that I estimate in the plan in section 15.

**Overall readiness: 53 / 100. Recommendation: NOT READY** (becomes CONDITIONALLY READY once Phase 1 of the plan is done and re-tested).

---

## 2. Readiness score and criteria

| Area | Weight | Score | Why |
|---|---|---|---|
| Financial integrity | 25 | 15 | Strong ledger design and invariants hold on real data and in tests. Deductions: two reproducible races, no correction/reversal path, no cash-floor or merchant-payment cap, no database-level constraints. |
| Security | 20 | 9 | Good per-request authorization, Argon2, helmet, rate limit, audit writes. Deductions: shared dev password on privileged accounts, critical dependency, driver can dispatch, no lockout/self-service password change, no login audit. |
| Database and data integrity | 10 | 6 | Safe cascade rules, unique keys, invoices truly immutable. Deductions: no CHECK constraints, ledger editable at database level, few indexes, no automated backups. |
| Functional completeness and workflows | 15 | 9 | Main flows work end to end and are tested. Deductions: no cancelled/returned/delayed deliveries, no corrections, no cashbox funding or counting, no audit viewer, single currency. |
| Field validation | 10 | 4 | Money endpoints are strict; receiving/shipment/customer inputs are not (negatives accepted, 500 errors, no length or date limits). |
| Infrastructure and operations | 10 | 3 | Health/readiness endpoints and structured logs exist. No deployment config, no graceful shutdown, no monitoring, development mode, HTTPS undefined. |
| UX and responsiveness | 5 | 4 | 168 views clean in light/dark at three widths. Minor accessibility and one data-cap bug. |
| Testing | 5 | 3 | 259 server tests, strong financial coverage. No CI, no concurrency tests, e2e not run, no load test. |
| **Total** | **100** | **53** | |

Rule of thumb used: below 60 = NOT READY; 60-79 = CONDITIONALLY READY; 80+ = READY.

---

## 3. Module-by-module results

Status key: V = verified by test/probe, C = code-verified only, N = not verified.

| Module | What works (evidence) | Problems and gaps |
|---|---|---|
| Home and Dashboard | Role-limited tiles and alerts (V, browser sweep: no errors). Driver sees no finance block (V). | Finance block is chosen by **role**, not permission, so a per-user "deny" does not hide totals (M-1). Figures tie to the ledger (tests) but the Home "Profit" tile now includes commission; make sure staff understand it. |
| Receiving goods (Turkey) | Create, list, detail, packing list (V). Goods payment confirmation posts once in normal use (V). | Negative/zero weight and goods value accepted; bad values give 500 (H-3). Goods currency always USD (known). Weight input in the UI only accepts 0.1 steps although the database keeps 3 decimals (L-4). |
| Shipments | Rate rules, credit limit, approval flow, locks after arrival (V). | Same validation gaps as receiving. Unlimited text lengths. No way to return a shipment to Turkey or mark it lost/damaged (workflow gap, see G). |
| Loads and arrival | Check-in posts charge and creates deliveries once; concurrent double check-in is stopped by a unique constraint (V, probe 3) but the losing request returns a generic 500 (L-5). Empty loads blocked (V). | No "reopen"/correct arrival. Lists capped at 100 rows in pickers (M-2). |
| Unloading and Ready for Delivery | Order enforced; drivers cannot be assigned before Ready (V, tests). | Three real loads still "Arrived" by your decision. A driver can currently assign deliveries only after Ready, but the assign permission itself is too broad (H-1). |
| Deliveries and driver operations | Own-job restrictions on read and collection (V: driver gets 403 on others). | **Driver can assign/bulk-assign unassigned deliveries** (H-1, V). No Cancelled, Returned or Delayed states; no reschedule date (H-6). |
| Customers | Archive/delete rules, credit rules, custom codes (V). | Duplicates only warned in the UI, not enforced; phone/email not format-checked at the API; name length unlimited (M-5). |
| Merchants | Payables tracked; payments move cash (V). | **No cap on payments to a merchant**: 999,999 accepted (V) (H-4). |
| Employees | Advances and pay-backs, caps on pay-back (V). | No salary/payroll link (not required unless you want it). |
| Users and permissions | Admin-only management, last-admin guard, reserved rights (V). Owner/Admin invoice rights (V). | No self-service password change, no lockout, 8-character minimum only (M-3). |
| Cashboxes and transfers | Same-currency transfers, cash direction (V). | Cashboxes can go negative (V: −979,134 after one oversized merchant payment). No funding, opening balance or physical count (known F-02, F-20). |
| Customer payments | Purpose (Shipping/Goods), cash in, idempotent key (V). | Overpayment accepted as credit (V) with no refund path (H-2). |
| Merchant payments and company-funded goods | Funding split and commission correct (V, 5 tests incl. your worked example). | **Double-post race** on confirmation (C-4, V). |
| Commission | 1% default, on funded part only, earned at posting, separate profit line (V). | Cannot be waived or reversed after posting (H-2). |
| Driver collections and handovers | Row lock on driver accounts in handover (CODE-VERIFIED `driverFinance.ts:14`), shortages and keep-back rules (V). | **Collections have no row lock: double collection race** (C-3, V). |
| Expenses | Categories managed in Settings (V). | No edit, void or delete (H-2). Date range unchecked (2099/1900 accepted, V). |
| Invoices and PDFs | Immutable saved copies, two PDFs, estimated vs recorded payments (V, visual check). | No void/credit note; a wrong invoice can only be superseded by a new one (M-6). |
| Reports and summaries | Tie to ledger in tests (phase-k, phase-n, phase-v). | Pickers and some lists cap at 100 (M-2). Performance on large data NOT VERIFIED. |
| Settings and configuration | Expense categories, commission, numbering (V). | Number-sequence edits are unrestricted by role beyond `settings:write`. Setting changes are audited but cannot be browsed (H-5). |
| Audit logs | 63 write points; real DB has 86 rows (V). | **No screen or API to read them**, login/logout/failures not recorded, no IP or user agent stored, audit row is written outside the money transaction (H-5, M-7). |

---

## 4. Field-by-field audit

**Honest coverage statement.** The application has dozens of forms, tables and filters. I audited in depth: Receive Goods, Create Shipment (from receiving and direct), Customer, Expense, Customer/Merchant payment, Goods confirmation, Collection, Invoice, Load. I compared frontend and backend validation for these and probed the backend with bad input. For the remaining forms (merchant, employee, driver, hand over, advances, transfers, settlements, settings, import) I verified only that money endpoints use the strict money parser. **A complete matrix of every field is NOT VERIFIED**; section 15 proposes generating it mechanically from the API schemas.

### 4.1 Verified backend behaviour for invalid input (isolated database)

| Input sent to the API | Result | Verdict |
|---|---|---|
| Receiving weight `abc`, `1e30`, `99999999999` | 500 | Should be 400 with a clear message |
| Receiving weight `-5`, `0`, `0.0004` | **accepted (200)** | Must be rejected |
| Receiving goods value `-100`, `0` | **accepted (200)** | Negative must be rejected; zero is a business decision |
| Receiving goods value `abc`, 99999999999999999999 | 500 | Should be 400 |
| Receiving with a customer id that does not exist | 500 | Should be 404/422 |
| Receiving parcels 2,000,000,000 | accepted | Needs a sensible maximum |
| Receiving or expense date in year 2099 or 1900 | accepted | Needs a sane window |
| Receiving description 200,000 characters | accepted | Needs length limits (request body limit is 1 MB) |
| Expense amount `-10`, `0`, `abc`, `1e3` | 400 | Good |
| Expense amount 99999999999999999999 | 500 | Should be 400 |
| Payment amount `-10`, `0.001` | 400 | Good |
| Payment amount `1,000` | accepted as 1000 | OK; see M-4 for `1,5` |
| Payment method `BITCOIN` (free text) | accepted | Free text field; consider a fixed list |
| Customer: second customer with the same phone | accepted | UI warns, API does not enforce (decision) |
| Customer: phone `abc`, phone `1`, name of spaces, 5,000-character name, invalid email | all accepted | Needs format and length rules |

### 4.2 Field notes (code-verified)

| Form / field | Finding |
|---|---|
| Receive Goods: weight | UI `type=number min=0.1 step=0.1` (`ReceiveGoodsDrawer.tsx:399-409`) blocks valid weights such as 8.25; the database and invoices handle 3 decimals. Decide whether weights are always to 0.1 kg. |
| Receive Goods: goods value default | Defaults to `0` (`ReceiveGoodsDrawer.tsx:62`); a receiving can be saved with no value. Decide if value must be greater than zero. |
| Receive Goods: three legacy goods-payment fields | Still on the form but post nothing; they can mislead staff (known, F-10). |
| Create Shipment / Receiving: `weightKg`, `goodsInvoiceValue`, `goodsValue` | Route schema is only `z.string().min(1)` (`receivings.ts:23-24`, `shipments.ts:30-31`); no numeric format, sign or range check; no check in `receivingService.ts` / `shipmentLoadService.ts` either. |
| Money parsing | Frontend (`moneyInput.ts:6`) and backend (`moneyString.ts:5`) strip commas: `1,5` becomes `15`. Anyone typing a decimal comma gets 10 times too much. |
| Idempotency keys | Frontend creates a **new** key for every API call (`client.ts:131`, `accounts.ts:83-95`), so a double click is only prevented by the button being disabled while sending. Goods confirmation has no key at all. |
| Dates | Display is consistently DD/MM/YYYY (sweep and tests). Stored business dates use noon UTC; no range limit (see 4.1). |
| Pickers requesting 200 rows | 13 places ask for `pageSize: 200` (merchants, drivers, loads, employees, customers in several drawers) but the server silently caps at 100 (`pagination.ts:19`). Beyond 100 records the extra ones cannot be chosen. |
| Operational fields for Turkey / Lebanon / drivers | Present: bag number, airport reference, external document, parcels, pieces, weight, area, phone, address, collection method/reference. I did not find a genuinely missing required field. Optional improvements, not requirements: delivery time window, delivery notes for the driver, proof of delivery (photo/signature), customer second phone on the driver screen. |

---

## 5. Financial integrity findings

### 5.1 What I verified is correct
- **Real database scan (read-only)**: no ledger row with a negative amount, both sides or neither; every delivery's collected amount equals the sum of its collections; every collection has its customer credit; no goods charge or shipping charge posted twice; no entry in a currency different from its account; no orphans; sequences consistent. Customer balances 137.50 and 20.00, merchant 1,000.00, Lebanon Cash USD 410.00.
- Tests prove: shipping charge posted once at arrival, goods money posted once in normal use, commission only on the funded part, goods payments never income, driver cash separate until handover, shortages separate, invoices equal ledger figures, estimated allocation never writes to the ledger.

### 5.2 Money categories (as the system treats them today)

| Category | Where it sits | Counted as income? |
|---|---|---|
| **Earned** | Shipping charge posted at arrival (information); commission posted when goods funding is confirmed | Commission earned is income on its own line; shipping is income only when cash is received |
| **Received** | Delivery collections and customer payments marked Shipping (cash basis) | Yes (shipping collected) |
| **Owed to us** | Customer balances (shipping, goods funded + commission), driver advances, employee advances, driver shortages | No |
| **Owed by us** | Merchant payable (only the funded part), driver earnings | No |
| **Held for others** | Cash with drivers, goods payments received from customers (repay what we funded) | No |

### 5.3 Findings

| ID | Severity | Finding | Evidence |
|---|---|---|---|
| **C-3** | Critical | **Two simultaneous collections on one delivery both succeed and corrupt the delivery.** | `server/src/services/finance/ledger.ts:121-206`: the delivery is read, the remaining amount checked, then collection, ledger entries and the delivery total are written with no row lock and no atomic condition. **VERIFIED**: due 100.00, two requests of 80.00 each, both accepted; ledger holds 160.00, delivery says 80.00 (`DEL-0294` in the isolated database; the existing invariant test `seed-invariants` then failed until I repaired that row). Impact: customer balance goes negative incorrectly, cash is counted twice, the delivery shows less than was taken. Fix: lock the delivery row (`SELECT … FOR UPDATE`) or update with a condition inside the transaction; give each form submission one idempotency key. Approval: not needed (technical). |
| **C-4** | Critical | **Two simultaneous goods confirmations post the goods twice.** | `goodsService.ts:24-41` checks `goodsPostedAt` from a plain read, no lock. **VERIFIED**: two parallel confirmations of a 1,000.00 receiving both succeeded and the customer owed 2,000.00 (expected 1,000.00). Impact: customer debt and merchant payable doubled. Fix: lock the receiving row or make the posted flag a conditional update. Approval: no. |
| **H-2** | High | **No way to correct a money mistake.** No void, reversal, edit or delete exists for payments, collections, expenses, handovers, advances, transfers, goods confirmation, commission or invoices. The `ADJUSTMENT` ledger type exists but nothing uses it. | Route list (`finance.ts`, `driverMoney.ts`, `money.ts` expose no PATCH/DELETE for these); `grep` of the schema finds no reversal/refund/void/cancel for money. Impact: a typo is permanent; staff will invent workarounds that distort records. Fix (after you decide the policy): reversing entries with reason, who approved, linked to the original, never deleting. **Approval required (DECISION D-1).** |
| **H-4** | High | **No limits on cash or merchant payments.** A cashbox can go below zero and a merchant can be paid far more than owed. | **VERIFIED**: a 999,999.00 merchant payment was accepted and the cashbox went from 20,865.00 to −979,134.00. Customer overpayment of 5,000.00 against nothing owed was also accepted (becomes credit). Impact: typos and fraud are invisible until reconciliation; no refund path for credits. Fix: warn or block with manager override and reason. **Approval required (D-2).** |
| **H-7** | High | **No cashbox funding or physical count.** Cash cannot be brought into a cashbox, and a cashbox cannot be counted against the system (existing F-02, F-20). TRY and LBP cashboxes can only go negative. | Known design gap; earlier owner questions Q-02, Q-14. **Decision D-3.** |
| M-4 | Medium | `1,5` is read as 15 (decimal-comma users) in money fields. | `moneyInput.ts:6`, `moneyString.ts:5` (CODE-VERIFIED). Fix: reject a comma that is not a thousands separator, or accept only `.` as decimal and say so. |
| M-6 | Medium | Invoices cannot be voided or credited. A wrong invoice stays in the list. | By design (immutable); needs a void/supersede link (decision D-4). |
| M-7 | Medium | Audit rows are written with the root database client, not the transaction (`ledger.ts:256` is inside the transaction but passes `prisma`, not `tx`). An audit row can exist for an operation that rolled back, or be missing if the audit write fails after commit. | CODE-VERIFIED, not reproduced. |
| M-8 | Medium | Reports group the ledger by type and purpose with no index on `type`/`reference` (only `accountId, occurredAt`). | CODE-VERIFIED; matters with large data. |
| L-6 | Low | Rounding: amounts use 2-decimal half-up everywhere; commission = round(F × % / 100, 2). | Consistent and unit-tested; noted for completeness. |
| — | Info | Currency: shipping and goods are USD only; one currency per party account; TRY/LBP exist only for expenses and cashboxes. Profit is per currency, never mixed. | Verified; business decision Q-01 still open. |

Atomicity and idempotency summary: each financial operation runs in one database transaction (VERIFIED: failed requests leave no partial rows). Idempotency keys exist on the database (unique) and are honoured when the client repeats the same key, but the frontend generates a new key per call (H-8 below), and two operations (goods confirmation, arrival check-in) rely on state flags (race on goods confirmation; arrival check-in is protected by a unique constraint, VERIFIED).

---

## 6. Security findings

| ID | Severity | Finding | Evidence / location | Impact | Fix | Approval |
|---|---|---|---|---|---|---|
| **C-1** | Critical | **Six of eight real accounts (Owner, Admin, Finance, Turkey, Lebanon, Driver) still use the documented development password.** The seed script sets it for all (`prisma/seed.ts:81`) and an untracked file `HI.txt` in the project root lists it. | **VERIFIED** with a read-only check of the real database (answers only yes/no per account, no password shown). `HI.txt` is not in `.gitignore`. | Anyone who has seen the documentation can sign in as Owner or Admin. | New strong password per person, delete `HI.txt`, add it to `.gitignore`, add a force-change or self-service change screen. | **Yes**: you earlier required that existing passwords stay unchanged. |
| **C-2** | Critical | **Vulnerable server dependencies**: `@fastify/jwt` via `fast-jwt` (critical: accepts unknown `crit` header extensions; incomplete fix for an earlier CVE), `fastify` (high: DoS), `prisma`/`@prisma/config`/`deepmerge-ts` (high), `brace-expansion`, `fast-uri` (high), `exceljs`/`uuid` (moderate). The front-end dependencies have 0 vulnerabilities. | `npm audit --omit=dev` in `server/` (VERIFIED, 10 findings: 2 critical, 6 high, 2 moderate; fixes available). | Authentication library and the web server are exposed to known attacks. | Upgrade, re-run the full suite. | No |
| **H-1** | High | **A driver can assign deliveries to drivers.** The assign and bulk-assign routes only require `deliveries:write`, and the Driver role has it. | `routes/deliveries.ts:38, 66` and `auth/permissions.ts:228`. **VERIFIED**: a driver assigned an unassigned delivery to another driver and bulk-assigned one to himself (both 200). The credit and pay-before-release rules still apply, and he cannot take another driver's job or read/collect on another driver's delivery (403, verified). | A driver can steer jobs (and their earnings) to himself or others. | Require a dispatch permission for assignment and block the Driver role; limit status changes for drivers to their own jobs. | No |
| **H-5** | High | **Audit trail cannot be used.** `audit:read` exists but there is no route or screen to read audit logs; sign-ins, failed sign-ins and sign-outs are not recorded; IP and user agent are never stored (63 write points, none pass them). | `middleware/auth.ts:121`, `routes/auth.ts` (no audit), route listing. Real database has 86 audit rows. | You cannot investigate who did what, or detect password guessing. | Add an Admin/Owner audit screen with filters; record logins and failures; store IP and user agent. | No |
| M-3 | Medium | No account lockout, no self-service password change, password rule is only 8 characters, JWT is stateless for 8 hours and logout does not revoke the bearer token. | `routes/auth.ts`, `routes/users.ts:43,68`, `userService.ts` (CODE-VERIFIED). | Weak passwords and stolen tokens remain valid. | Change-password screen, complexity or length 12, short-lived tokens with server-side revocation list. | No |
| M-1 | Medium | Dashboard finance block is decided by role, not permission. | `services/analytics/dashboardService.ts:134` (CODE-VERIFIED). | A per-user denial of finance does not hide totals on Home. | Use the resolved permission. | No |
| M-9 | Medium | Rate limiting is per IP (200 requests/minute, 10 sign-ins/minute in production) and `trustProxy` is not set. Behind a reverse proxy every user shares one IP. | `app.ts:186-190`, `routes/auth.ts:15-21`. POTENTIAL RISK: not load tested. | A busy office could hit the limit, or an attacker behind the proxy affects everyone. | Set `trustProxy`; per-user plus per-IP limits. | No |
| M-10 | Medium | Production-only checks exist but the real `.env` is `NODE_ENV=development`, `COOKIE_SECURE` unset, `CORS_ORIGIN=http://127.0.0.1:5173` (the JWT secret is 50 characters, good). | `config/env.ts`, `.env` (VERIFIED values by reading, secret not shown). | Cookies would be sent over plain HTTP; CORS is a localhost origin. | Production `.env` set during deployment. | No |
| L-7 | Low | Token is kept in `sessionStorage` (cleared on tab close). No `innerHTML` or `dangerouslySetInnerHTML` sinks found in `src/`. The offline cache lists only an allow-list of non-financial data and is cleared on logout (VERIFIED in code `queryPersist.tsx`, `sessionReset.ts`). | | Low XSS exposure. | Keep as is; consider httpOnly-cookie-only auth later. | No |
| L-8 | Low | Turkey staff can export the customer list (`GET /exports/customers` returns 200). | Probe (VERIFIED). | May be intended. | Confirm the intent. | Yes (decision) |
| — | Good | Per-request permission lookup from the database (a disabled user is cut off immediately), Admin-only user management, `users:manage` reserved, helmet enabled, CORS restricted, error handler hides internals (500 shows a generic message), request logs redact authorization and cookies. Unauthorized probes: Turkey, Lebanon, Finance, Owner and Driver got 403 on all forbidden actions I tried (payments, money overview, company profit, users, settings, goods confirmation, invoices). | Probes and 148-route sweep: only login is public; 11 routes need sign-in only and filter inside (cashboxes, search, dashboard, currencies, commission, expense categories, own profile). | | | |
| — | Info | SQL injection: the ORM is used everywhere; the few raw queries use tagged parameters. `$queryRawUnsafe` is used in `accountBalance.ts:67-71`; I did not trace its inputs (NOT VERIFIED). | | | | |

---

## 7. Workflow and business-logic issues

Each scenario was traced through code and, where marked V, through automated tests.

| Scenario | Result |
|---|---|
| A. Receive → shipment → load → arrival → unloading → ready → driver → delivery → payment → handover | **V** (e2e-all-phases, phase-p, phase-u, phase-m). Statuses move forward only; charges and deliveries once; driver blocked before Ready; handover moves cash. Gap: no cancellation or return at any stage. |
| B. Customer pays merchant directly | **V**: nothing posted; shown on the invoice as "paid by you". |
| C. Company pays merchant fully | **V**: customer owes funded + commission, merchant owed funded, cash out when paid. Race on confirmation (C-4). |
| D. Company funds part | **V** (phase-v). Worked example reproduces (1,010 owed; income 10). |
| E. Commission on funded part | **V**. Standard rate Admin-only; per-receiving change Admin/Owner only. No waiver or reversal after posting (H-2). |
| F. Partial payments and balances | **V**. Collections cannot exceed what is left (except under the race C-3). Account payments are not tied to a delivery (known F-04); invoices show them as "Estimated". |
| G. Failed, delayed, cancelled, returned deliveries | **Failed** is supported (reason required, reassign) **V**. **Delayed, cancelled and returned are not supported** (the delivery status list has only Ready, Assigned, Out for Delivery, Delivered, Failed). Money already collected on a failed delivery has no refund path (H-2). **Decision D-5.** |
| H. Driver collects and hands over | **V**: cash held until handover, partial handover, shortage with reason, keep-back with permission. Collection race C-3. |
| I. Employee advances and settlements | **V**: advance and pay-back with caps; "settlements" only record a count and never move money. No payroll deduction (not requested). |
| J. Expenses and cashbox reconciliation | Expenses post cash out when paid from a cashbox **V**. There is no cashbox count or funding (H-7) and no expense correction (H-2). |
| K. Invoices: generate, save, download, print | **V** (phase-w, visual check). Saved copy immutable at database level. |

Other issues:
- **M-2 (Medium)**: pickers request 200 rows but the server caps at 100 (see 4.2); after 100 merchants, loads, drivers or employees some cannot be chosen. Fix: server-side search in pickers.
- **H-8 (High)**: the double-submit protection depends on disabled buttons; the idempotency key is created per call (see 4.2). Combined with C-3 and C-4 this matters.
- **H-6 (High, decision)**: delivery lifecycle lacks Cancelled/Returned/Delayed and a retry date (see G).
- **M-11 (Medium)**: three real loads remain "Arrived" and the shipments of those loads are already Ready for Delivery; this is your documented decision, noted so it is not forgotten.
- **L-5 (Low)**: losing a double check-in returns a generic 500 instead of "already checked in".

---

## 8. Database and infrastructure findings

### 8.1 Database
- **Good**: 31 models, 16 migrations, additive; foreign keys restrict deletes (the only cascades are driver-area links and import rows); unique keys on numbers and idempotency keys; invoices cannot be updated or deleted (trigger, VERIFIED); no orphaned rows (VERIFIED on real data); records are archived rather than removed when they have history.
- **M-12 (Medium)**: no `CHECK` constraints anywhere (VERIFIED: none in the migrations). The database itself would accept a negative ledger amount, an entry with both debit and credit, or a negative weight. Add checks (amount ≥ 0, debit XOR credit).
- **M-13 (Medium)**: ledger entries are normal rows that anyone with database access can change or delete; only invoices have a protection trigger. Consider the same trigger for `ledger_entries`, `collections`, `audit_logs`.
- **M-8 (Medium)**: indexes are thin for reporting (`ledger_entries` only has `accountId, occurredAt`; none on `type`, `reference_id`, `occurred_at` alone; `expenses` only on `loadId, expenseDate`).
- **H-11 (High)**: **backup and restore**: `scripts/backup-db.sh` is manual; backups are written next to the application (`backups/`, git-ignored, good) with no schedule, no copy off the machine, and a restore has been rehearsed once (15/10, throwaway database) but is not documented as a procedure. For production you need scheduled dumps, offsite storage, retention, and a tested restore runbook.
- **Migration safety**: every migration this month was applied to a backup-first real database with counts compared; `prisma migrate deploy` is the right production command. `prisma generate` cannot run while the backend is running on Windows (operational note).
- **Historical references**: invoices store a snapshot (VERIFIED), goods and commission fields are stored on the receiving, deliveries store address and phone snapshots. Customer names are snapshotted on shipments. Archiving a customer keeps all history (VERIFIED in tests).

### 8.2 Infrastructure and operations
| ID | Severity | Finding |
|---|---|---|
| **C-5** | Critical | **No deployment definition.** There is no Dockerfile, process manager, reverse-proxy or HTTPS configuration; `docker-compose.yml` is a development database only (a fixed development database password, port 5432 published). The production front-end build works (VERIFIED: `npm run build` succeeded) but nothing serves it or the API together. The server listens on 127.0.0.1 only (good behind a proxy). |
| H-9 | High | **No graceful shutdown**: `index.ts` has no SIGTERM/SIGINT handling, so in-flight money transactions may be cut when the process is restarted. |
| H-10 | High | **No monitoring or alerting.** Logs go to standard output (pino, JSON, with request ids). `/health` and `/ready` exist (VERIFIED). Nothing watches them, rotates logs, or alerts on errors or on backup failure. |
| M-14 | Medium | Server production build (`npm run build` in `server/`) runs `prisma generate` and so was **not run** while the backend was live. I verified a full server **typecheck** instead (clean). NOT VERIFIED: the compiled `dist/` start. |
| M-15 | Medium | **Concurrency and capacity are unknown.** The two races above show multi-user safety is incomplete; no load or soak test exists. NOT VERIFIED. |
| L-9 | Low | No CI pipeline in the repository: nothing runs the suite on every change. |
| L-10 | Low | `HI.txt` (credentials) sits in the project root, untracked and not ignored. |

---

## 9. UX and responsiveness findings

**VERIFIED**: 28 pages × 3 widths (desktop 1366, tablet 768, phone 390) × light and dark = **168 page views**: zero horizontal overflow, zero console errors, zero failed API calls, the chosen theme applied every time, no blank pages or error text. A driver at 390px lands on "My deliveries" with no overflow; typed addresses for pages a driver may not open show a clear "Access denied" page. Earlier sessions also checked contrast (0 text below WCAG AA in dark) and 385 responsive checks per theme.

| ID | Severity | Finding |
|---|---|---|
| M-2 | Medium | Picker lists silently stop at 100 records (see section 7). |
| L-1 | Low | Accessibility indicators: on `/deliveries` 12 and on `/customers` and `/turkey-receiving` 3 form controls have no accessible label (likely row checkboxes); 78 small tap targets (under 32 px) on `/customers`, 24 on `/deliveries`. Buttons, images and the page language are fine. A full axe/screen-reader review is NOT VERIFIED. |
| L-2 | Low | 117 lint warnings (React hook dependency and effect warnings); 0 errors. The production bundle warns about large chunks. |
| L-3 | Low | The driver page has no heading element (h1) and two h1s appear on `/deliveries` for office users. |
| L-4 | Low | Weight field only accepts 0.1 steps (see 4.2). |
| — | Info | Not reviewed: the actual printed output of every page (browser print), the PDF layout beyond one invoice, and a screen reader. NOT VERIFIED. |

Confusing steps that could cause mistakes: the three old goods-payment fields on Receive Goods (post nothing); the "Estimated" payment concept on invoices (explained on the invoice, but staff need training); the Arrival page needs two extra clicks (Start Unloading, Mark Ready) before a driver can be assigned (the error message is clear).

---

## 10. Test results and unverified areas

### 10.1 Results (all on the isolated database unless stated)
| Check | Result |
|---|---|
| Server tests | 35 files; 259 passed, 3 skipped, 0 failed (after repairing the one row my race probe corrupted in the isolated database; before the repair one invariant test failed, which itself confirms C-3) |
| Typecheck app (`tsc -b`) and server (`tsc --noEmit`) | Clean |
| Production front-end build | Succeeded (PWA generated; chunk-size warning) |
| Lint | 0 errors, 117 warnings |
| `npm audit` (production dependencies) | Root: 0 vulnerabilities. Server: 10 (2 critical, 6 high, 2 moderate) |
| Real-database integrity scan (read-only) | All 17 checks clean |
| Browser sweep | 168 views clean |
| Probes | 3 race probes (2 confirmed bugs, 1 safe), invalid-input probe, driver/role probe |

### 10.2 Missing test coverage
- No concurrency tests for collections, goods confirmation, payments, handovers, transfers.
- No test that the API rejects negative/zero weights or goods values, or that bad input gives 4xx instead of 500.
- No test for the driver being unable to assign deliveries.
- No automated check that reports equal ledger totals after unusual sequences (reversals do not exist yet).
- No performance or load test; no CI.
- Frontend: no component or unit tests for forms; the Playwright specs exist (`e2e/`) but were **not run** here because they create data.

### 10.3 NOT VERIFIED (explicit list)
Every individual field of every form; the `$queryRawUnsafe` inputs in `accountBalance.ts`; the import centre (upload parsing of untrusted Excel/CSV files and the vulnerable `exceljs`/`uuid` path); printing from the browser; PDFs other than the invoice; screen-reader accessibility; the compiled server `dist/` start; behaviour behind a reverse proxy and over HTTPS; performance with large data; Playwright specs; the Home/dashboard numbers beyond what the tests cover; email or notification features (none found).

---

## 11. Critical blockers before publishing

| ID | Blocker | Needs your approval? |
|---|---|---|
| C-1 | Replace the shared development password on every account; delete `HI.txt`; add it to `.gitignore` | Yes |
| C-2 | Upgrade vulnerable server dependencies (`@fastify/jwt`, `fastify`, `prisma`, others) and re-test | No |
| C-3 | Make collections safe against simultaneous submission | No |
| C-4 | Make goods confirmation safe against simultaneous submission | No |
| C-5 | Define and test a production deployment (HTTPS, process manager, production `.env`, database host, graceful shutdown) | No (hosting choice is yours) |
| H-1 | Stop drivers from assigning deliveries | No |
| H-11 (backup) | Scheduled, offsite, restore-tested backups | No |
| H-2 | Decide how mistakes are corrected (void/reversal policy) before real money is entered | **Yes** |

## 12. High-priority fixes
- **H-1** driver assignment authorization (verified).
- **H-3** reject negative/zero weight, negative goods value, malformed numbers (400 not 500), dates out of range, maximum text lengths, valid phone/email. File: `routes/receivings.ts:13-38`, `routes/shipments.ts:19-45`, `routes/customers.ts`, services. No approval, except zero goods value (decision).
- **H-5** audit viewer and login audit (+ IP/user agent).
- **H-8** one idempotency key per user action (generate when the form opens), and one for goods confirmation.
- **H-9** graceful shutdown; **H-10** monitoring and alerting.
- **H-4** cash floor and merchant-payment cap (decision D-2).
- **H-6** delivery cancelled/returned/delayed (decision D-5).
- **H-7** cashbox funding and counting (decision D-3).

## 13. Medium and low improvements
Medium: M-1 dashboard permission; M-2 pickers over 100; M-3 password change/lockout/revocation; M-4 decimal-comma money input; M-5 customer duplicate and format rules; M-6 invoice void/supersede; M-7 audit inside the transaction; M-8 indexes; M-9 `trustProxy` and per-user rate limits; M-10 production env; M-11 the three arrived loads; M-12 CHECK constraints; M-13 ledger/audit protection triggers; M-14 verify compiled server start; M-15 load/soak test.
Low: L-1 accessibility labels and tap targets; L-2 lint warnings; L-3 headings; L-4 weight step; L-5 friendlier double-check-in error; L-6 note on rounding; L-7 token storage; L-8 customer export intent; L-9 CI; L-10 remove `HI.txt`.

## 14. Business decisions requiring your approval

| # | Decision | My recommendation |
|---|---|---|
| D-1 | How are money mistakes corrected? | Reversing entries with reason and approver, never deleting; only Admin/Owner. Include commission waiver and invoice void in the same design. |
| D-2 | Cash below zero and merchant overpayment: warn or block? | Warn the user, require a reason and manager approval to continue; never silent. |
| D-3 | How does cash enter a cashbox, and how is a cashbox counted? | "Add money to cashbox" with reason and a daily count against the system (earlier Q-02, Q-14). |
| D-4 | Invoice void or credit note? | Void with reason, link to the replacing invoice, keep the original visible. |
| D-5 | Delivery states: cancelled, returned, delayed, rescheduled, and what happens to collected money? | Add Returned (money refund as a reversal) and Delayed with a new date. |
| D-6 | Passwords: who sets the new passwords and should staff change their own? | Admin sets temporary passwords; staff must change at first login (needs your approval because of your earlier rule). |
| D-7 | Zero goods value on a receiving, and customer export by Turkey staff | Require a value above zero unless a "no value" box is ticked; confirm the export intent. |
| D-8 | Hosting: where will it run (own server, cloud), who administers it, who gets alerts? | Needed before C-5 can be finished. |
| D-9 | Weights: always one decimal, or allow finer? | Keep the database at 3 decimals, show 1 decimal on invoices, allow 0.01 input. |

## 15. Phased remediation plan (nothing started; waiting for your approval)

| Phase | Content | Exit test |
|---|---|---|
| **1. Safety (blockers)** | C-2 dependency upgrade; C-3 and C-4 locking plus concurrency tests; H-1 dispatch permission; input validation (negatives, 500→400, ranges, lengths); one idempotency key per action; C-1 passwords after approval (D-6) | New concurrency and permission tests; full suite green; re-run the probes in this audit; real-database scan clean |
| **2. Accountability** | Audit viewer, login/failed login audit with IP and user agent; audit inside transactions; self-service password change and lockout; CHECK constraints and protection triggers (after backup and a dry run on a restored copy) | Tests for each; manual review of the audit screen |
| **3. Production setup** | Deployment definition (HTTPS, reverse proxy, process manager, production `.env`), graceful shutdown, `trustProxy`, backups (schedule, offsite, restore runbook, rehearsed), monitoring and alerts, CI | A rehearsal: fresh server, restore a backup, run migrations, smoke test, kill the process during a request |
| **4. Business policy features** (after D-1 to D-5) | Reversals/voids, cash warnings, cashbox funding and count, delivery return/cancel/delay | Financial-invariant tests including reversals; updated manual guide |
| **5. Polish and scale** | Picker search over 100 rows, indexes, accessibility labels and tap targets, lint warnings, load test, full field matrix generated from the API schemas | Load test results; axe report; field matrix reviewed |

## 16. Final recommendation

**NOT READY** for publishing with real money and real staff. The accounting model is sound and the data is clean, but shared passwords, two reproducible double-posting races, driver dispatch rights, vulnerable dependencies, no production setup, and no way to correct mistakes must be resolved first. With Phase 1 and the backup/deployment parts of Phase 3 done and re-tested, the system becomes **CONDITIONALLY READY** for a supervised pilot (a few trusted users, daily reconciliation). Full READY needs the decisions in section 14 and Phases 2 and 4.

I made no changes to the application. I will wait for your approval of the plan and of the decisions in section 14 before implementing anything.
