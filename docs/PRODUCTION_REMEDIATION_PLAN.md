# Production remediation plan

Prepared 17/10/2026. Input: `docs/PRODUCTION_READINESS_AUDIT.md` (kept unchanged). Companion documents: `docs/PRODUCTION_DECISIONS.md` (the nine decisions D-1 to D-9) and `docs/STAGING_DEPLOYMENT_PLAN.md`.

**This is a plan only.** No code, schema, data or password has been changed. Where something needs a business decision it points to D-x and is **not** treated as approved.

> **Status, 18/10/2026: the plan was approved and implemented in eight ordered phases** (Phase 1 financial concurrency; 2 permissions, sign-in, dependencies, secrets; 3 reversals, limits, cash control; 4 delivery states, invoice void, goods value, weights; 5 validation, pickers, audit viewer, field matrix; 6 automated testing; 7 staging preparation; 8 final audit). The roadmap in section 7 below is the original plan and is kept unchanged; the numbering of the approved implementation differs slightly. What was done, how each piece was proven and what remains is in `PROGRESS.md` (one entry per phase) and `docs/FINAL_PRODUCTION_READINESS_REPORT.md`.
>
> Acceptance of the original roadmap, honestly: Phase 1, 2 (except rotating real passwords, waiting for approval), 3 and 4 **met and tested**. Phase 5a/5b **partly met**: guards, shutdown, images, compose, proxy, backup scripts, restore drill (rehearsed locally), CI definition, accessibility and performance tests exist; **not met yet**: a clean-machine container build and smoke test (no Docker on the development computer), a green CI run (no remote repository), the restore drill and uptime alert on a real server.

Labels: **CONFIRMED** = reproduced by a test, probe or read-only query. **CODE-VERIFIED** = read in the code, not run. **POTENTIAL RISK** = plausible, not proven. **NOT VERIFIED** = not examined. IDs (C-, H-, M-, L-) are the original audit IDs. **N-1** is new, found while preparing this plan.

---

## 0. Evidence added while preparing this plan

| Check | Result |
|---|---|
| Git history scan (29 commits, no remote configured, so nothing was ever pushed) | `.env` was **never committed**. The real `JWT_SECRET` and the real database password appear in **0 commits** (exact-string search, counts only). The **development password the shared development password is committed** in 11 commits and about 30 tracked files (`README.md`, `prisma/seed.ts`, the e2e specs and server tests). The development database password the development database password is committed in `docker-compose.yml` and `.env.example`. `HI.txt` (credential list) is untracked and not ignored. |
| New probe, isolated database | **N-1 CONFIRMED**: any user holding `deliveries:write` (including a Driver) can set a delivery to **Assigned with no driver** through `PATCH /api/deliveries/:id/status`. The status becomes Assigned and `driverId` stays empty (200). Setting it straight to Out for Delivery is refused (422). Drivers cannot edit earnings (403, code-verified at `routes/deliveries.ts:80`). |
| Reading the code | The server hard-codes `host: '127.0.0.1'` (`server/src/index.ts:7`); a container or platform cannot reach it without a code change (needed for staging, see Phase 5a). |

---

## 1. Review of every finding

Severity here is the audit's. "Decision" points to `PRODUCTION_DECISIONS.md`. "Safe test" is how the fix can be tested without touching real data: always the isolated database (`ship_erp_test`, port 5433) or a restored copy of a backup, never `ship_erp`.

### 1.1 Financial integrity

| ID | Status | What is wrong | Why it happens | Severity | Daily-business impact | Technical solution | Decision? | Safe test |
|---|---|---|---|---|---|---|---|---|
| C-3 | **CONFIRMED** | Two simultaneous collections on one delivery both succeed; the ledger holds 160 while the delivery says 80 and the due amount is 100. | `recordCollection` (`server/src/services/finance/ledger.ts:121-206`) reads the delivery, checks "remaining", then writes, with no row lock and no atomic condition. | Critical | A double tap on a phone, two tablets, a retry, or a slow connection can take the same money twice. Customer balance goes negative wrongly; cash is overstated; the delivery looks half paid. | Lock the delivery row (`SELECT … FOR UPDATE`) inside the transaction, compute from the locked row, update with `amount_collected = amount_collected + :amount`; add a database `CHECK (amount_collected >= 0 AND amount_collected <= amount_due)`; one idempotency key per user action (H-8). See Part 4. | No | Parallel test: 10 simultaneous collections; assert accepted total ≤ due, ledger sum = collections sum = delivery total; repeat 200 times to flush out deadlocks. |
| C-4 | **CONFIRMED** | Two simultaneous goods confirmations on one receiving both post; customer owed 2,000 instead of 1,000. | `confirmGoodsPayment` (`goodsService.ts:24-41`) checks `goodsPostedAt` from a plain read. | Critical | Customer debt and merchant payable doubled; commission doubled. | Lock the receiving row first and re-check inside the lock; add a **unique partial index** so a second `GOODS_CHARGE`/`COMMISSION` for the same receiving and account cannot exist. | No | Parallel confirm test (exactly one success, others `GOODS_ALREADY_POSTED`); migration check on a restored copy proving the index builds. |
| H-8 | CODE-VERIFIED | Idempotency key is created per API call, not per user action; goods confirmation has none. | `src/api/client.ts:131`, `src/api/accounts.ts:83-95`, `receivings.ts:75-87`. | High | Protection against double submit depends only on a disabled button. | Create the key when the form/dialog opens and send it with every retry; add a small `idempotency_keys` table for operations without a natural unique value. | No | Playwright double-click test; API replay test (same key, same body returns the first result; same key, different body is refused). |
| H-2 | **CONFIRMED** (absence) | No void, reversal or edit exists for any money record. | By design so far. | High | A typo is permanent; staff invent workarounds. | Audited reversals (Part 4.9). | **D-1** | Property tests: apply random operations then reversals; every balance returns to what it would have been without the original. |
| H-4 | **CONFIRMED** | A cashbox can go to −979,134; a merchant can be paid 999,999 against nothing owed; a customer can overpay by 5,000 with no refund path. | No balance or ceiling check in `recordPayment` (`financeService.ts`) or any cash-out path. | High | Silent errors or fraud; cash figures meaningless. | Server-side checks under a cashbox row lock with an approved-exception path (Part 4.6). | **D-2** (limits), **D-3** (funding) | Boundary tests at balance, balance + 0.01, with and without approval. |
| H-7 | **CONFIRMED** (absence) | Cash cannot be put into a cashbox or counted. | Not built (earlier F-02, F-20). | High | The cash floor cannot work; differences invisible. | Opening balance, injection, withdrawal, count and approved adjustment (Part 4.7). | **D-3** | Ledger-invariant tests; count against system scenarios. |
| M-4 | CODE-VERIFIED | `1,5` is read as 15. | Both parsers strip every comma (`moneyInput.ts:6`, `moneyString.ts:5`). | Medium | 10× overcharge by a decimal-comma typist. | Accept a comma only as a thousands separator when it is followed by exactly three digits; otherwise reject with a clear message. | No | Table-driven parser test (`1,000`, `1,5`, `1.000,50`, `1 000`). |
| M-6 | CODE-VERIFIED | Invoices cannot be voided. | Immutable by design. | Medium | A wrong invoice stays valid-looking. | Void table + VOID watermark (`invoice_voids`; the invoices table stays untouched). | **D-4** | Void/replace test; reprint shows VOID. |
| M-7 | CODE-VERIFIED | Audit rows are written outside the money transaction. | `writeAudit(prisma, …)` used inside `$transaction` callbacks (63 call sites). | Medium | An audit row can exist for an action that rolled back, or be missing. | Pass `tx` into `writeAudit`; add a lint rule/test that forbids the root client inside a transaction. | No | Failure-injection test (throw after the ledger insert; assert neither ledger nor audit persisted). |
| M-8 | CODE-VERIFIED | Few indexes for reports. | Only `(account_id, occurred_at)` on the ledger. | Medium | Slower reports as data grows. | Add indexes after measuring (Phase 4/5). | No | `EXPLAIN` before/after on a seeded large copy. |
| L-6 | Info | Rounding is 2-decimal half-up everywhere. | n/a | Low | None. | Document and keep; add a property test for commission rounding. | No | Property test. |

### 1.2 Authentication, permissions, security

| ID | Status | What is wrong | Why | Severity | Impact | Solution | Decision? | Safe test |
|---|---|---|---|---|---|---|---|---|
| C-1 | **CONFIRMED** | 6 of 8 real accounts (Owner and Admin included) use the documented development password; `HI.txt` lists it; the seed script sets it. | `prisma/seed.ts:81`; accounts created from the seed. | Critical | Anyone who saw the documentation can sign in as Owner or Admin. | Part 5.1. | **D-6** | Check on a restored copy that no hash verifies against the retired password; a secret-scan in CI. |
| C-2 | **CONFIRMED** | Server dependencies have 2 critical, 6 high, 2 moderate vulnerabilities (`@fastify/jwt`→`fast-jwt`, `fastify`, `prisma`/`@prisma/config`/`deepmerge-ts`, `brace-expansion`, `fast-uri`, `exceljs`/`uuid`). | Outdated versions. | Critical | The authentication library and the web server are exposed to published attacks. | Part 5.5. | No | Full suite and all audit probes after the upgrade; `npm audit` clean (or each remaining item written up). |
| H-1 | **CONFIRMED** | A driver can assign and bulk-assign deliveries. | Assign routes need only `deliveries:write`, which Driver holds (`routes/deliveries.ts:38,66`; `auth/permissions.ts:228`). | High | A driver can steer jobs and earnings. | New permission `deliveries:assign`; Driver excluded. | No | Authorization matrix test (Part 5.4). |
| **N-1** | **CONFIRMED** (new) | A delivery can be set to **Assigned with no driver** by anyone with `deliveries:write`, including a Driver. | `updateDeliveryStatus` (`deliveryService.ts`) accepts `ASSIGNED` without requiring or setting a driver. | High | Orphan "Assigned" deliveries disappear from the unassigned list and nobody owns them. | Remove `ASSIGNED` from the generic status endpoint (assignment only via assign-driver); add `CHECK ((delivery_status IN ('ASSIGNED','OUT_FOR_DELIVERY')) = (driver_id IS NOT NULL))` after cleaning any bad rows. | No | Probe repeated for every role; constraint test. |
| H-5 | CODE-VERIFIED | No way to read audit logs; sign-ins and failures are not recorded; no IP or user agent. | `audit:read` has no route; `routes/auth.ts` writes no audit. | High | Cannot investigate; cannot detect password guessing. | Part 5.8. | No | Tests per event; viewer permission tests. |
| M-3 | CODE-VERIFIED | No lockout, no self-service password change, 8-character minimum, logout does not revoke the token. | `routes/auth.ts`, `routes/users.ts:43,68`. | Medium | Weak passwords; stolen tokens stay valid. | Part 5.2. | **D-6** | Lockout and revocation tests. |
| M-1 | CODE-VERIFIED | Dashboard finance block is chosen by role, not permission. | `services/analytics/dashboardService.ts:134`. | Medium | A per-user denial of finance does not hide totals. | Use the resolved permission list. | No | Matrix test. |
| M-9 | POTENTIAL RISK | Rate limits are per IP and `trustProxy` is not set; behind a proxy everyone shares one limit. | `app.ts:186-190`. | Medium | Office staff could lock each other out, or one attacker share the limit. | `trustProxy` for the known proxy only; per-user plus per-IP limits. | No | Test behind the staging proxy with simulated `X-Forwarded-For`. |
| M-10 | CONFIRMED (values) | Real `.env` is development mode (`NODE_ENV=development`, `COOKIE_SECURE` unset, localhost CORS). | Local setup. | Medium | Must not be used online. | Separate per-environment configuration (Part 5.6). | No | Boot test with production values and bad values (must refuse to start). |
| L-7 | Info | Token in `sessionStorage`; no HTML injection sinks found. | n/a | Low | Low. | Move to httpOnly cookie when served from one domain (Part 5.2). | No | Playwright check. |
| L-8 | CONFIRMED | Turkey staff can export the customer list. | `exports:read` role right. | Low | Privacy exposure if unintended. | Restrict or keep. | **D-7** | Matrix test. |
| L-10 | CONFIRMED | `HI.txt` lists credentials in the project root, not git-ignored. | n/a | Low | One careless `git add` publishes it. | Delete, ignore, secret-scan. | No (but credentials rotate via D-6) | Pre-commit scan. |

### 1.3 Validation, workflow, data

| ID | Status | What is wrong | Why | Severity | Impact | Solution | Decision? | Safe test |
|---|---|---|---|---|---|---|---|---|
| H-3 | **CONFIRMED** | Negative or zero weight and goods value accepted; malformed numbers return 500; dates in 2099/1900 accepted; no text length limits; phone and email formats unchecked; non-existent customer id returns 500. | Route schemas are `z.string().min(1)` (`receivings.ts:23-24`, `shipments.ts:30-31`); services do no sign check. | High | Corrupt shipments and charges; confusing 500 errors; oversized text. | A shared validation library (money, weight, parcels, date window, text length, phone, email, ids) used by every route; map ORM "not found" to 404. | Zero goods value → **D-7** (negatives and malformed input are policy-free) | The same invalid-input probe table from the audit as an automated test; plus a schema-driven fuzz that fails on any 500. |
| H-6 | **CONFIRMED** (absence) | No Cancelled, Returned or Delayed delivery states. | Not built. | High | Real cases are handled outside the system. | Part 4/Phase 3. | **D-5** | State-machine tests. |
| M-2 | CODE-VERIFIED | Pickers ask for 200 rows but the server caps at 100. | `pagination.ts:19` vs 13 UI call sites (`RecordExpenseDrawer.tsx:30-33`, `AssignDriverModal.tsx`, `TransferModal.tsx`, `DeliveriesCollectionsPage.tsx`, `ExpensesPage.tsx`, `LebanonArrivalPage.tsx`, `TurkeyReceivingPage.tsx`). | Medium (grows with data) | Beyond 100 merchants, loads, drivers or employees, records cannot be selected. | Searchable async picker with server-side search; keep the 100 cap. | No | Seed 150 records of each type; picker must reach the 150th by search. |
| M-5 | CONFIRMED | Duplicate phones accepted by the API (UI warns); phone/email/name not format-checked. | No API rule. | Medium | Duplicate customers; bad contact data. | Normalised unique-phone check with an explicit "confirm duplicate" flag; format rules. | Partly (what counts as a duplicate) | Contract tests. |
| M-11 | Info | Three real loads remain "Arrived" by your decision. | n/a | Medium | They block drivers until confirmed. | You confirm them by hand. | Already yours | n/a |
| M-12 | CONFIRMED | No `CHECK` constraints in the database. | Prisma does not create them; none added. | Medium | The database would accept impossible rows. | Add checks in Part 4.2 (first `NOT VALID`, then validate). | No | Migration on a restored copy; insert-bad-row tests. |
| M-13 | CODE-VERIFIED | Ledger, collections and audit rows can be edited or deleted by anyone with database access. | Only invoices have a trigger. | Medium | Database-level tampering is not blocked. | Append-only triggers for `ledger_entries`, `collections`, `audit_logs` (allow only the reversal flag table). | No | Update/delete must raise an error. |
| L-5 | CONFIRMED | Losing a double check-in returns a generic 500. | Unique-constraint error not mapped. | Low | Confusing message. | Map to "already checked in". | No | Probe 3 as a test. |

### 1.4 Infrastructure and operations

| ID | Status | What is wrong | Severity | Solution | Decision? | Safe test |
|---|---|---|---|---|---|---|
| C-5 | **CONFIRMED** | No deployment definition (no container, process manager, proxy, HTTPS); the server only listens on `127.0.0.1`; development database compose with a published port. | Critical | Phase 5a: `Dockerfile`s, `docker-compose.staging.yml` with Caddy, `HOST`/`TRUST_PROXY` env, production env template. | **D-8** (where) | Build and run the stack on a clean machine; smoke test; kill and restart. |
| H-9 | CODE-VERIFIED | No graceful shutdown. | High | Handle SIGTERM/SIGINT: stop accepting, wait for in-flight requests, close the database. | No | Kill during a slow request; the request completes or rolls back cleanly. |
| H-10 | CONFIRMED | No monitoring, alerting or log rotation (health and readiness endpoints exist). | High | Uptime monitor on `/ready`, error and backup-failure alerts, log retention. | **D-8** (who is alerted) | Stop the app; alert arrives. |
| H-11 | CONFIRMED | Backups are manual, local only, restore rehearsed once. | High | Nightly dump, offsite copy, retention, written restore runbook, rehearsal. | **D-8** | Restore last night's dump to a blank database; run the integrity checks. |
| M-14 | NOT VERIFIED | The compiled server start (`dist/`) was not run (Prisma generate cannot run while the dev backend holds the engine on Windows). | Medium | Build and start in the container. | No | Container smoke test. |
| M-15 | NOT VERIFIED | Concurrency and capacity unknown. | Medium | Load and soak test (Part 6). | No | k6 or similar against the staging-like stack with seeded data. |
| L-1, L-2, L-3, L-4, L-9 | Low | Accessibility labels and tap targets; 117 lint warnings; headings; weight step (D-9); no CI. | Low | Phase 4/5. | L-4 → **D-9** | axe, lint, CI. |

---

## 2. Classification P0 to P3

**P0 = must fix before ANY internet-accessible deployment with real accounts or business data.** A staging site has real accounts (people) and is on the internet, so every P0 applies to staging too. Staging uses synthetic business data only, but it must not weaken security or financial safety, so the financial-safety fixes are also P0. **P1 = before real business operations. P2 = can follow launch if you accept the risk in writing. P3 = optional.**

| Class | Items | Why |
|---|---|---|
| **P0** | C-1 (unique credentials, retire the shared password everywhere, delete `HI.txt`, remove the password from seed, README, e2e; secret scanning) | Anyone with the documentation can become Owner/Admin. |
| | C-2 (dependency upgrades) | The authentication library and web server have published exploits; internet exposure makes them reachable. |
| | C-3, C-4, H-8 (row locks, unique indexes, one key per action) | Money can be doubled by a double tap; a one-week owner test on phones and laptops will hit this. |
| | H-1, N-1 (dispatch rights, no "Assigned without driver") | Authorization bypass reachable by any logged-in driver. |
| | H-3, only the money-safety part: reject negative and zero weight, negative goods value, malformed numbers (400 not 500), amounts beyond the database range | Corrupt financial inputs; testers will try odd values. |
| | M-3 lockout and self-service password change; M-9 `trustProxy` and rate limits; M-10 production configuration; sign-in and failed-sign-in audit (part of H-5) | Brute force and shared-IP lockout are the first things attackers and shared proxies cause; testers must be able to change their own passwords. |
| | C-5 minimum: container build, HTTPS, `HOST`/`TRUST_PROXY`, production env, secrets outside the repo, CORS exact origin, separate database that cannot be the local one; M-14 compiled start verified; L-10 | There is no way to deploy safely without it. |
| **P1** | H-2, D-1 reversals; H-4, H-7, D-2, D-3 limits and cash controls; H-6, D-5 delivery states (or an explicit written risk acceptance); H-5 audit viewer; H-3 remaining validation (lengths, dates, phone/email, D-7); M-1; M-2 pickers; M-4 decimal comma; M-5 duplicates; M-12 CHECK constraints; H-9 graceful shutdown; H-10 monitoring; H-11 backups and tested restore; M-7 audit in transaction; token revocation and session list; two-step sign in for Owner/Admin (if D-6 says yes); L-8 (D-7); full field and workflow verification (Part 6); import hardening | Real money and real customers depend on them; none is needed for a throwaway staging week, but most should be visible to the owner in staging if possible. |
| **P2** | M-6 invoice void (D-4) if no customer invoice is sent before it is built; M-8 indexes (after measuring); M-13 append-only triggers; M-15 load/soak (small office); L-1 accessibility fixes; L-5; L-7 cookie-only auth; L-9 CI (recommended earlier) | Valuable, with low immediate risk. |
| **P3** | L-2 lint warnings; L-3 headings; L-4 weight step (D-9); L-6 rounding note; optional improvements (delivery time windows, photo or signature proof, payroll link, hash-chained audit log) | Polish. |

**The staging gate** (what must be true before the owner is given access): all P0 items done and re-tested, a separate staging database, test data only, and the staging checklist in `STAGING_DEPLOYMENT_PLAN.md` passed. If you want to put **real business records** into staging, that also requires the P1 financial and backup items, or your explicit written risk acceptance.

---

## 3. Policy-neutral work versus work needing your approval

**Safe to build without changing any business policy** (technical safety; behaviour that was already intended): C-2, C-3, C-4, H-8, H-1, N-1, H-3 (negatives, malformed input, ranges, 400/404 instead of 500), M-1, M-2, M-4, M-7, M-9, M-10, M-12 (CHECK constraints that only encode existing rules), H-9, H-10, H-11 (technical part), M-14, L-5, sign-in audit and audit viewer, lockout and change-password mechanics (the mechanics, not the settings), container and proxy setup, CI.

**Requires your explicit approval first:** D-1 (reversals), D-2 (limits and approvers), D-3 (cashbox funding, counts, treatment of differences), D-4 (invoice void), D-5 (delivery states and money), D-6 (passwords; also the lockout numbers and two-step sign in), D-7 (zero value; export), D-8 (hosting, administrator, alerts, budget), D-9 (weights; billing on exact or rounded weight), rotating the real local passwords, rewriting Git history before any first push, and loading any real business record into staging.

---

## 4. Financial integrity remediation design

General principles for every fix: additive migrations only; existing rows never rewritten; new columns nullable; new rules apply from deployment; each migration is first run on a **restored copy of a real backup** and checked with the audit's 17 integrity queries (turned into a reusable check, see 4.11); before and after totals of Money Overview, profit report and every customer, merchant and cashbox balance must be identical.

### 4.1 Locking and isolation strategy
- Keep PostgreSQL `READ COMMITTED` with **explicit row locks** (`SELECT … FOR UPDATE`) inside the existing interactive transactions. Reason: it is simple, already used for driver accounts (`driverFinance.ts:14`), and avoids the retry logic that `SERIALIZABLE` needs.
- **Lock order** (to avoid deadlocks): business record (delivery or receiving) → customer or merchant account → cashbox or driver account. Every posting function follows it.
- Interactive transactions get explicit `maxWait` and `timeout`; locks are held only for the posting.

### 4.2 Database constraints (all added `NOT VALID`, checked on a restored copy, then validated)
- `ledger_entries`: `CHECK (debit >= 0 AND credit >= 0)`; `CHECK ((debit > 0 AND credit = 0) OR (credit > 0 AND debit = 0))` (the real data already satisfies this: audit query 2).
- `deliveries`: `CHECK (amount_collected >= 0 AND amount_collected <= amount_due)`; `CHECK ((delivery_status IN ('ASSIGNED','OUT_FOR_DELIVERY')) = (driver_id IS NOT NULL))`, after listing and resolving any existing violations (read-only check on the real database today: 0 deliveries Assigned or Out for Delivery without a driver, 0 Ready with a driver; to be re-checked at migration time).
- `receivings` and `shipments`: `CHECK (weight_kg > 0)`, `CHECK (goods_invoice_value >= 0)` (read-only check today: 0 receivings with weight at or below zero, 0 with a negative value; **2 real receivings have a goods value of exactly zero**, so a stricter "above zero" rule would need D-7 and a decision about those two records), parcels/pieces within sensible maximums.
- Unique partial indexes (duplicate-check query first): `ledger_entries (account_id, reference_id) WHERE type = 'SHIPPING_CHARGE'`; `… WHERE type IN ('GOODS_CHARGE','COMMISSION') AND reference_type = 'RECEIVING'`; `… WHERE type = 'COLLECTION' AND reference_type = 'COLLECTION'`. These make a second posting of the same event impossible even if application code is wrong. Real data satisfies them today (audit queries 5 and 7).
- Append-only triggers (P2) on `ledger_entries`, `collections`, `audit_logs`.

### 4.3 Concurrent customer collections (C-3)
Inside the transaction: lock the delivery row; read `amount_due` and `amount_collected` from the locked row; refuse if the new amount exceeds the remainder; insert the collection and ledger entries; `UPDATE deliveries SET amount_collected = amount_collected + :amount`. The database check from 4.2 is the second line of defence. **Test:** parallel harness (10 and 50 concurrent requests, mixed amounts), repeated 200 times; assertions: no overshoot, ledger sum = collections sum = delivery total, zero deadlocks.

### 4.4 Concurrent goods confirmations (C-4)
Lock the receiving row first; re-check `goods_posted_at` after the lock; post customer charge, commission and merchant payable; set the flag in the same transaction. The unique partial indexes from 4.2 guarantee a second confirmation fails at the database. **Test:** parallel confirms (exactly one 200, the rest 409 `GOODS_ALREADY_POSTED`); full invariant check afterwards.

### 4.5 Duplicate submissions, idempotency, double ledger posting (H-8)
- The front end creates one UUID **when the form or dialog opens** and reuses it for every retry of that action; a new UUID only after success or after the user changes the data.
- The server accepts it as `Idempotency-Key` (and still honours `clientMutationId`). A small `idempotency_keys` table stores `(key, user_id, route, request_hash, status, result_ref, created_at)`. Same key and same body returns the first result; same key and a different body returns 409. Rows expire after a retention period.
- Existing unique columns (`clientMutationId` on collections, ledger entries and others) stay.
- Buttons stay disabled while a request is in flight. **Tests:** Playwright double-click; API replay; kill-and-retry (offline queue replays must not duplicate).

### 4.6 Cashbox overdrafts and merchant payments (policy **D-2**; mechanism is neutral)
- A helper `assertCashAvailable(tx, cashboxAccountId, amount, exception?)` is called by every cash-out path (payment out, transfer out, expense paid from cash, goods paid to the merchant, driver earnings, advances). It locks the cashbox account row, computes the balance and compares.
- If the payment would go below zero it is refused with `CASH_WOULD_GO_NEGATIVE`, unless an exception `{reason, approver}` is supplied by a user with the approval right; the exception is stored in `limit_exceptions` and linked to the ledger entry (so it is visible in a report).
- Merchant payments compare with the merchant's balance in the same way (`MERCHANT_OVERPAYMENT`); an approved excess is labelled "paid in advance to merchant".
- Customer overpayment stays allowed with an explicit "this becomes a credit" confirmation (final rule from D-2).
- Until opening balances exist (D-3), the cash floor is configured in "warn" mode so go-live is not blocked by empty boxes. **Tests:** at balance, balance + 0.01, with and without approval, concurrent payments out of one box (the lock serialises them).

### 4.7 Cashbox funding and reconciliation (policy **D-3**)
New ledger entry types `OPENING_BALANCE`, `CASH_INJECTION`, `CASH_WITHDRAWAL`, `CASH_ADJUSTMENT` (each with mandatory reason, date, user, approver for adjustments). A `cash_counts` table records `(cashbox, counted, system_at_count, difference, counted_by, counted_at, status)`. A difference never moves money by itself; an approved adjustment posts to the account chosen in D-3. None of these entries is income or expense (an approved "cash difference" only if D-3 says so). **Tests:** count equal, short, over; adjustment approval; the Money Overview "cash available" ties to the ledger.

### 4.8 Commission calculation
Unchanged policy (on the funded amount only, earned when funding is confirmed, separate profit line). Fixes: keep the computation server-side and once only (already), store rate and amount on the receiving (already), add `CHECK (commission >= 0 AND commission <= funded)`, and a property test: `commission = round_half_up(F × r / 100, 2)`, customer debit = F + commission, merchant payable = F, and a later change of the standard rate never changes a posted commission. A reversal posts the exact stored commission, never a recomputed one.

### 4.9 Financial reversals (policy **D-1**)
- **Ledger:** add nullable `reverses_entry_id` (unique, so an entry can be reversed once) and a `financial_reversals` table `(id, number REV-0001, original_kind, original_id, reason, requested_by, approved_by, status, created_at)`. A reversal inserts, for each original ledger entry, a **mirror entry** (debit and credit swapped, same account, same currency, same `type` and `appliesTo`) dated on the day of the reversal, linked by `reverses_entry_id`. Nothing is updated or deleted.
- **Reports** must net debits and credits per type (today collections and payments are summed on the credit side only; this changes to `credit − debit`), so a reversed collection lowers "shipping collected" and a reversed commission lowers "commission earned". Historic rows have no mirrors, so past figures do not change.
- **Side effects by record:** collection → recompute the delivery's collected amount and payment status; customer or merchant payment → balances restore; expense → `voided_at/voided_by/void_reason` plus a mirror if it was paid from cash, reports exclude voided expenses; hand over → driver cash held restored; goods confirmation → clears `goods_posted_at` so it can be confirmed again, reverses commission with it; invoice → a separate `invoice_voids` table (the invoices table stays immutable).
- **Dependency rule:** a record with later dependants (for example a collection that was already handed over) cannot be reversed until the dependant is reversed; the screen says which one.
- **Tests:** random sequences of operations and reversals; invariants after each step; reports before and after equal when a record is posted and then reversed.

### 4.10 Partial payments
No policy change. Delivery-level collections stay exact; account-level customer payments stay unallocated; invoices keep the labelled "Estimated" allocation. Add the daily "customer balance equals open shipping plus goods owed minus credits" check (4.11).

### 4.11 Reconciliation
Turn the 17 read-only checks used in the audit into a service and an Owner/Admin "Data checks" screen, run nightly and on demand, with an alert on any failure. Checks: negative or two-sided ledger rows; delivery collected = collections; collection has its customer credit; no duplicate goods or shipping postings; entry currency = account currency; no orphans; cashbox balance = sum of entries; driver cash held = collections − hand overs; reversal pairs net to zero; invoice totals equal their snapshot; unassigned or orphan delivery states. Plus the daily cash count (4.7).

### 4.12 Preserving historical financial accuracy
Existing rows are never updated by migrations; new rules apply to new transactions; old receivings behave as "whole value, no commission" exactly as now; saved invoices stay byte-identical; before and after golden totals are compared on a restored copy of the real backup; the real database is migrated only after that rehearsal and after a fresh backup, as in the earlier phases.

---

## 5. Security remediation design

### 5.1 Replacing shared development passwords (needs **D-6**)
- Every account gets a unique random password (at least 16 characters) generated by a script, shown once to the Admin, never written to a file in the project, chat or repository. "Must change at first sign in" is stored on the user and enforced by the server.
- The seed script `prisma/seed.ts` refuses to run when `NODE_ENV=production` or `APP_ENV` is staging/production; a separate `scripts/seed-staging.ts` creates accounts with random passwords. Tests use a test-only password read from `TEST_PASSWORD` and only on a database whose name contains `test`.
- The local real system keeps working until you approve rotation; until then it must not be exposed to the internet.

### 5.2 Authentication and sessions
- New user fields: `must_change_password`, `failed_login_count`, `locked_until`, `password_changed_at`; a `sessions` table `(id, user_id, created_at, last_seen_at, revoked_at, ip, user_agent)` with the session id in the token; every request checks the session is not revoked (the per-request database lookup already exists).
- Endpoints: change my password, Admin reset password (forces change), sign out everywhere; lockout (numbers from D-6) per account **and** per IP; generic error messages (no account enumeration); constant-time handling.
- Password rules: minimum 12 characters, a common-password block-list, not equal to the email. Argon2 stays.
- Token transport: when the app and API are served from one domain (the staging and production design), use an **httpOnly, Secure, SameSite=Strict** cookie only and remove the `sessionStorage` token; protect state-changing requests with a custom header plus Origin check. Session lifetime: 8 hours absolute with 60 minutes idle (to be confirmed).
- Optional: TOTP two-step sign in for Owner and Admin (P1 if D-6 says yes).

### 5.3 Removing plaintext credentials and preventing commits
- Delete `HI.txt` locally; add `HI.txt`, `*.credentials`, `.env.*` (except `.env.example`), `*.dump`, `tmp/`, `test-results/` to `.gitignore`.
- Remove the shared development password from `README.md`, e2e specs, tests and the seed output; replace by `TEST_PASSWORD`.
- `.env.example` keeps placeholders only (`CHANGE_ME_…`); the dev database compose uses a variable, not a literal password.
- Add a secret scanner (gitleaks) as a pre-commit hook and in CI.

### 5.4 Role-based API permissions
- New permissions: `deliveries:assign` (Lebanon, Owner, Admin), driver work rights limited to own deliveries and these transitions only: start, delivered, failed (with reason); `ASSIGNED` and `READY` can never be set through the generic status endpoint (N-1).
- Dashboard finance block by permission (M-1).
- **Authorization matrix test**: a route registry lists every route with its required permission; a test calls every route as every role and compares with an expected table; a new route without a declared permission fails the build. This replaces one-off probes.

### 5.5 Vulnerable dependencies
Upgrade `fastify`, `@fastify/jwt` (and `fast-jwt`), `@prisma/client`/`prisma` (same major, latest patch), `exceljs`/`uuid`, `brace-expansion`, `fast-uri`, `deepmerge-ts`. After each: full suite, the audit probes, `npm audit --omit=dev` (target 0, or each remainder documented). Commit the lock file; schedule a monthly `npm audit` and enable automated update PRs.

### 5.6 Environment variables and production configuration
- One configuration per environment; secrets come from the host's secret store, not from files in the image or repository.
- Required in staging/production: `NODE_ENV=production`, `APP_ENV` (`staging` or `production`), `DATABASE_URL`, `JWT_SECRET` (random, at least 48 bytes; a **new** value per environment), `CORS_ORIGIN` (exact origin), `COOKIE_SECURE=true`, `TRUST_PROXY`, `HOST`, `LOG_LEVEL=info`.
- Boot guards: refuse to start if the secret is short or a known default, if CORS is missing, or if in staging/production `DATABASE_URL` points to `localhost`/`127.0.0.1` or to a database whose name is not the expected one (this is how staging can never connect to the real local database).
- A visible "STAGING, test data" banner in the UI when `APP_ENV=staging`.

### 5.7 HTTPS, CORS, rate limiting
- HTTPS terminates at the reverse proxy (Caddy with automatic certificates) or at the platform; HTTP redirects to HTTPS; HSTS on (helmet's header verified in a test); cookies `Secure`.
- CORS: same-origin deployment needs no cross-origin access; if the API is on another origin, allow exactly that one with credentials; the development origins only in development.
- Rate limiting: `trustProxy` for the proxy only; global per IP and per user; tight limits on sign in (per account and per IP), exports, imports and PDF generation; 429 with `Retry-After`.

### 5.8 Audit logs
Add actions `LOGIN`, `LOGIN_FAILED`, `LOGOUT`, `PASSWORD_CHANGE`, `PERMISSION_CHANGE`, `REVERSAL`, `LIMIT_EXCEPTION`; store IP and user agent; write the audit row inside the money transaction (M-7); an Owner/Admin screen with filters (who, what, record, date) and CSV export, using the existing `audit:read` right; append-only trigger (P2); retention policy.

### 5.9 Git history (checked)
Result in section 0. Recommendations: (1) all development credentials will be retired by D-6, so the committed development password has no future value and no history rewrite is required for the local repository; (2) because nothing was ever pushed, you can still choose to start any remote from a **clean copy of the current tree** (or run a history rewrite) so the old password never leaves your machine; this is your decision before the first push; (3) rotate and never reuse: the development database password in `docker-compose.yml`/`.env.example`; the JWT secret for every environment (a new one per environment, even though the current one was never committed); (4) the real database password and JWT secret need no rotation because of Git, only because the system is moving to a new environment.

---

## 6. Complete field and workflow verification plan

The first audit did not inspect every field. This plan closes that gap with generated evidence rather than manual reading.

### 6.1 Field inventory (the starting point)
A script produces `docs/FIELD_MATRIX.md` from three sources: the 44 request schemas and the query parameters of all 148 routes; the Prisma model columns (types, nullability, defaults, limits); and the `name`/label of every input in the 34 forms, drawers and modals and the 30 pages. Columns: screen, field and label, type, required in UI, required in API, database column and type, maximum length or range, default, editable after creation (and after which status), shown in list / detail / invoice / report / export, validation tests, persistence tests, status (OK / defect / decision). Mismatches (UI required but API optional, label differs from meaning, a column the UI never fills) are listed automatically.

### 6.2 Contract and persistence tests (generated from the matrix)
For each field: valid value, empty, whitespace-only, too long, wrong type, minimum and maximum, one step beyond, decimals beyond precision, `1e30`, negative, Arabic and Turkish characters, a script string and a SQL fragment, duplicate where uniqueness is expected. Expected: a 4xx with `VALIDATION_ERROR` and a clear message, never a 500. A global fuzz test fails on any 500. Persistence: create, read back through the API and the database, edit, verify locked fields after arrival, delivery or payment.

### 6.3 Screen-by-screen checklist (every one is walked in staging with test data)
Login and first-login password change; Access denied; Home; Customers (list, new, edit, profile and every tab); Merchants (list, add, edit, profile, pay); Employees (list, add, advance, pay back); Drivers (list, add, edit, profile, earnings); Receiving (list, receive goods, detail, goods confirmation, packing list); Shipments (list, new, from receiving, edit, detail, add to load); Loads (list, create, edit, detail, add shipments, status steps, manifest, expenses); Arrival (three tabs, check in, unloading, ready); Deliveries (list, assign, bulk assign, collect, fail, reassign, driver sheet); Driver phone app (every action); Expenses (list, record, categories); Money (overview, who owes, hand over, history, cash, check balances, transfers); Accounts, Debts, Cashboxes, Settlements; Reports (each report and its PDF/export); Settings (all sections); Users and Access (create, edit, reset, permissions, record policy); Invoices (new, check, save, list, PDF, print, void); Import Center; Offline sync center; System Flow. For each: required fields, error messages, permissions per role, data persistence, empty/loading/error states, light and dark, desktop, tablet, phone, print.

### 6.4 Report reconciliation
Each report figure is recomputed independently with a golden SQL query on the seeded isolated database and compared (profit, commission earned, shipping collected, goods money, who owes what, cash with drivers, load profitability, expenses by office).

### 6.5 Areas the audit marked NOT VERIFIED
| Area | Plan |
|---|---|
| Import center | Upload fuzz: oversized, malformed and truncated xlsx/csv, decompression bombs, formulas (`=…`) in cells, encodings, duplicate rows, wrong columns; time and memory limits; verify nothing is written before commit; review the `exceljs`/`uuid` path after the upgrade. |
| Accessibility | axe-core in Playwright on every page; keyboard-only run; label and tap-target fixes (12 and 3 unlabeled inputs, 78 small targets found); a screen-reader smoke test of login, receiving, collection. |
| Concurrency | The parallel harness for every money endpoint (collections, payments, goods, hand over, transfers, expenses, arrival, assignment). |
| Performance | Seed the isolated database with about 50,000 shipments and 200,000 ledger entries; measure p95 for lists, search, reports, PDFs; `EXPLAIN`; add indexes only where measured. |
| End-to-end | Automate the manual guide (Parts A to K) in Playwright against the isolated database; run on every change in CI. |
| Printing and PDFs | Visual regression of the invoice (both modes) and other PDFs; A4 and black-and-white print check. |
| Failure recovery | Kill the process mid-request, restart the database, cut the network (offline queue replays), restore a backup. |
| Browsers and devices | Chrome, Safari on iPhone, Chrome on Android; slow network. |
| Server compiled start, proxy, HTTPS | Container build and smoke test (Phase 5a). |

---

## 7. Phased implementation roadmap

No dates are assigned. Each phase ends with a full run of the server suite, typecheck, lint, build, the audit probes, and a read-only integrity scan of a restored real-data copy. Real-database migrations happen only after a fresh backup and a rehearsal on a restored copy. Phase order below is the build order; the **staging gate** (section 2) needs Phases 1, 2, 4a and 5a.

### Phase 1: Critical financial integrity fixes (P0)
- **Tasks:** row locks and the lock order (collections, goods confirmation, payments, hand overs, transfers, arrival); unique partial indexes and CHECK constraints from 4.2 (after the duplicate and violation checks); one idempotency key per user action plus `idempotency_keys`; audit inside transactions; map unique-violation errors to clear 409s; remove `ASSIGNED` from the generic status endpoint.
- **Files and modules:** `server/src/services/finance/ledger.ts`, `goodsService.ts`, `financeService.ts`, `driverFinance.ts`, `server/src/services/operations/loadService.ts`, `deliveryService.ts`, `server/src/middleware/auth.ts` (`writeAudit`), `prisma/schema.prisma` and a new migration; front end `src/api/client.ts`, `accounts.ts`, `collections.ts`, `receivings.ts`, `expenses.ts`, `driverMoney.ts` and the money forms.
- **Dependencies:** none; first.
- **Risk:** medium (locking can deadlock if the order is wrong; migrations touch live tables).
- **Tests required:** parallel harness (200 repetitions), failure injection, replay and double-click tests, constraint tests, migration rehearsal on a restored copy, the audit probes 1 to 3.
- **Acceptance:** no overshoot or double posting in any parallel run; invariant check clean after every run; real-data copy migrates with identical totals.
- **Your approval:** not needed (technical safety); I will report before touching the real database.

### Phase 2: Authentication, permissions and security (P0, then P1)
- **Tasks:** dependency upgrades (5.5); unique passwords and first-login change after approval (5.1, 5.2, D-6); lockout, change-password, sessions and revocation; cookie-only auth for same-origin deployment; `deliveries:assign` and driver restrictions; dashboard permission fix; authorization matrix test and route registry; sign-in audit with IP and user agent; `.gitignore`, secret scanning, removal of credentials from files; `trustProxy` and rate limits; production configuration and boot guards.
- **Files and modules:** `server/src/routes/auth.ts`, `users.ts`, `deliveries.ts`, `server/src/auth/permissions.ts`, `resolvePermissions.ts`, `server/src/services/master/userService.ts`, `server/src/config/env.ts`, `app.ts`, `index.ts`, `services/analytics/dashboardService.ts`, `prisma/seed.ts`, new `scripts/seed-staging.ts`, `src/api/client.ts`, login and users screens, `.gitignore`, `README.md`, tests and e2e specs, `package.json` files.
- **Dependencies:** D-6 (passwords, lockout numbers); Phase 1 is independent.
- **Risk:** medium (authentication changes can lock everyone out: rehearse on the isolated database first).
- **Tests required:** matrix test for every role and route; lockout and revocation; cookie/CSRF checks; the audit probes; `npm audit`.
- **Acceptance:** no role can do an action outside its rights; no known default credential works anywhere except the test-only database; `npm audit` clean or documented; boot guards refuse unsafe configuration.
- **Your approval:** yes for D-6 and for rotating real local passwords; the technical parts do not need it.

### Phase 3: Financial corrections, cashbox controls and business-policy features (P1)
- **Tasks:** after D-1 to D-5: audited reversals and their report netting; limits and approval exceptions; cashbox funding, counting and adjustments; invoice void; delivery states Delayed, Cancelled, Returned; Data-checks screen and nightly reconciliation.
- **Files and modules:** `ledger.ts`, `financeService.ts`, new services for reversals and cash counts, `reportService.ts`, `dashboardService.ts`, `invoiceService.ts`, `deliveryService.ts`, `statusTransitions.ts`, Prisma schema and migrations, new front-end screens in Money, Deliveries and Customer profile.
- **Dependencies:** D-1, D-2, D-3, D-4, D-5 approved; Phase 1.
- **Risk:** high (changes how reports net; new accounting entry types).
- **Tests required:** random operation-and-reversal property tests; report equality before and after; cash count scenarios; state-machine tests; golden totals on a restored real-data copy.
- **Acceptance:** every balance and report ties to the ledger after any sequence including reversals; history unchanged.
- **Your approval:** yes, for each decision before its feature is built.

### Phase 4: Input validation, pagination and remaining operational issues
- **4a (P0 part):** reject negative and zero weight, negative goods value, malformed numbers, amounts beyond the database range, with 400 and a clear message; map not-found to 404.
- **4b (P1):** shared validation library for every route (lengths, date window, phone and email, ids); D-7 and D-9 outcomes; decimal-comma parsing; duplicate rules; searchable pickers replacing the 200-row requests; audit viewer; removal of confusing legacy fields (the three old goods-payment fields) if you approve.
- **Files and modules:** `server/src/routes/*.ts` (all 44 schemas), a new `server/src/utils/validation.ts`, `moneyString.ts`, `src/lib/moneyInput.ts`, `src/pages/TurkeyReceiving/ReceiveGoodsDrawer.tsx`, `CustomerSimpleForm.tsx`, expense, driver, merchant, employee drawers, picker components, `pagination.ts`.
- **Dependencies:** D-7, D-9 for the zero-value and weight rules; the field matrix (Part 6).
- **Risk:** low to medium (stricter rules can reject data that used to be accepted: check the real data first).
- **Tests required:** the generated contract tests (6.2); a fuzz test that fails on any 500; a picker test with 150 records.
- **Acceptance:** no 500 from malformed input; the invalid-input table in the audit all returns 4xx; every picker reaches every record.
- **Your approval:** for D-7 and D-9; the rest is policy-neutral.

### Phase 5: Full testing, regression checks and production infrastructure
- **5a (P0 part, before staging):** `HOST` and `TRUST_PROXY` settings, graceful shutdown, `Dockerfile`s and `docker-compose.staging.yml` with Caddy, production env template, boot guards and the STAGING banner, readiness check that also verifies the database, a basic nightly backup and uptime monitor for staging.
- **5b (P1, before production):** the field matrix and contract tests, report reconciliation, import fuzzing, accessibility fixes, concurrency and performance tests, automated end-to-end (the manual guide), CI pipeline, backup schedule with offsite copy and a rehearsed restore runbook, monitoring and alert routing, log retention, indexes after measurement, append-only triggers.
- **Files and modules:** new `Dockerfile`, `docker-compose.staging.yml`, `Caddyfile`, `scripts/backup-*.sh`, `.github` or equivalent CI definition, `server/src/index.ts`, `server/src/config/env.ts`, `e2e/`, test suites.
- **Dependencies:** D-8 (hosting, who administers, who is alerted); Phases 1, 2, 4a for the staging gate.
- **Risk:** medium (infrastructure mistakes are the usual cause of outages).
- **Tests required:** clean-machine container build and smoke test; kill during a request; restore a backup into a blank database and run the integrity checks; the full suite in CI.
- **Acceptance:** the stack starts from nothing with documented steps; the restore drill passes; CI is green.
- **Your approval:** D-8 and the budget.

### Phase 6: Secure one-week staging deployment and owner acceptance testing
- **Tasks:** follow `docs/STAGING_DEPLOYMENT_PLAN.md`: separate staging database and secrets, test data only (or a copy of reference data only), unique credentials, gate plus personal logins, backups and monitoring on, owner runs the manual guide (updated), findings logged, daily reconciliation, end-of-week teardown or conversion to production.
- **Dependencies:** the staging gate (Phases 1, 2, 4a, 5a done and re-tested; D-6 and D-8 approved).
- **Risk:** low if the gate is respected.
- **Tests required:** the staging checklist (section 9 of the staging plan), a pre-access security scan of the public address, the post-week data checks.
- **Acceptance:** the owner has completed the guide; every finding is classified; no money-integrity check failed during the week.
- **Your approval:** yes: go/no-go to open staging to the owner; any use of real records.

### Phase 7: Final production release
- **Tasks:** finish the P1 list (Phases 3, 4b, 5b); production environment with new secrets; fresh unique passwords (and two-step sign in if approved); opening balances (D-3); data migration plan from the local database if you want your current records kept (rehearsed on a restored copy); go-live checklist; first-week daily reconciliation; rollback plan.
- **Dependencies:** staging acceptance; D-1 to D-9 answered; a named administrator and alert recipients.
- **Risk:** medium to high (real money).
- **Tests required:** full regression, restore rehearsal on production hardware, a final security scan, the golden-totals comparison on the migrated data.
- **Acceptance:** all P0 and P1 items closed or explicitly accepted by you in writing; the readiness audit re-run with evidence and a score you accept.
- **Your approval:** yes: final go-live, and the written list of any accepted P2 risks.

---

## 8. Remaining unverified areas

Same as the audit (section 10.3) plus: SQL built with `$queryRawUnsafe` in `accountBalance.ts:67-71` (its inputs have not been traced); the compiled server start; behaviour behind a proxy over HTTPS; the printed output of every page; screen-reader use; the Playwright specs (they write data, so they run only against the isolated database). They are scheduled in section 6.5 and Phases 5a and 5b.
