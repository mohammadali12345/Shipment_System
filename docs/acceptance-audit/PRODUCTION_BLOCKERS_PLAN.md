> **Status, 27 Nov 2026: all four blockers implemented** with the decisions approved that day: the recommended
> options, plus cash shortage = expense / overage = other income / 24-hour window, driver acknowledgement with no cap,
> and Finance reading deliveries and drivers. Commit f779340.
> - Kept as before: count approval stays Admin-only (K5).
> - Not implemented: the database trigger safety net. The lock is enforced centrally in the application's single ledger
>   writer and in the reversal writer.

# Production blockers — implementation plan (for your decision)

Status: **plan only. No financial rule below is implemented.** Each section gives what exists today (from the code),
the proposed behaviour, permissions, ledger postings, reversals and edge cases. The decisions you need to make are
marked **[Decision]**; where I have a recommendation it is marked *(recommended)*. Nothing is decided by default.

Conventions used below (as in the existing ledger): one entry per account, balance = debit − credit.
- Cashbox positive = cash in the box.
- Driver MAIN positive = customer cash the driver holds.
- DRIVER_SHORTAGE positive = what the driver still owes.
- DRIVER_EARNINGS negative = what the company owes the driver.
- Customer positive = the customer owes the company.

---

## 0. Decisions that cut across all four blockers (answer these first)

**X1 — How company losses appear in the accounts.**
Today the company-profit report (`reportService.ts`, "company-profit") counts:
- shipping collected and payments marked shipping;
- commission earned (when the funding is posted);
- operating expenses (Expense records).

It does **not** see:
- **commission given back on goods returns.** It is posted as a customer `ADJUSTMENT`, so "commission earned"
  stays overstated after a refund;
- **company write-offs of goods refunds** (D1 "company absorbs"), which show as a customer credit only;
- **cash-count shortages and overages**, which show as a cashbox `ADJUSTMENT` only;
- **driver shortages written off**, which have no process yet (blocker 3).

Options:
- a. *(recommended)* Every company loss is also recorded as an **Expense** record with its own category (new
  categories: `CASH_DIFFERENCE`, `DRIVER_SHORTAGE_WRITE_OFF`, `GOODS_REFUND_WRITE_OFF`). It then appears in expense and
  profit reports. Commission refunds reduce "commission earned" in the profit report.
  - The cash-count overage question remains: either negative expense or "other income" — **X1b**.
- b. Keep the losses as ledger adjustments only, and add a separate "losses and adjustments" section to the profit
  report.
- c. Leave the reports as they are (not recommended: profit would be overstated).

**X2 — Business day and time zone.** Asia/Beirut is used today for dashboards.
- a. One business day for every cashbox, Asia/Beirut, midnight to midnight *(recommended: simplest; Turkey and
  Lebanon are in the same zone most of the year)*.
- b. Each cashbox uses its own local day (Turkey: Europe/Istanbul).

**X3 — Who approves what.** Today `finance:approve` (count approvals) is held by the Admin by default; the Owner does
not have it.
- For each new action below, confirm the proposed role: Admin, Owner, Finance, or a combination.

---

## 1. Daily cashbox closing and period locks

**Today:**
- There is no day close and no lock.
- These accept dates in the past, so a day already counted can still change:
  - cash movements: any date up to 36 h ahead (`cashControlService.ts:58`);
  - finance payments (`zBusinessDate`, from 2020 to +1 day);
  - expenses (`expenseDate`);
  - transfers (`transferredAt`);
  - hand-overs (`handedOverAt`);
  - cash counts (`countedAt`).
- The audit marks closing, reopening and period locks as UNSUPPORTED.

**Proposed behaviour:**
1. **Close a cashbox day.**
   - Finance, or the proposed role, presses "Close day" for one cashbox and one date.
   - The system records a **day-close snapshot** in a new table `cashbox_day_closes` (additive migration):
     - opening balance (the previous close);
     - money in and money out that day, by type;
     - the closing balance;
     - the cash count used;
     - who closed it and when.
2. **Requirements to close** — [Decision **C1**]:
   - a. a cash count of that day exists and is MATCHED or APPROVED, and its counted amount equals the closing
     balance *(recommended)*;
   - b. a count is optional.
3. **Order** — [Decision **C2**]:
   - a. days close in order: day N needs day N−1 closed, or no activity on it *(recommended)*;
   - b. any day can be closed.
4. **Lock.** Once day D is closed for a cashbox, **no ledger entry on that cashbox may be dated D or earlier**.
   - It is enforced in one place: the ledger write, which every service uses, plus the reversal mirror writer. That
     covers payments, collections, deposits, expenses, transfers, hand-overs, cash movements, goods refunds and
     driver legs.
   - A database trigger repeats the check as a safety net. *Technical choice, no decision needed.*
5. **Scope of the lock** — [Decision **C3**]:
   - a. cashbox entries only *(recommended)*. Customer, merchant and driver entries that do not touch cash are always
     dated "now" except a few back-datable ones. Those few back-datable ones are refused if they carry a cash leg
     into a closed day;
   - b. every account: nothing dated in a closed day at all.
6. **Late entries** — [Decision **C4**]. Money that was really received on a closed day but recorded late:
   - a. it is posted on the **current** open day, with a note "belongs to D (late entry)" and shown in the next close
     *(recommended)*;
   - b. the day must be reopened first.
7. **Reopen** — [Decision **C5**: who? Admin only *(recommended)*, or Admin/Owner].
   - It needs a written reason, and reopens that day and every later closed day of that cashbox.
   - The original close snapshot is kept (marked reopened). A new close creates a new snapshot.
   - Nothing in the ledger is changed by closing or reopening.
8. **Reversals.** They are dated when they are made (existing rule), so they never land in a closed day and are not
   blocked by a close.
9. **Unclosed days** — [Decision **C6**]. Should the Finance workspace flag days left unclosed after N days? Should
   anything be blocked when many days are left open? *(recommended: flag only.)*

**Ledger postings:** none. Closing is a control record.

**Edge cases covered by tests:**
- two people closing the same day at once (one close);
- a posting racing a close (row lock on the cashbox, so the posting either lands before the close or is refused);
- a back-dated expense into a closed day is refused;
- a transfer between two cashboxes where one side is closed is refused;
- reopen, then re-close with a different total;
- a day with no activity;
- the first day (no previous close);
- a reversal of an entry from a closed day (dated today, allowed).

---

## 2. Stale cash-count approvals and shortage/overage accounting

**Today:**
- A count stores the system balance at the moment it is recorded and the difference. The difference posts only when
  someone else approves it (four-eyes; the Admin may approve their own).
- On approval, one cashbox `ADJUSTMENT` is posted, dated "now".
- Pending counts never expire, there is no one-per-day rule, and `countedAt` can be any date.
- The audit OBSERVATION: a count approved after more cash moved still posted the earlier difference.

**What "stale" really means:**
- The difference is measured against the system balance at the moment the count is entered. Posting that same
  difference later is arithmetically correct, *provided the cash was counted at the moment it was entered*.
- The risk is a count typed in later than it was made, or a count left pending for days while the box keeps moving.

Proposed:
1. `countedAt` is always the moment of entry (no free date). This removes the mismatch. *(recommended, no policy
   impact)*
2. **Stale rule** — [Decision **K1**]:
   - a. a pending count older than **N hours** (you choose N, e.g. 24) cannot be approved; the screen asks for a new
     count, and the old one is marked EXPIRED with the reason kept *(recommended)*;
   - b. approval is allowed at any age, but the approver sees how much cash moved since, and must tick "I confirm the
     difference still stands";
   - c. keep as today.
3. **One count per cashbox per day** — [Decision **K2**]: only the latest count is used for the close; earlier ones
   stay in history *(recommended)* / a strict one per day.
4. **Accounting of the difference** — depends on X1 and [Decision **K3**]:
   - Shortage (cash missing), cashbox credit:
     - a. company loss: Expense `CASH_DIFFERENCE` *(recommended with X1a)*;
     - b. charged to the responsible cashier: a new employee receivable, repaid or deducted from salary. That needs
       its own rules, like a driver shortage.
   - Overage (extra cash), cashbox debit: kept as "other income", or held as a "cash over" balance to be explained
     (X1b).
5. **Small differences** — [Decision **K4**]: should differences under a threshold be auto-approved? *(recommended:
   no; every difference is approved by someone else.)*
6. **Approver** — [Decision **K5**]: Admin only (today), or also the Owner.

**Postings when approved (with X1a, K3a):**
- Shortage of X:
  - cashbox `ADJUSTMENT` credit X;
  - an Expense record (category `CASH_DIFFERENCE`, reference: the count) **without a second cash leg**. The Expense
    record is for reporting only; the cash already left through the adjustment.
- Overage: cashbox `ADJUSTMENT` debit X, plus the X1b treatment.
- Reversal (existing audited reversal):
  - mirrors the adjustment;
  - voids the linked Expense;
  - re-opens nothing. A new count is required.

**Edge cases:**
- approving after the day was closed. The count belongs to the day being closed, so a close needs its count decided
  first (C1);
- two approvers at once (already handled);
- a count on a cashbox in another currency;
- a count while a hand-over is in progress;
- a shortage larger than the cash in the box.

---

## 3. Driver shortage repayments, earnings deductions and write-offs

**Today:**
- A hand-over can record a shortage explicitly, with a reason. It posts driver MAIN credit and DRIVER_SHORTAGE
  `SHORTAGE` debit.
- Shortages are never netted with earnings automatically.
- There is **no** repay action, **no** deduction from earnings or payout, and **no** write-off.
- The audit marks this UNSUPPORTED: driver d1 has a 5.00 shortage that cannot be cleared.

**Proposed actions** (a new "Shortage" panel on the driver page):

1. **Driver repays in cash.**
   - Postings:
     - cashbox `REPAYMENT` debit X;
     - DRIVER_SHORTAGE `REPAYMENT` credit X.
   - X is capped at the shortage outstanding. Idempotent.
   - Who: Finance (`handovers:write`) — [Decision **S1**].
2. **Deduction from earnings owed.** No cash moves.
   - Postings:
     - DRIVER_EARNINGS debit X (the company owes the driver less);
     - DRIVER_SHORTAGE credit X.
   - X is capped at both the shortage and the earnings owed.
   - [Decision **S2**] Who approves:
     - a. Admin/Owner (`handovers:net`, as for keeping earnings back today) *(recommended)*;
     - b. Finance.
   - [Decision **S3**] Does the driver have to acknowledge the deduction, recorded as a tick and a name? Is there a
     maximum per payout, for example a percentage of earnings?
3. **Deduction at payout.** When earnings are paid out, the payout screen offers "deduct shortage". It posts as
   action 2 plus the normal payout of the remainder. This is the same rule as S2; no separate decision.
4. **Write-off.**
   - Postings:
     - DRIVER_SHORTAGE `ADJUSTMENT` credit X;
     - the X1 treatment (Expense `DRIVER_SHORTAGE_WRITE_OFF`, no cash leg).
   - [Decision **S4**] Who: Admin only *(recommended)*, or Admin/Owner. A reason is required.
5. **A shortage recorded by mistake** — [Decision **S5**]:
   - a. corrected by the audited reversal of a single "shortage line", which puts the amount back on cash held
     *(recommended)*;
   - b. only by reversing the whole hand-over (today).
6. **Reversals.** Every action above gets an audited reversal kind (mistakes only, with a reason, never twice). The
   dependency check stops a reversal that would leave a balance outside its range.

**Edge cases:**
- partial repayments;
- repayment larger than what is outstanding (refused);
- deduction when no earnings are owed (refused);
- a driver with both an advance and a shortage (kept separate unless you decide otherwise — [Decision **S6**]:
  should a single repayment be split between advance and shortage? *recommended: no, each is recorded separately*);
- a driver deactivated with a shortage outstanding (shown in the Finance queue);
- a cashbox day closed (blocker 1 applies to the cash leg).

---

## 4. Finance workspace for approved merchant refund claims

**Today:**
- Finance may record merchant settlements on approved refunds (refinement 2), but only through the API. The goods
  return panel is in the Turkey receiving drawer, which Finance cannot open.

**Proposed** (no new accounting; it uses the existing goods-return service and its rules):
1. A Finance queue, **"Merchant refunds to collect"**, under `finance:read`:
   - approved claims not fully settled, with merchant, customer, return number, outstanding amount, age and physical
     status;
   - the count appears on the Finance workspace.
2. A row opens a Finance-side panel. It offers:
   - "Merchant refunded" (deduction or cash, cashbox select);
   - for Admin/Owner only: "Merchant will not repay", the physical-receipt exception, and Re-open.
   - The rules stay the same: the goods must be received by the merchant unless an exception is recorded, a deduction
     never takes the merchant below zero, and a refund is never above the claim.
3. On the **merchant page**: "Open refund claims" (memo, not a balance) next to "We owe this merchant".
   - [Decision **M1**] Should open claims also print on the merchant statement as a memo line? *(recommended: yes,
     clearly marked "not yet settled".)*
4. [Decision **M2**] Should claims older than N days be highlighted for follow-up? *(recommended: yes, 30 days.)*

**Edge cases:**
- a claim settled by another user while the list is open (refresh, plus a clear refusal);
- a merchant in another currency;
- a deduction larger than what we owe (refused, with the message).

---

## 5. Bag-number concurrency failure — fixed (no business rule involved)

**Cause:**
- The duplicate check runs before the insert, so two simultaneous receivings with the same bag number could both
  pass it.
- The database's unique index correctly let only one in. The other request failed with a raw database error instead
  of the clear `DUPLICATE_BAG_NUMBER` refusal. The HTTP layer already translated it, but the service did not.
- No duplicate was ever stored.

**Fix** (`receivingService.ts`):
- The database refusal is translated into the same 409 `DUPLICATE_BAG_NUMBER` message, naming the receiving that
  won.
- The same request sent twice at once returns the receiving already recorded.
- The creation audit record is now written inside the transaction. Before, a receiving that failed after its row was
  inserted could leave an audit entry behind.

**Tests:**
- the previously failing test now passes;
- new: five receivings racing for one bag number across five customers (one created, four clear refusals, exactly
  one audit record);
- new: the same request twice at once (one receiving);
- new: receivings without a bag number never clash.
- The concurrency file was run 3 times: 17/17 each time.

---

## Order of work once you decide

1. X1–X3, then blocker 2 (counts, with the expense treatment) and blocker 1 (day close), which depends on counts
   (C1).
2. Blocker 3 (driver shortages).
3. Blocker 4 (Finance claims workspace). It needs no new decision except M1 and M2, and can start first if you
   prefer.

Each step: regression tests, then a full audit replay from an empty database with independent reconciliation. The
audit gets new phases for the day close, counts, shortages and claims. Local only; no push, deploy or production
migration.
