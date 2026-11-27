# SKY CARGO — Real-world acceptance test & financial audit

Date: 24 Nov 2026 · Branch `feature/p0-workflow-fixes` · nothing pushed, nothing deployed.

## Update 7 — 27 Nov 2026: financial blockers closed, workflows connected, final validation

**Built (owner decisions of 27 Nov 2026):**
- Company losses are recorded as non-cash expenses, each linked to its source and voided when the source is reversed.
- The profit report now:
  - deducts commission refunds;
  - counts cash found at a count as other income;
  - includes losses in expenses.
- Counts:
  - a count is dated when it is entered;
  - a difference left pending for more than 24 hours expires and the cash must be counted again.
- Cashbox day close:
  - a day closes per business day, in order, on a matched or approved count equal to the closing balance;
  - cash recorded late for a closed day is posted on the current day, marked as a late entry;
  - only the Admin reopens a day, with a reason.
- Driver shortages:
  - repayment in cash;
  - deduction from earnings, acknowledged by the driver and approved by Admin/Owner;
  - write-off by the Admin;
  - each can be reversed;
  - a mistaken hand-over shortage can be corrected on its own.
- Finance can now read deliveries and drivers.
- Open merchant refund claims appear as a memo on the merchant page, with a 30-day highlight.
- Date-only "to" filters now include the whole last day (reports, statements, ledgers, exports, hand-overs). This was a
  bug: the last day was left out.

**Workflows and UX:**
- Customer 360: timeline, returns and credits, shared cartons, receiving in place.
- Links between related records, permission-aware.
- Finance refund queues.
- Lebanon exceptions handled in place.
- Error and 404 pages, tablet icon rail, profit-by-month chart.

**Verified:**
- Server suite: 639/639 pass.
- Client: 14/14 pass, and the build succeeds.
- **Audit replayed from an empty database (phases 01–07): 379 pass, 0 fail.**
- **Reconciliation:** all 19 accounts match the hand-declared postings exactly; 0 problems on every check (accounts,
  credit, statements, orders, goods returns, loss expenses, day closes); 12/12 deliveries agree.
- **Browser** at 1366, 1024 and 820 px: no page errors and no horizontal overflow.

**Still open (business decisions, not built):**
- Finance reading customer orders. The role matrix marks it REVIEW.
- Lebanese pound accounts and exchange rates.
- Blocking duplicate customers (today a warning only).
- Linking another customer's merchant order.
- A cap on driver compensation.
- A process for missing or damaged parcels.
- A warning when two people edit the same customer.
- Each role opening in its own workspace.
- Proof of delivery and offline driver work (out of scope per your instruction).

---

## Update 6 — 26 Nov 2026: goods-return refinements, and what remains before production

**Refinements (owner decisions, implemented):**
1. Commission is kept when it was earned. It is given back only with goods money actually credited, never when the
   customer bears the loss.
2. Finance may record the merchant's settlement once Admin/Owner approved the refund. The audit record keeps the role.
3. Admin/Owner may re-open a mistaken "customer bears it" decision, with a reason. Re-opening posts nothing, and the
   original decision stays in the audit history.
4. A settlement needs the goods confirmed as received by the merchant (`GOODS_NOT_AT_MERCHANT`). Admin/Owner may
   record an exception with a written reason; Finance cannot.

**Verified:**
- The goods-returns integration test was extended for all four rules; 8 steps pass.
- Server suite on the isolated test database: 625 pass. The only failure is the known bag-number race baseline.
- Client: 14 pass, and the build succeeds.
- **Full audit replayed from an empty database: 355 checks pass, 0 fail.** Phase 06 now has 37 checks.
- **Reconciliation:** all 19 accounts match the hand-declared postings exactly: the 6 customers, 3 merchants,
  2 cashboxes and 8 driver accounts. There are 0 type mismatches and 0 credit, statement, order or goods-return
  problems, and 12/12 deliveries agree.
- **Browser (Owner):** the closed "customer bears it" return shows its Re-open button and its settlement history. An
  over-return is refused on screen.

**What remains before production** (nothing below is implemented; each needs a business decision):

*Blocking (money can be wrong or untraceable):*
1. **Daily cashbox closing (H-5).**
   - There is no day close or period lock.
   - Cash movements, hand-overs and finance entries accept back-dated `occurredAt` values. A counted day can therefore
     change afterwards.
   - Needed: a close per cashbox and day (count → approve → lock), with posting into a closed day refused, and an
     Admin-only reopen with a reason.
2. **Stale cash-count approval (H-6).**
   - Approving a count posts the difference measured at count time, even if cash moved since.
   - Pending counts never expire, and there is no one-count-per-day rule.
   - The adjustment is posted on the cashbox only; there is no shortage/overage expense account.
3. **Driver shortage repayment (H-4).**
   - Shortages are recorded on DRIVER_SHORTAGE.
   - There is no repay action, no deduction from earnings or payout, and no write-off. Today only a transfer can move
     it (audit: UNSUPPORTED). For example, driver d1 has a 5.00 shortage that cannot be cleared properly.
   - Needed: driver repays cash; deduction from a payout (who may approve); Admin write-off with a reason.
4. **Finance screen for goods refunds.** Finance may now record merchant settlements, but the screen for it is in the
   receiving drawer, which Finance cannot open. It works through the API only. Needed: an "open merchant refund
   claims" list in the Finance workspace.

*Important, not blocking:*
5. **Currencies (H-10).** One account per customer, created in USD. There are no LBP accounts and no exchange rates.
6. **Roles (H-8).** Should Finance issue invoices and read customer orders (audit REVIEW)? Should the Owner approve
   counts and void invoices?
7. **Duplicate customers (H-9).** This is only a warning today.
8. **Another customer's merchant order (H-11).** A receiving can be linked to another customer's merchant order.
9. **Driver compensation cap.** Any amount is accepted today.
10. **Missing or damaged parcels.** There is no process.
11. **Two edits of one customer at the same time.** The last write wins, with no warning.
12. **Statement date filter (not verified).** A date-only "to" may be read as UTC midnight and could leave out the
    last day's entries. This needs a test.
13. **Small items:**
    - Rates with more than 2 decimals are rounded.
    - Office revenue attribution.
    - Paying a merchant in advance.
    - The UTC time in the PDF footer.
    - The development seed leaves the Turkey cashbox negative. Production data must start from real opening balances.

*Release steps (separate approval):* production migrations including `20261126100000_goods_returns`, a backup and a
restore test, rotating the seed and test credentials, and fixing the known bag-number race test.

---

## Update 5 — 26 Nov 2026: merchant goods returns and refunds (approved rules 1–10, decisions D1–D4)

**Decisions** (GOODS_RETURN_DECISIONS.md):
- D1, merchant refuses or never repays: decided case by case by Admin/Owner, with a reason. Either the company absorbs
  it, or the customer bears it.
- D2: the customer is credited only when the merchant actually settles.
- D3: goods the customer paid directly are tracked physically only.
- D4: partly funded goods are refunded in proportion to the funded share.

**Built:**
- One additive migration: the `goods_returns` and `goods_return_settlements` tables, and a `GOODS_RETURN` ledger
  reference.
- The physical return status and the refund status are tracked separately.
- Admin/Owner approve, reject, settle (merchant deduction or merchant cash), close (company absorbs or customer bears)
  and reverse.
- A deduction never takes a merchant below zero.
- Original charges, commissions and issued invoices are never changed.
- A goods refund settles its own goods item first, inside the same allocation. Order money, invoices (a new "Goods
  refunds (returned goods)" line), statements and payment status follow it.
- Screen: a "Goods returns to the merchant" section in the receiving drawer.

**Verified:**
- New `goods-returns` integration test, 8 steps, hand-calculated, with the ledger, credit and statement invariants
  checked after each step. It covers:
  - partial and over returns;
  - role checks;
  - no credit before the merchant settles;
  - deduction, then cash, with proportional commission;
  - idempotency;
  - a settlement reversal, which re-opens the claim;
  - the deduction limit, then "customer bears it";
  - partly funded goods, with the company write-off and its reversal;
  - a shared carton with two customers and two merchants, including two simultaneous settlements (only one passes);
  - customer-direct goods;
  - an office-paid refund that becomes customer credit, and the invoice line;
  - goods-funding reversal blocked while returns exist.
- **Full server suite on the isolated test database: 625 pass.** The only failure is the known bag-number race
  baseline. Client: 14 pass, and the build succeeds.
- **Full acceptance audit replayed from an empty database: 348 checks pass, 0 fail.**
  - The new phase 06 has 30 checks. Before this update the audit had 318 checks.
  - One runner check was made deterministic: the credit-note audit record is now read by its CREATE row. A PDF
    download also writes an audit row, so the old unordered read could pick the wrong one.
- **Independent reconciliation:**
  - 0 unexplained accounts; customers, merchants and both cashboxes all agree to the cent;
  - 0 credit, statement and order problems, and 12/12 deliveries;
  - a new goods-return check, with 0 problems. It covers:
    - the refund equals the funded share;
    - nothing is returned or refunded beyond the goods value;
    - each settlement has exactly its own postings, and only on its own customer and merchant;
    - reversals are fully mirrored;
    - the refund status agrees with what was settled;
    - no ledger posting exists without a settlement.
- **Browser** (Owner, RCV-0042):
  - over-return refused on screen ("At most 200.00 … already returned 100.00");
  - a return recorded, then its refund rejected, with the customer balance unchanged;
  - deductions, cash, the reversed cash and the closed decisions are all shown.

**Points to confirm** (implemented the safest way):
1. "Customer bears it" keeps the commission on the unrecovered part. Commission is given back only with money
   actually credited.
2. Recording the merchant's refund is Admin/Owner only, not Finance.
3. A "customer bears it" closure cannot be undone.
4. Approval does not wait for the merchant to confirm physical receipt.

---

## Update 4 — 25 Nov 2026: shipping credit notes and driver compensation (approved rules 1–5)

**Built on the existing ledger** (no migration; details in CREDIT_NOTE_PROPOSAL.md).
- A credit note is a customer credit (`ADJUSTMENT`, linked to the shipment), numbered `CN-…`, with its own PDF. It is
  linked to the shipment's original invoice, which is never changed.
- It settles that shipment's charge first. Anything above what was still owed (the parcel was already paid at the
  door, at the office or by deposit) becomes customer credit. No cash is paid out, and the cashboxes do not move.
- The same allocation (`customerCredit.ts`) carries it into the door amount, collections, the release rule, delivery
  and order payment status, order money, invoices (a new "Credit notes (shipping)" line) and statements.
- Office money that had settled a cancelled parcel's charge becomes customer credit once that charge is credited.
- **Screens:** the shipment page has a "Credit notes (shipping)" panel. Admin/Owner can issue (partial or full, with
  the exceptional confirmation for delivered parcels), reverse with a reason, and download the PDF. A driver
  compensation button appears on cancelled or returned deliveries. Other roles only see the list.

**Verified:**
- New `credit-notes` integration test (12 steps, hand-calculated, ledger invariants after every step). It covers:
  - who may issue and reverse;
  - reason required;
  - the limit (full and partial);
  - idempotency, and two credits at once never exceeding the charge;
  - unpaid cancelled, returned with a return fee kept, partly paid then returned (extra → credit), fully paid at the
    office then cancelled (no cash out), and both exceptional delivered cases (paid, and unpaid with a collection
    limit);
  - a parcel still in delivery is refused;
  - reversal and re-issue;
  - an issued invoice snapshot byte-for-byte unchanged, the credit-note link to it, a new invoice showing the credit,
    and the PDF;
  - driver compensation (once, Admin/Owner only, never for delivered parcels);
  - the statement equals the ledger.
- **Full server suite on a freshly rebuilt test database: 617 tests pass.**
  - The only failure is the known bag-number race baseline.
  - The K18 settlement baseline passes on a fresh database.
  - A cash-control test that timed out on the old test database (13 s data checks over about 56,000 accumulated
    ledger rows from today's runs) passes on the fresh one. It shares no code with these changes.
- Client: 14 tests pass, the build succeeds.
- **Full acceptance audit replayed from an empty database: 318 checks pass, 0 fail.**
  - New audit steps:
    - Hiba's cancelled, office-paid parcel was fully credited, so her 11.00 became credit;
    - her returned parcel got a partial credit keeping a 6.00 return fee, which was reversed as a mistake and issued
      again;
    - Layla's delivered parcel got an exceptional 10.00 goodwill credit;
    - non-Admin/Owner roles were refused;
    - the limit held;
    - both cashboxes were unchanged;
    - the PDF was produced;
    - the audit record exists;
    - the driver compensation was granted once.
  - Reconciliation: 0 unexplained, 0 credit, 0 statement, 0 order problems, and 12 of 12 deliveries agree.
- **Browser** (Owner, shipment SHP-00027):
  - The panel lists the in-force and the reversed credit notes.
  - Issuing 7.00 was refused on screen ("At most 6.00 can still be credited … charged 11.00, already credited 5.00");
    6.00 was issued as CN-0005.
  - A second driver compensation was refused on screen.
  - Hiba's account is now −22.00: two parcels she had paid for are fully credited, so she holds 22.00 of credit.
    Account, credit, statement and order all agree at 0.00 difference.

**Business-rule points to confirm (implemented with the safest reading, or not implemented):**
1. **Merchant goods refunds (rule 6) — not implemented; I need your rules.**
   - When goods are returned to the merchant, does the merchant refund the company (cash into a cashbox) or reduce
     what we owe them?
   - Is the customer's goods charge credited in full or in part?
   - Is the commission refunded?
   - Who approves?
   - Partial returns?
2. A credit note on a shipment that is **not invoiced yet** stands alone; the next invoice shows it as a credit line.
3. A credit note on a charge **already paid** becomes customer credit for the next charges (no cash refund, in line
   with "no refund action").
4. **Failed, delayed or rescheduled** parcels cannot be credited until they are cancelled or returned.
5. **Driver compensation amount:** any positive amount the Admin/Owner enters (once per delivery). Should it be capped,
   for example at the driver's normal delivery earning?
6. A credit note covers the shipment's **check-in shipping charge** only. Manual fees on that shipment are not
   credited by it.

**Small finding:** document footers print the generation time in UTC while headers use local time (Beirut). This is
cosmetic and pre-existing.

---

## Update 3 — 25 Nov 2026: order balances, manual fees, duplicate collections; credit notes investigated

**1. Office payments now count in order balances (approved).**
- An order is now paid by:
  - door collections on its shipments;
  - office payments given to its deliveries and goods;
  - deposits and customer credit applied to its charges.
- All of it comes from the same allocation (`customerCredit.ts`), so order, door, invoice, statement and ledger
  agree.
- Office money that no delivery or goods item could take is no longer left unaccounted for. Examples: a "for
  shipping" payment when only a fee is open, or a payment kept as credit. That money joins the customer's credit from
  the time it was paid.
- If such office money is still unused, it settles shipping still charged on the customer's cancelled or returned
  deliveries, because the customer paid the account. Deposits never go there (rule R2), and **no charge is
  cancelled**.
  - Before this, Hiba's statement said "credit not yet used 11.00" while her ledger was 0.00.

**2. Manual fees take available credit (approved).**
- Eligible fees are what Finance charges with "charge":
  - additional fees;
  - manual shipping or goods charges;
  - an extra shipping charge on a shipment beyond its check-in charge.
- They take only credit that is still unused, in time order. A deposit already applied to a delivery never moves to a
  later fee.
- A fee on a shipment belongs to that shipment's order and counts in the order balance.

**3. Duplicate collection is blocked (approved).**
- Collecting on a delivery with nothing left is refused: `DELIVERY_ALREADY_PAID` (409). That covers a delivery paid
  at the door, at the office or by deposit.
- Collecting more than is left is refused: `COLLECTION_EXCEEDS_DUE` (422).
- The extra is recorded as the customer's advance only when the person explicitly confirms it. On screen this is the
  "keep the extra as the customer's advance" box in the Collect dialog; in the API it is `confirmAdvance: true`.
- This holds even when the screen is bypassed.
- Retrying a recorded collection (same request id) still returns the original.
- Two clerks collecting the same remainder at the same moment: one succeeds, the other is refused.

**4. Cancelled / returned deliveries — investigation only.** See [CREDIT_NOTE_PROPOSAL.md](CREDIT_NOTE_PROPOSAL.md).
It describes what happens today, proposes a credit-note process (no migration), and lists six decisions. **Nothing
is cancelled automatically.**

**Verified:**
- `deposit-allocation` extended to 13 steps:
  - step 6: an unconfirmed overpayment is refused;
  - step 8: office payments put both orders at 0.00 remaining and PAID;
  - steps 11–12: manual fees take only unused credit, and settled deliveries keep theirs;
  - step 13: duplicate collection refused, then confirmed as an advance.
- After every step it checks against the ledger:
  - credit conservation (now including office leftovers);
  - ledger balance = open at the doors + goods + fees − unused credit.
- Older tests that silently turned a second collection into an advance now prove the refusal first, then use the
  explicit confirmation. A new race test shows that, unconfirmed, only what is due is accepted.
- Server: **604 tests pass; only the 2 known baselines fail.**
- Client: 14 tests pass, the build succeeds.
- **Full acceptance audit replayed from an empty database: 298 checks pass, 0 fail.**
- **Independent reconciliation (`reconcile.mjs`):**
  - 0 unexplained ledger differences;
  - 0 credit problems (applied + unused = credit in force, no charge covered twice);
  - 0 statement problems (every closing balance = the ledger);
  - **0 order problems** — every order's remaining equals what is open on its own deliveries, goods, fees and
    cancelled/returned charges (CO-0005 included);
  - 12 of 12 deliveries agree.
  - New in this run: Rima's 12.00 fee stays open with no spare credit; her next 20.00 deposit pays the oldest open
    charges (goods 1.80, then the fee 12.00) and leaves 6.20 as credit. Layla's 30.00 fee on her shipment shows on
    her order.
- **Browser:**
  - Collecting 60.00 on a 50.00 delivery was blocked on screen until the advance box was ticked.
  - Once confirmed, it posted 50.00 collection + 10.00 advance, and the delivery is PAID.
  - A direct API attempt to collect again was refused with `DELIVERY_ALREADY_PAID`.
  - The hand-declared postings reconcile at 0.00. Screenshots were refreshed in `evidence/screens/`.

**Remaining discrepancies or decisions (no known financial discrepancy left in the audited flows):**
1. Credit notes for cancelled/returned deliveries — six decisions in CREDIT_NOTE_PROPOSAL.md. Until then, such a
   charge stays owed unless office money paid it.
2. If a manual shipping charge is entered on a shipment *before* the load is checked in, it is taken as that
   shipment's check-in charge, and the real check-in charge as the fee. Totals stay right; only the labels swap.
   Possible fix: record manual charges with a reference (rare).
3. The earlier open decisions are unchanged:
   - linking another customer's merchant order;
   - roles (Finance invoices/orders, Owner approvals);
   - shortage repayment;
   - cashbox day close;
   - stale cash-count approval;
   - duplicate customers;
   - LBP accounts.

---

## Update 2 — 25 Nov 2026: deposit rules implemented; statement defect D11 found and fixed

**Implemented: deposits** (approved decisions A, B, C; details in DEPOSIT_ALLOCATION_RULES.md).
- One computed allocation (`customerCredit.ts`, never stored, so no migration) decides, for every customer and
  currency:
  - office payments first, with their existing rules;
  - then deposits and door overpayments, in time order: the order's own charges first (goods, then shipping), then
    the customer's other charges, oldest first;
  - the rest stays unused credit.
- **The same allocation is used everywhere:**
  - door "left to collect";
  - the collection limit (the excess still becomes credit);
  - the pay-before-release rule;
  - delivery payment status;
  - order money and order payment status (an order counts the credit applied to its own charges, whichever deposit it
    came from);
  - invoices (new "Paid from deposit" line, with the PDF and the screen);
  - customer statements (new line: credit applied / not yet used);
  - the Deliveries board, the Lebanon workspace, the Collect dialog, the driver app and the Order and Customer
    workspaces ("from deposit").
- Statuses are refreshed after every money event: deposit, collection, payment, goods funding, check-in,
  cancel/return, reversal.

**Found and fixed: D11 (customer statement closing balance wrong).**
- The statement printed the balance after the *oldest* entry as the closing balance. Rima's statement said 80.00
  when the ledger is −19.20.
- Cause: `Array.reverse()` works in place, and the closing balance was read after the rows were reversed.
- It has been wrong on every customer statement with more than one entry since the feature was written.
- Fixed. The regression test is in `acceptance-audit-fixes` (D11), and the reconciliation now compares every
  customer's statement closing balance with the ledger.

**Verified:**
- New `deposit-allocation` integration test: 10 steps with hand-calculated figures. It covers:
  - a partial deposit with mixed goods and shipping;
  - two orders, and leftover credit flowing to the other order;
  - multiple deliveries;
  - release allowed or held;
  - the invoice counting the deposit once;
  - a door overpayment becoming credit and paying a later charge;
  - an office payment on top;
  - a reversal;
  - a deposit larger than everything owed.
- After *every* step it proves two things against the ledger table:
  - credit applied + unused = credit in force (nothing applied twice);
  - ledger balance = left at the doors + open goods − unused credit.
- Server: **600 tests pass**. The only failures are the 2 known baselines. Client: 14 tests pass, the build succeeds.
- **Full acceptance audit replayed from an empty database: 290 checks pass, 0 fail.**
  - All 19 accounts reconcile at 0.00, and 12 of 12 deliveries agree.
  - Credit is conserved for every customer, with no charge covered twice.
  - Every statement closing balance equals the ledger.
- **Browser** (real forms, the database checked after each step):
  - Turkey recorded a 30.00 deposit on order CO-0006, which owes 50.00 shipping.
  - The order page shows paid 30.00 / remaining 20.00.
  - The Deliveries board shows "20.00 left · 30.00 from deposit · Partial".
  - The Collect dialog says "Paid from the customer's deposit 30.00 — left to collect 20.00".
  - Collecting 20.00 made the delivery PAID.
  - The hand-declared postings reconcile at 0.00.
  - Screenshots: `evidence/screens/` (13 files), and `evidence/statement-c3.pdf`.

**Remaining financial discrepancies (reported before any deployment request):**
1. **Order money does not count office payments.** The door and the invoice do. Example (from the deposit test, step
   8): every charge is paid, but order O1 still shows 6.00 remaining, because the 6.00 was paid at the office (not as
   a deposit).
   - The customer's ledger, door, invoice and statement are right; only the order summary is wrong.
   - Fix ready to apply: count the office allocation already computed per delivery and goods item, exactly as the
     deposit is.
   - **Needs your approval** (this was open decision #1 of the transformation report).
2. Manual charges (Finance "charge" / additional fees) are not eligible for deposits under the approved rules (only
   shipping and funded goods are). Credit therefore stays "unused" next to such a fee. The ledger balance is still
   correct.
3. The shipping charge of a cancelled or returned delivery stays on the customer. It is not eligible for deposits,
   and there is no credit note (open decision).
4. Collecting on a delivery that is already paid (by deposit or at the office) is accepted and kept as customer
   credit. No money is lost, but the cash is taken twice (open decision).

---

## Update — 25 Nov 2026: shared cartons fixed (D3, D6, plus D9, D10); deposit rules documented

Following your approval of customer-level allocation for shared cartons:

**The rule now implemented** (`allocateSharedGoods`, one pure function used both for posting and for the invoice):
- Each customer on a shared carton is charged only the goods on their own lines, plus the commission on that part.
- Whole value funded: each line is charged exactly its own value.
- Part funded: each line is charged the same fraction of its own value.
- The commission is split the same way.
- Cents left over by rounding go to the line with the largest remainder (ties: line order). So the customers' parts
  always add up **exactly** to the funded amount and to the commission.
- A receiving of a single customer is posted exactly as before.

**Fixed:**

| ID | What was wrong | Now |
|---|---|---|
| D3 | Funding a shared carton charged everything to the first customer (Tarek +353.50, Layla 0.00). | Tarek 300.00 + 3.00, Layla 50.00 + 0.50. The merchant is owed 350.00. The carton's customer charges add up to 350.00. |
| D6 | Invoices of shared-line shipments showed no goods. | Each customer's invoice shows only their own goods and commission. A customer with two lines in one carton sees the goods once. |
| D6b | Order money counted the whole carton, and even the other customer's shipping, on the first customer's order. | An order counts only its own customer's entries. |
| **D9** (new, critical for daily use) | The Receive Goods screen sends a carton total of "0" for a shared carton, and the server refused it. Shared cartons could not be saved from the screen at all. | The carton value is the sum of its lines. A different non-zero total is refused (GOODS_VALUE_MISMATCH). Adding a line keeps the total in step, and is refused once goods money is posted (reverse first). |
| **D10** (new) | The per-line merchant chosen on screen was silently dropped. Goods from a second merchant were owed to the first. | The line merchant is stored. Each merchant is owed only its own lines' funded part. "Pay the merchant now" at confirmation is refused when a carton has several merchants (pay each from Finance). |

Also: the receiving detail now shows each customer's share ("C-024 Tarek: goods 120.00 + commission 1.20 = 121.20").
Partial goods payments, reversals and re-funding follow the split.

**Verified:**
- Unit tests: 5 tests, including 1,000 random cases where no cent is created or lost.
- Integration test `shared-carton-money`: 9 tests with hand-written expected values. They cover:
  - creating a carton the way the screen does;
  - full and partial funding with odd cents across 3 customers;
  - a partial payment to the merchant;
  - invoices;
  - order money;
  - a partial goods payment;
  - reversal and re-funding;
  - D10 with two merchants;
  - an unchanged single-customer receiving.
- The whole acceptance audit was replayed from an empty database. The shared carton is now funded on the expected
  per-customer split; a screen-shaped carton with two merchants was added; the hand-built ledger was compared again.
  - **All 19 accounts reconcile at 0.00 difference, and 12 of 12 deliveries agree.**
  - Checks: 279 pass. 1 fails, and it is the deposits/advances invoice rule awaiting your rules below.
- In the browser (Turkey staff):
  - a shared carton (Tarek 120.00 / Layla 30.00) was saved from the real Receive Goods form;
  - bulk "We pay the merchant" posted Tarek 120.00 + 1.20 and Layla 30.00 + 0.30, and the merchant is owed 150.00,
    exactly matching the hand calculation;
  - the drawer shows the split.

**Deposits:** documented in [DEPOSIT_ALLOCATION_RULES.md](DEPOSIT_ALLOCATION_RULES.md). It covers where credit comes
from, how each calculation treats it today, and nine exact rules with three decisions (A: own order first?
B: goods or shipping first? C: add a refund action?). **No deposit logic was changed.**

---

## 0. Verdict in one paragraph (original audit, 24 Nov)

The core money engine is sound. A full shipping cycle was run on a dedicated disposable database and checked against
a ledger calculated by hand before every action:
- 5 main customers, out of 10 audit customers in all (the others: deposit example, LBP test, the one created in the browser, plus the replay and duplicate probes);
- 3 merchants, 3 drivers, 7 staff;
- 17 goods entries, 13 shipments, 4 audit loads, 13 deliveries;
- 2 cashboxes.

**Every account reconciles to the cent except one 0.96.** That 0.96 is a defect the audit found (D8, now fixed).

Five more technical defects were found and fixed locally, each with a regression test:
- D1: merchant-order link not checked;
- D2: a shared receiving could silently drop its header customer;
- D4: retrying shipment creation gave an error;
- D5: retrying a payment gave an error;
- D7: an LBP shipment stranded the whole load.

**SKY CARGO is not yet safe to run real money through, because of two open items that need your decision:**
1. **D3/D6 — goods money on a shared (multi-customer) carton.** It is charged entirely to the first customer, and that
   customer's invoice then leaves those goods out.
2. **The deposits/advances rule.** A customer who paid a deposit is asked to pay again at the door, and the office
   cannot take their shipping payment without "keep as credit".

Both change who owes what, so I did not change them without your approval (section H).

## 1. Environment & safety (proof of isolation)

| Check | Evidence |
|---|---|
| Dedicated database | `ship_erp_acceptance_test` on the private local cluster 127.0.0.1:5437, created for this audit. Not the dev database (5434), staging or production. |
| API bound to it only | The audit API (127.0.0.1:3014) was started by a launcher that refuses any other URL. `netstat` showed its only DB connections going to 5437, and `pg_stat_activity` showed the session on `ship_erp_acceptance_test`. |
| Harness refuses otherwise | `runner/lib.mjs` checks `current_database()` = `ship_erp_acceptance_test` and port 5437 before any write (`assertIsolated`). |
| Baseline recorded | `evidence/00-baseline.txt`: ledger totals per account type and cashbox balances before the audit. Turkey cashbox −1000.00 and Lebanon +1000.00 come from the development seed. |
| Fictional data only | Every name starts with "Acc …"; phone numbers are fictional; users are `acc.*@audit.test`. |
| Reproducible | `runner/reset-db.sh`, then `01…05`, then `reconcile.mjs` rebuild everything from an empty database (the last full replay was with the fixes in). `snap.sh` saves and restores checkpoints. |

## A. Scenario journal

The complete chronological journal is `evidence/journal.ndjson`: 770 lines covering every API call, the user who made
it, the HTTP status, error code, record id and number, and every check.

| # | Step (user) | Records |
|---|---|---|
| 1 | Admin creates 7 staff (Owner, Admin, 2 Turkey, 2 Lebanon, Finance). Each is forced to change password at first sign-in. | acc.owner … acc.finance |
| 2 | Lebanon creates drivers Fadi, Joe and Ali with areas and a 3.00 default earning; Admin creates their driver logins. | DRV-009/010/011 |
| 3 | Turkey creates merchants Istanbul Textiles, Bursa Electronics and Izmir Home. | M-009/010/011 |
| 4 | Turkey registers customers Layla, Omar, Rima, Tarek and Hiba (7 kinds of bad input are refused). The Owner sets payment rules (Turkey is refused). | C-021 … C-025 |
| 5 | Turkey opens orders; Omar's order gets 3 merchants; m1 serves Layla, Omar and Tarek. | CO-0001 … CO-0005, 7 merchant orders |
| 6 | Goods received:<br>• 2 parcels for Layla;<br>• Omar's goods without weight, plus partial (m3 missing);<br>• Rima's laptop;<br>• 3 small parcels for Hiba;<br>• a shared carton (Tarek 12 kg / 300.00 + Layla 3 kg / 50.00). | RCV-0027 … RCV-0035 |
| 7 | Bulk weight: 2 confirmed, 1 already weighed refused, a second confirmation refused. | RCV-0029/0030 |
| 8 | Admin opening balances: Turkey 2000.00, Lebanon 500.00. Owner injects 1000.00 into Turkey. A double-click duplicate is held (409). | cash movements |
| 9 | Goods money:<br>• 6 entries "customer pays merchant" in bulk;<br>• Omar's 150.00 and 600.00 funded by the company at 1%;<br>• the Owner pays m2 200.00 at confirmation (Turkey refused). | RCV-0029/0030 |
| 10 | Shared carton funded: **c4 charged 353.50, c1 0.00 (D3)**. The Admin reverses it (with a reason); it is re-funded for c4's 300.00 only. | RCV-0035 |
| 11 | Finance pays m2 150.00 (partial); the retry is not paid twice. Finance pays m1 450.00 in full; the Admin reverses it; it is paid again. | |
| 12 | Late goods for Omar from m3 complete his order. | |
| 13 | Shipments created:<br>• Omar's credit limit (500.00) blocks him; Turkey cannot override; the Owner approves with a reason;<br>• one manual rate (7.00, with a reason);<br>• fees and discount on one;<br>• both lines of the shared carton. | SHP-00021 … 00031 |
| 14 | Loads:<br>• AIR refused on a SEA load;<br>• one shipment moved between preparing loads;<br>• early close and empty dispatch refused;<br>• dispatched; the Turkey check-in is refused. | SEA-0003, AIR-0004, SEA-0004 |
| 15 | Two Lebanon clerks check in SEA-0003 at the same moment, then again: exactly 10 deliveries and 10 shipping charges. Unload → ready; close while unloading refused. | DEL-0009 … 0018 |
| 16 | Layla: 3 deliveries for driver Fadi, fully paid at the door. A 5.00 extra collection becomes her advance. | DEL-0017/0018/0019 |
| 17 | Omar: **one 50.00 office payment** split oldest-first 39.00 / 6.75 / 4.25. A goods payment of 300.00 does not change the door amounts. Driver Joe collects the rest; the last delivery is partial (PARTIAL), then settled by two clerks at once. | DEL-0009/0010/0011 |
| 18 | Rima (pay before release):<br>• assigning is blocked;<br>• a deposit of 100.00 does not unblock it;<br>• Finance must tick "keep as credit" to take 21.00;<br>• release follows;<br>• the driver collects 21.00 again, which becomes an advance. | CO-0003, DEL-0013 |
| 19 | Tarek pays 80.00 at the door for 60.00: 20.00 becomes an advance, straight into the Lebanon cashbox. | DEL-0016 |
| 20 | Hiba:<br>• failed without a reason is refused; failed → returned;<br>• delayed → rescheduled (needs a date) → delivered;<br>• cancelled;<br>• collecting on a cancelled or returned delivery is refused;<br>• she settles at the office; the retry is fine after the fix (D5). | DEL-0012/0014/0015 |
| 21 | Drivers:<br>• Fadi hands over with 9.00 earnings kept and a 5.00 shortage (Lebanon and Finance refused; Owner allowed);<br>• Joe hands over; the Admin reverses it; he hands over again;<br>• Ali gets a 20.00 advance, repays 5.00, then 10.00 from his hand-over. | handovers |
| 22 | Cash:<br>• expense 15.00;<br>• transfer Lebanon → Turkey 100.00 with a 2.00 fee;<br>• two simultaneous withdrawals (only one passes);<br>• a count shortage of 2.00 approved by the Admin (the counter and the Owner are refused);<br>• a rejected count changes nothing;<br>• a stale count is approved. | |
| 23 | Invoice INV-0001 for Omar: checked line by line, PDF downloaded, a duplicate refused, voided by the Admin, replaced, a second void refused. | INV-0001 |
| 24 | Deposit example on a fresh customer (C-028), and the deposit reversed by the Owner (Finance and Turkey refused). Tarek's collection reversed by the Admin. | CO-0006, SEA-0005 |
| 25 | LBP: a customer account can only be USD; LBP goods funding is refused; an LBP-priced shipment is now refused when it is created (D7). | |
| 26 | **In the browser** (section F): customer C-030 → order → merchant → goods → bulk goods money → shipment on a load → dispatch → check-in → ready → driver → office payment → door collection → driver delivers. | C-030, CO-0008, RCV-0041/0042, SHP-00033, DEL-0021 |

## B. Operational test matrix (summary)

Every check is listed with expected value, actual value and evidence in `evidence/results-0*.json`.

| Area (as tagged in the results files) | Pass | Fail | Unsupported | Observation / info / review |
|---|---|---|---|---|
| A — customers, orders, credit limit (A-customer, A-order, A-credit, C-customer) | 39 | 0 | 0 | 2 |
| B — goods money and merchants (B-goods, B-merchant) | 9 | 2 (D3) | 0 | 0 |
| C — receiving (C-receiving) | 25 | 0* | 0 | 2 |
| D — cash opening, shipments, loads (D-cash, D-shipment, D-load) | 23 | 0 | 0 | 3 |
| E — transport and deliveries created (E-load, E-delivery) | 32 | 0 | 0 | 0 |
| F — delivery outcomes (F-delivery) | 11 | 0 | 0 | 3 |
| 3A — allocation, deposit, release | 12 | 0 | 0 | 1 |
| 3C / 3D — drivers and cashboxes | 14 | 0 | 2 | 1 |
| 3E — invoices and statements | 15 | 2 (D6, deposits rule) | 0 | 1 |
| 3F — currency and precision | 5 | 0* | 2 | 1 |
| Reversals (C-reversal) | 14 | 0 | 0 | 0 |
| 5 / security — roles and permissions | 54 | 0 | 0 | 4 (1 review = open decision #4) |
| 6 — idempotency, concurrency, edge cases | 13 | 0* | 0 | 1 |
| Decision examples (DECISION) | 1 | 0 | 0 | 4 |
| **Total** | **267** | **4** | **4** | **23** |

\* These areas had failures in the first run (D1, D5, D7). They pass on the final replay with the fixes in.

**Supported and verified:**
- every receiving variant and every load lifecycle step;
- the 10 delivery outcomes;
- office-payment allocation;
- driver hand-over with earnings, shortage and advance;
- cash movements, counts, transfers and expenses;
- invoices with void and replace;
- reversals of payment, collection, goods funding, hand-over and deposit;
- duplicate and race protection on payments, collections, check-in, withdrawals and barcodes.

**Unsupported (reported, not invented):**
- LBP customer or driver accounts and exchange rates;
- a cashbox day close / reopen / period lock;
- repaying a driver shortage;
- a credit note for the shipping of cancelled or returned parcels;
- missing/damaged parcel handling (decision #5 from the transformation report).

## C. Financial reconciliation

> The tables below are from the 24 Nov run. The 25 Nov replay (with the shared-carton fixes) is in
> `evidence/reconciliation.json`: 19 accounts, all at 0.00 difference, and 12 of 12 deliveries agree.

The expected ledger was declared (`expectPost`) **before** each action, computed by hand from the documented rules.
`reconcile.mjs` then compares it with the ledger table, account by account and entry type by entry type. A scenario
passes only when the difference is 0.00. The full output is `evidence/reconciliation.json`.

**Global checks:**
- 0 amounts with more than 2 decimals;
- 0 entries in a different currency from their account;
- 0 reversals that do not exactly mirror their original;
- 13 of 13 deliveries agree with their ledger collections.

| Account | Opening | Expected movement | Actual movement | Expected balance | Actual balance | Difference |
|---|---|---|---|---|---|---|
| Cashbox Turkey (USD) | −1000.00 | 1698.00 | 1698.00 | 698.00 | 698.00 | 0.00 |
| Cashbox Lebanon (USD) | 1000.00 | 988.62 | 988.62 | 1988.62 | 1988.62 | 0.00 |
| Customer c1 Layla | 0.00 | −5.00 | −5.00 | −5.00 (credit) | −5.00 | 0.00 |
| Customer c2 Omar | 0.00 | 450.63 | 450.63 | 450.63 | 450.63 | 0.00 |
| Customer c3 Rima | 0.00 | −121.00 | −121.00 | −121.00 (credit) | −121.00 | 0.00 |
| Customer c4 Tarek | 0.00 | 353.00 | 353.00 | 353.00 | 353.00 | 0.00 |
| Customer c5 Hiba | 0.00 | 0.00 | 0.00 | 0.00 | 0.00 | 0.00 |
| Customer c6 Deposit example | 0.00 | 50.00 | 50.00 | 50.00 | 50.00 | 0.00 |
| **Customer C-030 (browser)** | 0.00 | 136.86 | 135.90 | 136.86 | 135.90 | **−0.96 = D8** |
| Merchant m1 Istanbul | 0.00 | 0.00 | 0.00 | 0.00 | 0.00 | 0.00 |
| Merchant m2 Bursa | 0.00 | 250.00 | 250.00 | 250.00 (we owe) | 250.00 | 0.00 |
| Merchant m3 Izmir | 0.00 | 135.50 | 135.50 | 135.50 (we owe) | 135.50 | 0.00 |
| Driver Fadi — cash held | 0.00 | 28.85 | 28.85 | 28.85 | 28.85 | 0.00 |
| Driver Fadi — earnings | 0.00 | −3.00 | −3.00 | −3.00 (we owe him) | −3.00 | 0.00 |
| Driver Fadi — shortage | 0.00 | 5.00 | 5.00 | 5.00 (he owes) | 5.00 | 0.00 |
| Driver Joe — cash / earnings | 0.00 | 0.00 / −9.00 | 0.00 / −9.00 | 0.00 / −9.00 | same | 0.00 |
| Driver Ali — cash / earnings / advance | 0.00 | 0.00 / 0.00 / 5.00 | same | 0.00 / 0.00 / 5.00 | same | 0.00 |

**Totals at the end (USD):**
- outstanding customer debt: **989.53** (Omar 450.63, Tarek 353.00, C-028 50.00, C-030 135.90);
- customer credits/advances: **126.00** (Layla 5.00, Rima 121.00);
- owed to merchants: **385.50**;
- unsettled driver cash: **28.85** (Fadi);
- driver shortages: 5.00; driver advances: 5.00; earnings owed: 12.00.

**Hand check of the Turkey cashbox:**
- −1000 + 2000 + 1000 − 200 − 150 − 450 + 450 − 450 + 100 + 98 − 700 = **698.00**;
- that is: opening, injection, merchant payments, the reversal, the re-payment, the deposit, the transfer in, and the withdrawal;
- inflows minus outflows equals the closing balance.

**Office-payment allocation for Omar (one payment, three deliveries):**

| Delivery | Due | Office credit (oldest first) | Left at door |
|---|---|---|---|
| DEL-0009 | 39.00 | 39.00 | 0.00 |
| DEL-0010 | 6.75 | 6.75 | 0.00 |
| DEL-0011 | 18.00 | 4.25 | 13.75 |

- The credits add up to 50.00: counted once, and the same on every read.
- The door collected 13.75 in total. One of the two simultaneous clerk collections became an advance, never a second
  shipping income.

**Invoice INV-0001 (Omar)** was recomputed independently:

| Line | Amount |
|---|---|
| Shipping (39.00 + 6.75 + 18.00) | 63.75 |
| Goods funded (150 + 600) | 750.00 |
| Commission (1.50 + 6.00) | 7.50 |
| **Grand total** | **821.25** |
| Paid at the door | 13.75 |
| Office shipping payment | 50.00 |
| Office goods payment | 300.00 |
| **Remaining** | **457.50** |

All match the invoice. The ledger says 450.63: the 6.87 difference is the advance from the double collection, which
the invoice ignores under the open deposits/advances rule.

## D. Defect register

| ID | Severity | Defect (root cause) | Reproduce | Status | Regression test |
|---|---|---|---|---|---|
| **D3** | **Critical (money assigned to the wrong customer)** | Company funding of a multi-customer receiving posts the whole invoice value (and commission) to the header customer only. `goodsService` uses `receiving.customerId` and the header value, ignoring the lines. | Shared carton RCV-0035, c4 300.00 + c1 50.00 → fund → c4 +353.50, c1 0.00 | **Fixed 25 Nov** (owner decision: per-customer allocation) | `sharedGoodsAllocation` (unit), `shared-carton-money` (integration) |
| **D6** | High | The invoice for a shipment created from a shared line shows no goods: line shipments have no `receivingId`, so `goodsOwed` skips them. The invoice under-states what the customer owes (c4: goods 0.00 vs 303.00 on the ledger). | Preview an invoice for SHP-00030 | **Fixed 25 Nov**: the invoice finds goods through the line, using the same split; order money is filtered per customer | `shared-carton-money` |
| **D9** | Critical (daily use) | The Receive Goods screen sends a carton total of "0" for a multi-customer carton; the server refused it (GOODS_VALUE_REQUIRED), so shared cartons could not be created from the screen. | Save a multi-customer receiving in the UI | **Fixed 25 Nov**: the total is the sum of the lines | `shared-carton-money` D9 + browser |
| **D10** | High (wrong merchant owed) | The line merchant ("overrides the header merchant") was stripped by the API schema and never stored. | Choose a different merchant on line 2 | **Fixed 25 Nov**: stored; merchant payable split per merchant | `shared-carton-money` D10 |
| D8 | High (lost revenue) | Bulk "We pay the merchant" promises "the standard 1% commission" but the screen sent no percent; the API treats a missing percent as 0%. | Bulk-confirm RCV-0041 → GOODS_CHARGE 95.50, no COMMISSION | **Fixed** (client sends the standard percent, and refuses while it is loading) | verified in the browser: RCV-0042 → COMMISSION 0.40 |
| D7 | High (operations stop) | Customer accounts are USD-only, but a shipment could be priced in LBP. At check-in, `ensureCustomerAccount` throws, and the **whole load** check-in fails for every customer on it. | LBP shipment + USD shipment on one load → 409, 0 deliveries | **Fixed**: refused at shipment creation (`SHIPPING_CURRENCY_NOT_SUPPORTED`) | `acceptance-audit-fixes` D7 |
| D1 | Medium (data integrity) | A receiving could be linked to a merchant order of another merchant: `merchantOrderId` was never validated. | Goods from m2 + m1's merchant order → 200 | **Fixed** (`MERCHANT_ORDER_MISMATCH`) | D1 |
| D5 | Medium (false error after a timeout) | Retrying a successful payment re-ran the overpayment check against the new balance → 422, although nothing was paid twice. | Pay the exact balance, then retry the same request | **Fixed**: returns the recorded payment; the same id on another account → 409 | D5 |
| D4 | Low | Retrying create-shipment with the same request id → 409 SHIPMENT_ALREADY_EXISTS instead of the same shipment. | Replay | **Fixed** | D4 |
| D2 | Low (API only) | A shared receiving whose header customer has no line silently became the first line's customer (that customer's goods were lost). The UI always sends a complete list. | API call with lines [c1] and header c4 | **Fixed** (`HEADER_CUSTOMER_NOT_IN_LINES`) | D2 |
| B1 | Low (known baseline) | Two simultaneous receivings with the same bag number: the second gets a raw 500 instead of DUPLICATE_BAG_NUMBER. Only one is recorded. | `phase-x1` test | Unchanged (baseline) | existing baseline failure |

The fixes change no amount, rule or permission. They only refuse invalid input earlier, or return the
already-recorded result on a retry.

**Tests:**
- Server: 575 pass. The only failures are the 2 known baselines (bag-number race, K18 settlement).
- New: `acceptance-audit-fixes.integration.test.ts`, 5 tests.
- Client: 14 tests pass and the build succeeds.

## E. Security & permissions (verified through direct API calls)

| Action | Owner | Admin | Turkey | Lebanon | Finance | Driver |
|---|---|---|---|---|---|---|
| Read finance accounts / money overview / cash / merchant payables | ✓ | ✓ | ✗ | ✗ | ✓ | ✗ |
| Read the audit log; manage users; approval limits | ✗ | ✓ | ✗ | ✗ | ✗ | ✗ |
| Read customer orders | ✓ | ✓ | ✓ | ✗ | ✗ (decision #4) | ✗ |
| Read deliveries | ✓ | ✓ | ✗ | ✓ | ✗ | own only |
| Read receivings | ✓ | ✓ | ✓ | ✗ | ✗ | ✗ |
| Record customer payments / charges / transfers | ✓ | ✓ | ✗ | ✗ | ✓ | ✗ |
| Reverse (any kind via /reversals) | ✗ | ✓ | ✗ | ✗ | ✗ | ✗ |
| Reverse an order deposit | ✓ | ✓ | ✗ | ✗ | ✗ | ✗ |
| Issue invoices | ✓ | ✓ | ✗ | ✗ | **✗** | ✗ |
| Void invoices, approve cash counts, cash movements | ✗ | ✓ | ✗ | ✗ | ✗ | ✗ |
| Net earnings / shortage / advance in a hand-over | ✓ | ✓ | ✗ | ✗ | ✗ | ✗ |
| Check in a load | ✓ | ✓ | ✗ | ✓ | ✗ | ✗ |
| Create loads, shipments, receivings | ✓ | ✓ | ✓ | ✗ | ✗ | ✗ |
| Set payment rules / credit limit; override credit limit | ✓ | ✓ | ✗ | — | — | ✗ |

**Also verified:**
- Unauthenticated and forged tokens get 401.
- A driver cannot open, collect on, or deliver another driver's delivery, and cannot read accounts.
- Lebanon staff cannot create merchants or orders.
- The person who counted cash cannot approve their own count.
- Every reversal needs a reason of at least 5 characters, is stored in `financial_reversals` with who and why, and
  cannot be reversed twice or itself reversed.

**Points to note (not defects, your choice):**
- Finance cannot issue invoices and cannot read orders.
- The Owner cannot approve cash counts or void invoices; these are Admin-only by default.

## F. Browser evidence

Done by hand in the real UI (http://127.0.0.1:5177 → audit API), switching users, with the database checked after
each step. Screenshots are in `evidence/screens/` (12 files: Owner, Turkey, Lebanon, Finance, driver).

| Step (role) | What happened on screen | Database after |
|---|---|---|
| New customer (Turkey) | Empty name blocked; phone "abc" rejected with a clear message; saved with area, sea rate 5.25; payment-rule fields hidden for Turkey | C-030, Beirut, 5.25, 1 USD account |
| New order (Turkey) | From the profile "New Order" → Order Workspace | CO-0008 |
| Add merchant (Turkey) | Typed "Izmir", ↓, Enter in the searchable picker | merchant order for M-011 |
| Receive goods (Turkey) | Form opened pre-filled (customer, merchant, merchant order); 2 parcels, 4 pieces, 7.4 kg, 95.50 | RCV-0041 linked to the right customer, merchant and order |
| Goods money (Turkey workspace, bulk) | "We pay the merchant … standard 1%" | **no commission → D8 found**; after the fix RCV-0042 posts 0.40 |
| Create shipment (Turkey) | Pre-filled from the queue; preview 7.4 × 5.25 = 38.85; load chosen in the picker (arrived loads disabled with reason) | SHP-00033 38.85 on SEA-0004 |
| Dispatch / arrive (Turkey) | "Mark On the Way", "Mark Arrived" (status only; the toast says Lebanon checks in) | SEA-0004 ARRIVED, not checked in |
| Check in → unload → ready (Lebanon workspace) | Buttons in the queue row | 1 delivery, 1 SHIPPING_CHARGE 38.85 |
| Assign driver (Lebanon) | Dialog suggests the area driver (Fadi) | DEL-0021 assigned |
| Office payment (Finance workspace) | "Customers who owe" shows 174.75 (= 95.50 + 40 + 0.40 + 38.85); 10.00 for Shipping into the Lebanon cashbox | PAYMENT 10.00, cashbox +10.00 |
| Door (Lebanon) | Row shows "28.85 / 10.00 paid at office"; the Collect dialog says "Do not collect this again. Left to collect: 28.85" | COLLECTION 28.85, driver holds 28.85, PAID |
| Driver app (Fadi) | Sees only his jobs; "Cash I am holding 28.85"; shortage 5.00 shown; "10.00 already paid at the office"; Start delivery → Mark delivered | DELIVERED, earning 3.00 |

**UI findings (low, not money):**
- The Customers page shows "Customers who owe: 0" to Turkey staff (they cannot read balances); it should be hidden, not shown as 0.
- An unknown `?queue=` key says "Your role has no Turkey work queues".
- The load page tells Turkey staff that "Mark Arrived" also checks the load in (it does not, for them).
- The goods-value field in Receive Goods has no label for screen readers.
- The Lebanon queue shows an empty arrival date when Turkey marked the load arrived.

## G. Production readiness

| Classification | Items |
|---|---|
| **Safe to deploy (verified)** | Office-payment allocation and door amounts; collections, overpayment → advance; driver scoping; load check-in idempotency and close rules; credit-limit and pay-before-release controls; merchant payments and their limits; reversals and their audit; cash counts and approvals; race protection on money; the D1, D2, D4, D5, D7 and D8 fixes. |
| **Blocked by critical defects** | None open. D3, D6, D9 and D10 were fixed on 25 Nov and re-verified, including a full audit replay. |
| **Blocked by business-rule decisions** | The deposit allocation rules (DEPOSIT_ALLOCATION_RULES.md, decisions A–C); credit notes for cancelled/returned shipping (H-3); driver shortage repayment (H-4). |
| **Known limitations** | USD-only customer and driver accounts, no exchange rates; no cashbox day close or period lock; last-write-wins on simultaneous edits of a customer; exact duplicate customers allowed (warning only); the bag-number race 500 (baseline). |

Recommendation (updated 25 Nov): **do not deploy yet.**
- H-1 (shared cartons) is decided and done.
- Approve the deposit rules (decisions A–C); I implement them with tests and re-run this audit (about 10 minutes, fully
  scripted).
- Then deploy.

## H. Decisions needed from you

1. ~~**Goods money on a shared carton (D3/D6).**~~ **Decided 25 Nov: per-customer allocation (Option A). Implemented.**
   - **Option A (recommended).** Split the funding by line. Each customer is charged their own line's goods value plus
     commission. The merchant is owed the total. The invoice shows each customer's own goods.
     - Consequence: correct per-customer debts.
     - Partial funding of a shared carton would have to be entered per line.
   - **Option B.** Forbid "We pay the merchant" on shared cartons. Each customer's goods must then be received
     separately.
     - Consequence: simpler, but less flexible at the warehouse.
2. **Deposits and door overpayments.** You approved applying deposits to outstanding charges. The exact rules are in DEPOSIT_ALLOCATION_RULES.md, awaiting decisions A–C.
   - **What happens today** (reproducible on C-028):
     - Steps: deposit 100.00, then shipping 50.00. The ledger then shows the customer **in credit by 50.00**.
     - The door still asks for **50.00**.
     - The invoice says **50.00 remaining**.
     - Recording the 50.00 at the office is refused (CUSTOMER_OVERPAYMENT) unless "keep as credit" is ticked.
     - On Rima this led the driver to collect the 21.00 a second time; it was booked as an advance.
   - **Option A (recommended).** Treat ADVANCE credits (deposits, door overpayments) like office payments.
     - They reduce what is left at the door, oldest delivery first, and count as "paid" on the invoice.
     - The overpayment check already uses the full balance, so it becomes consistent.
   - **Option B.** Keep deposits for goods only. Show them as "deposit held" on the invoice and at the door, and allow
     office shipping payments without "keep as credit" when the only credit is a deposit.
   - Both change financial calculations, so neither was implemented.
3. **Shipping charge of cancelled / returned parcels.** It stays on the customer (Hiba was charged 11.00 for a
   cancelled parcel and paid it). Should cancelling before delivery reverse the charge, or should an Admin credit note
   exist?
4. **Driver shortage repayment.** A shortage (Fadi 5.00) can be recorded but never repaid or written off. I propose a
   "repay shortage" (cash into a cashbox) and a "write off" (Admin, with a reason).
5. **Cashbox day close.** There is no close, reopen or lock; back-dated entries stay possible. Should there be a daily
   close that blocks entries before the close date?
6. **Cash-count approval** applies the difference recorded at count time, even if cash moved since. Should the count
   be re-checked at approval?
7. **Collecting on a fully paid delivery** (or one paid at the office) is accepted and booked as an advance. Should
   the driver app refuse it unless a manager approves?
8. **Roles.**
   - Should Finance issue invoices and read orders?
   - Should the Owner approve cash counts and void invoices?
9. **Duplicate customers** (same name and phone) are allowed with a warning. Should the server refuse them?
10. **LBP.** Do you want LBP customer accounts (and a rate source), or is USD-only the intended policy?
11. (Carried over) Linking another **customer's** merchant order is still allowed, and was observed again. Should it be
    refused? (The merchant-mismatch case is now refused.)

## Evidence index

| File | What it holds |
|---|---|
| `evidence/00-baseline.txt` | isolation proof and starting balances |
| `evidence/journal.ndjson` | every call, user, status, id and check, in order |
| `evidence/results-01…05-*.json` | the test matrix with expected / actual / evidence |
| `evidence/reconciliation.json` | per-account, per-type and per-delivery reconciliation |
| `evidence/phase05-raw.json` | raw invoice previews (Omar, Tarek, Rima) |
| `evidence/invoice-c2.pdf` | the issued invoice PDF |
| `evidence/screens/*.png` | browser screenshots per role |
| `runner/` | the scripts that reproduce all of the above (`reset-db.sh`, `01…05`, `reconcile.mjs`, `ui-expected.mjs`, `capture-screens.mjs`) |
