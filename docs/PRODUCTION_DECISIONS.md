# Production decisions D-1 to D-9

Prepared 17/10/2026. Companion to `docs/PRODUCTION_READINESS_AUDIT.md` (section 14) and `docs/PRODUCTION_REMEDIATION_PLAN.md`.

**Nothing here is approved policy.** Every "recommended option" is a proposal from the architect. No rule, financial calculation or password has been changed. Please answer each decision (the approval boxes at the end of each one), then I will build only what you approve.

The original wording below is copied from the audit report, section 14 (the first column is the decision, the second is the audit's original recommendation, kept unchanged).

| # | Original decision in the audit | Original recommendation in the audit |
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


## Status after implementation (18/10/2026)

| # | Decision | Built | Where to see it |
|---|---|---|---|
| D-1 | Audited reversals | Yes (collections, payments, expenses, transfers, hand overs, goods funding, advances, repayments, driver cash). Not built, awaiting your rule: reversing shipping charges and additional fees, and a goods choice with nothing posted. | `phase-y2`, `FINANCIAL_DEFINITIONS.md` |
| D-2 | Block invalid operations | Yes: cash never below zero, merchant never paid more than owed, customer credit only when confirmed, configurable approval limit (**no limit was invented; none is set**). Merchant advance payments are blocked until you define the process. | `phase-y1` |
| D-3 | Cash control | Yes: opening balance, injections, withdrawals, counts, approvals | `phase-y3` |
| D-4 | Invoice void | Yes (void with reason, replacement link; the saved copy is untouched) | `phase-z3` |
| D-5 | Delivery states | Yes (Delayed, Rescheduled, Cancelled, Returned with reasons; money is changed only by reversals) | `phase-z2` |
| D-6 | Passwords | Yes in the software (unique passwords, forced change, lockout). **Rotating the real accounts is not done** and needs your approval. | `phase-x3` |
| D-7 | Zero goods value | Yes (above zero, or the explicit "No goods value" box); customer export limited to Admin, Owner, Finance | `phase-z1` |
| D-8 | Hosting | **Not answered.** Staging files are prepared; nothing was bought or deployed. | `STAGING_DEPLOYMENT_PLAN.md` section 0 |
| D-9 | Weights | Yes (0.01 input, 3 decimals stored, exact arithmetic, billing formula unchanged and documented) | `BILLING_FORMULA.md` |

Open questions raised later are at the end of this file (Q-1 and Q-2).

---

## Summary table

| # | Topic | Blocks staging? | Blocks real production? | My recommended answer (proposal only) |
|---|---|---|---|---|
| D-1 | Correcting money mistakes | No (testers can live without it for a week, but they will ask) | **Yes** | Audited reversals, never delete |
| D-2 | Money limits | No (basic non-negative checks are safety fixes, not policy) | **Yes** | Soft-block with reason and approval; hard-block nonsense |
| D-3 | Cashbox funding and counting | No | **Yes** | Opening balance, injections, daily count, approved adjustments |
| D-4 | Invoice void / credit note | No | Before the first real invoice is sent to a customer | Void with link to replacement |
| D-5 | Delivery states and money | No | **Yes**, unless you accept manual handling by notes | Delayed, Returned, Cancelled with reasons; money only through D-1 reversals |
| D-6 | Passwords | **Yes** | **Yes** | Unique passwords, forced change at first login, lockout |
| D-7 | Zero goods value; Turkey export | No | No (but decide before launch) | Value above zero unless ticked; export restricted |
| D-8 | Hosting | **Yes** (a place is needed) | **Yes** | Staging first; production later on the same stack |
| D-9 | Weight precision | No | Before invoices are issued for real | Accept 0.01 input, store 3 decimals, bill on exact weight |

---

## D-1. How are money mistakes corrected?

**1. Original question.** "How are money mistakes corrected?"

**2. In simple business language.** Today, if someone types 1,000 instead of 100 in a payment, a collection, an expense or a hand over, nobody can fix it: there is no edit, no delete and no "undo". In a real company you need a safe way to fix a mistake, and the books must still show that a mistake happened and who fixed it.

**3. Options.**
- A. Keep as is (no corrections). Not workable for real operations.
- B. Let authorised people edit or delete the wrong record.
- C. **Audited reversal**: the wrong entry stays; a new linked entry cancels it ("reversal"), with a reason, who asked and who approved. If a corrected amount is needed, a new correct entry is made.
- D. Reversal only for some record types (for example payments and expenses) and nothing for others.

**4. Advantages and disadvantages.**

| Option | Advantages | Disadvantages |
|---|---|---|
| A | Nothing to build | Typos are permanent; staff invent workarounds |
| B | Simple for users | Destroys history; breaks audit trail, reports and invoices already issued; unacceptable for money |
| C | Full history; reports net out correctly; every correction is explainable; matches accounting practice | More work to build and test; staff need a little training |
| D | Less to build | Gaps: some mistakes still cannot be fixed |

**5. Recommended option: C, for every money record.** Customer payments, collections, merchant payments, expenses, hand overs, advances and pay-backs, transfers, goods confirmations (including the commission on them), and also the commission waiver and invoice void (D-4) in the same design.

Proposed rules (all need your approval):
- A reason is mandatory. The original record is never changed or deleted.
- A person with the "can request reversal" right asks; Owner or Admin approves (or, if you prefer, Owner/Admin can do it in one step).
- A reversal cannot be done while later records depend on the original (for example a collection that was already handed over: reverse the hand over first). The screen explains what must be reversed first.
- A correction is "reverse, then enter the right amount again".
- The reversal is dated on the day it is made (so closed days do not change) and shows the original date.

**6. Effect on accounting, operations and permissions.**
- Accounting: reversal entries are the opposite of the original, linked to it. Reports must add reversals so totals are right (for example a reversed collection lowers "shipping collected"; a reversed commission lowers "commission earned"). Customer, merchant, driver, employee and cashbox balances move back correctly.
- Operations: delivery payment status and amount collected are recalculated when a collection is reversed; a reversed goods confirmation lets the receiving be confirmed again.
- Permissions: a new right "Reverse financial records" (Owner and Admin by default; the Admin can grant it).

**7. Blocks production?** Yes. It does not block the staging week (testers' mistakes are disposable), but real money must not start without it.

**8. What I need you to approve.**
- [ ] Option C (audited reversal) instead of edit/delete.
- [ ] Who may reverse: Owner and Admin only / also Finance (with Owner approval) / other: ______
- [ ] The rule that a reversal is dated today and linked to the original.
- [ ] That a record with later dependants must have those reversed first.

---

## D-2. Cash below zero and merchant overpayment: warn or block?

**1. Original question.** "Cash below zero and merchant overpayment: warn or block?"

**2. In simple business language.** The system lets a cashbox go below zero (you cannot hold minus cash) and lets you pay a merchant far more than you owe. In testing, one payment of 999,999 was accepted and the cashbox went to −979,134. A typo or a bad actor can do this silently.

**3. Options.** For each of the three situations below choose: allow / warn only / block unless approved / block always.
1. Cashbox would go below zero when paying out, transferring out or recording a cash expense.
2. A payment to a merchant larger than what we owe them.
3. A customer pays more than they owe (this becomes a credit).
4. Optional: a size limit per transaction, per role (for example Finance up to a set amount; above it the Owner must approve).

**4. Advantages and disadvantages.**

| Choice | Advantages | Disadvantages |
|---|---|---|
| Allow (today) | Never stops work | Silent errors and fraud |
| Warn only | Easy | People click through |
| **Block unless approved with a reason** | Real work continues when it is genuine (for example cash really was paid from a pocket before the cashbox was funded); every exception is recorded and visible | An approver must be reachable |
| Block always | Strongest | Real situations stop the business (for example a cashbox not yet funded, see D-3) |

**5. Recommended option.**
- Always blocked (technical safety, not policy): zero or negative amounts, amounts with more than two decimals, absurd sizes beyond what the database can hold. These I would fix without asking.
- Cashbox below zero: **blocked unless Owner/Admin approves with a written reason**; the approval is saved. Because cashboxes are not yet funded (D-3), this only becomes strict after opening balances exist.
- Merchant overpayment: **blocked unless approved with a reason**; the extra becomes a visible "paid in advance to merchant".
- Customer overpayment: **allowed but warned**; the screen shows "this will become a credit of X"; a later refund uses D-1 reversal or a refund entry.
- Optional approval threshold: a number you choose in Settings (in USD); above it the Owner/Admin approves. Suggested only if you want it: I need the amount from you.

**6. Effect.**
- Accounting: no new accounts; exceptions are flagged entries (who approved, why). Overdrawn cash can still occur only by approval.
- Operations: a payer sometimes needs to call the Owner/Admin; the screen should say plainly why it stopped.
- Permissions: new right "Approve exceptions to money limits" (Owner, Admin; configurable).

**7. Blocks production?** Yes for real operations; no for staging (the basic safety checks are in the staging fixes).

**8. What I need you to approve.**
- [ ] Cashbox below zero: allow / warn / block unless approved (recommended) / block always.
- [ ] Merchant overpayment: allow / warn / block unless approved (recommended) / block always.
- [ ] Customer overpayment: allow with warning (recommended) / block.
- [ ] Optional approval threshold: none / amount: ______ USD.
- [ ] Who may approve: ______

---

## D-3. How does cash enter a cashbox, and how is a cashbox counted?

**1. Original question.** "How does cash enter a cashbox, and how is a cashbox counted?"

**2. In simple business language.** Today the only way money gets into a cashbox is a payment or collection. There is no "opening balance", no "the owner put 5,000 in the box", and no way to count the physical cash and compare it with the system. The TRY and LBP boxes cannot receive money at all, so they only go negative. A manager's most useful daily check, "does the cash in the drawer equal the system?", does not exist.

**3. Options.**
- Funding: (a) none (today); (b) a one-time **opening balance** per cashbox when you go live; (c) a typed **cash injection** (owner or partner puts money in) and **withdrawal** (owner takes money out), each with reason, date, who, and a clear label that it is **not income and not an expense**; (d) both b and c.
- Counting: (a) none (today); (b) a **count** entry: counted cash against system cash; the difference is recorded as a variance and moves nothing; (c) count plus an **adjustment** the Owner approves that posts the difference with a reason.
- Where does a shortage or overage go? (i) a "cash difference" cost or gain line in reports; (ii) charged to a named person (driver or employee) as a receivable; (iii) left open until investigated.

**4. Advantages and disadvantages.**

| Choice | Advantages | Disadvantages |
|---|---|---|
| Opening balance + injection + withdrawal | Makes cashbox figures real; allows the D-2 cash floor to work; supports TRY and LBP boxes | Needs a clear rule that these are not income |
| Count record only | Safe, nothing moves | Differences stay as notes; the system never matches reality |
| Count + approved adjustment | System and reality are brought together with an audit trail | The accounting treatment of the difference is a policy you must choose |

**5. Recommended option.**
- Opening balance (one per cashbox, dated at go-live, Owner/Admin only, can only be reversed via D-1).
- Cash injection and withdrawal as separate typed entries with a mandatory reason.
- A daily count entry per cashbox; the system shows expected cash, counted cash and the difference. A difference is saved as a variance record (visible on Money Overview and in a report).
- Adjustment to fix a variance: Owner/Admin approval with reason; it posts to a clearly named "Cash difference" account (a cost if short, a gain if over) unless you decide otherwise. When the difference is traced to a person it can instead be moved to that person's balance (driver shortage already exists for drivers).
- Transfers between cashboxes stay as they are (same currency).

**6. Effect.**
- Accounting: new entry types (opening balance, injection, withdrawal, cash adjustment); none of them is income or expense except an approved "cash difference" if you choose that; existing balances and history are untouched.
- Operations: a daily five-minute count per box; staff need to be told how to do it.
- Permissions: new rights "Fund or withdraw cashbox" and "Count cashbox" and "Approve cash adjustment".

**7. Blocks production?** Yes for real operations (without it the cash numbers cannot be trusted and D-2 cannot work). Not for staging.

**8. What I need you to approve.**
- [ ] Opening balance entry: yes / no.
- [ ] Injection and withdrawal entries: yes / no; who may use them: ______
- [ ] Daily count with variance record: yes / no; who counts: ______
- [ ] Treatment of an approved difference: "Cash difference" cost/gain line (recommended) / charge to a person / other: ______
- [ ] Existing cashbox balances at go-live: confirm that the opening balance entry will be made by the Owner.

---

## D-4. Invoice void or credit note?

**1. Original question.** "Invoice void or credit note?" (In the audit, finding M-6: invoices cannot be voided or credited; a wrong invoice stays in the list.)

**2. In simple business language.** A saved invoice can never be edited (this is deliberate, so a reprint is always identical). If an invoice was made by mistake, the only thing you can do today is make a new one, and the old one still shows in the list as if valid.

**3. Options.**
- A. Keep as is.
- B. **Void**: mark the invoice as cancelled with a reason; the replacement invoice is linked.
- C. **Credit note**: a separate document that reduces the amount of an invoice (used when part of an invoice is wrong or after a discount).
- D. Both B and C.

**4. Advantages and disadvantages.**

| Option | Advantages | Disadvantages |
|---|---|---|
| A | No work | Confusing duplicates |
| B | Simple; matches the audit; the old invoice stays visible, marked VOID | Does not handle "partly wrong" invoices |
| C | Handles partial corrections and discounts | More documents and rules; needs numbering and a money effect decision |
| D | Complete | Most work |

**5. Recommended option: B now, C later only if you need it.** The voided invoice stays in the list and its PDF shows a clear VOID marker; the invoice number is never reused; the replacement invoice shows "replaces INV-000x". Voiding posts no money (invoices post none).

**6. Effect.**
- Accounting: none (invoices are documents; money lives in the ledger).
- Operations: staff void instead of ignoring a wrong invoice.
- Permissions: the right to void follows the invoice rights (Owner and Admin).

**7. Blocks production?** Not strictly. It should be decided before the first real invoice is given to a customer.

**8. What I need you to approve.**
- [ ] Option B (void with link to replacement).
- [ ] Do you need credit notes now: yes / no / later.

---

## D-5. Delivery states: cancelled, returned, delayed, rescheduled, and what happens to collected money?

**1. Original question.** "Delivery states: cancelled, returned, delayed, rescheduled, and what happens to collected money?" (Audit workflow scenario G and finding H-6.)

**2. In simple business language.** A delivery today can only be Ready, Assigned, Out for Delivery, Delivered or Failed. Real life has more: the customer is away and asks for tomorrow (delayed or rescheduled); the customer refuses or cancels; the parcel goes back (returned). The system also has no rule for money already collected on a delivery that is later cancelled or returned.

**3. Options.**
- States: add some or all of Delayed (with reason and new date), Rescheduled, Cancelled, Returned.
- Money for a cancelled or returned delivery: (a) nothing is automatic; a person uses the D-1 reversal to refund a collection and decides about the shipping charge; (b) automatic refund and automatic waiver of the charge (not recommended); (c) charge is kept (storage or return fee) by decision of the Owner.
- Shipping charge already posted at arrival: keep it, or waive it by an approved reversal.

**4. Advantages and disadvantages.**

| Choice | Advantages | Disadvantages |
|---|---|---|
| Add Delayed/Rescheduled only | Easy, no money effect | Cancellations and returns still unsupported |
| Add Cancelled and Returned with money handled by D-1 reversals | Every money effect is deliberate and audited | A person must act on each case |
| Automatic refunds and waivers | Fast | Dangerous; hides decisions; invents financial policy |

**5. Recommended option.** Add **Delayed** (with a reason and a new date), **Cancelled** and **Returned** (each with a mandatory reason and a manager approval). They never move money by themselves. If money was collected, the screen tells the user to do a reversal (D-1) and, separately, the Owner decides whether the shipping charge is kept or waived (also by reversal). A failed delivery stays as today (reason, then reassign).

**6. Effect.**
- Accounting: no automatic postings; all money effects flow through reversals (D-1). Reports need to exclude cancelled deliveries from "waiting" figures.
- Operations: driver and Lebanon screens get the new states; the driver may mark Delayed or Failed with a reason, but Cancelled and Returned need an office user.
- Permissions: cancelling and returning need the approval right.

**7. Blocks production?** Yes for real operations, unless you accept handling cancellations and returns outside the system (for example by notes) for the first period; then it becomes a risk you explicitly accept.

**8. What I need you to approve.**
- [ ] Which states: Delayed / Rescheduled / Cancelled / Returned (tick the ones you want).
- [ ] Money rule: nothing automatic, handled by reversals (recommended) / other.
- [ ] Shipping charge on a cancelled or returned delivery: decided case by case by the Owner (recommended) / always kept / always waived.
- [ ] Who may cancel or return: ______

---

## D-6. Passwords: who sets the new passwords and should staff change their own?

**1. Original question.** "Passwords: who sets the new passwords and should staff change their own?"

**2. In simple business language.** Six of eight accounts, including the Owner and the Admin, use one shared password that is written in the project documentation and in a file in the project folder. Anyone who ever saw it can sign in. Staff also cannot change their own password today. You earlier ruled that existing usernames and passwords must not change without your approval; this is that approval request.

**3. Options.**
- A. Keep the shared password (not acceptable on the internet).
- B. **Admin creates a unique temporary password for each person; the person must choose their own at first sign in.**
- C. Invitation email with a set-password link (needs an email service).
- D. B plus two-step sign in (an authenticator app) for Owner and Admin.

**4. Advantages and disadvantages.**

| Option | Advantages | Disadvantages |
|---|---|---|
| B | No email service needed; simple; each person owns their password | The temporary password must be handed over safely (in person, a call, or a one-time message) |
| C | Cleaner onboarding | Needs email setup and a mail provider; more moving parts |
| D | Strongest protection for the most powerful accounts | Extra step; each phone must be set up |

**5. Recommended option: B now, D for Owner and Admin before real production.** Details I propose (all need approval):
- Each account gets a different random password (shown once to the Admin, never stored in files, chat or the repository).
- "Must change at first sign in" is enforced by the server.
- A "Change my password" screen for everyone; Admin "Reset password" (forces a change again).
- Minimum 12 characters, a block-list of common passwords, not equal to the email.
- Lockout after repeated wrong attempts (for example 5 attempts, then a 15-minute lock); a locked account and failed sign-ins are recorded in the audit log and visible to the Admin.
- The staging environment gets **new** accounts and secrets; it never reuses the shared password.
- For your real local system: rotate to unique passwords only after you approve; until then it must not be exposed to the internet.

**6. Effect.**
- Accounting: none.
- Operations: each user is told their temporary password once; first sign in takes one extra minute.
- Permissions: only the Admin can create or reset passwords (this already matches your rule that only the Admin manages users); the Owner cannot.

**7. Blocks production?** Yes, and it blocks any internet-accessible deployment, including staging.

**8. What I need you to approve.**
- [ ] Replace the shared password on the **local** accounts: yes / not yet (then the local system must stay off the internet).
- [ ] Staging accounts: unique passwords, forced change, lockout (yes).
- [ ] Minimum length (12 recommended) and lockout settings.
- [ ] Two-step sign in for Owner and Admin before real production: yes / no / later.
- [ ] How temporary passwords will be handed to staff: ______

---

## D-7. Zero goods value on a receiving, and customer export by Turkey staff

**1. Original question.** "Zero goods value on a receiving, and customer export by Turkey staff" (findings: Receive Goods saves with goods value 0; Turkey staff can export the customer list.)

**2. In simple business language.** Two small questions.
1. A receiving can be saved with a goods value of zero (it is the default on the form). Is that ever correct? For example goods with no invoice, samples, or returns.
2. Turkey staff can download the full customer list (names, phones, addresses). Is that intended?

**3. Options.**
1. Zero value: allow always; **require above zero unless a "no value" box is ticked (the audit's recommendation)**; require above zero always.
2. Export: keep for Turkey; restrict to Owner/Admin/Finance; allow Turkey but hide phone and address; log every export (exports are already logged).

**4. Advantages and disadvantages.**
- Zero value: allowing it always hides forgotten values (goods funding and commission cannot work on zero). Requiring a tick makes zero deliberate. Always requiring above zero blocks genuine no-value goods.
- Export: Turkey may need the list for daily work; restricting protects customer privacy; hiding contact fields keeps usefulness with less exposure.

**5. Recommended option.** Zero value only with an explicit "no value" tick and a short reason; negative values always rejected (technical fix). Customer export: keep for Turkey only if you confirm it is needed; otherwise restrict to Owner, Admin and Finance. Each export stays logged.

**6. Effect.**
- Accounting: with zero value no goods funding is possible, so the tick prevents accidental "free goods".
- Operations: one extra tick for rare cases.
- Permissions: possibly a change to the export right for Turkey.

**7. Blocks production?** No, but decide before launch.

**8. What I need you to approve.**
- [ ] Zero goods value: tick-to-allow (recommended) / always allow / never allow.
- [ ] Turkey customer export: keep / restrict / hide phone and address.

---

## D-8. Hosting: where will it run (own server, cloud), who administers it, who gets alerts?

**1. Original question.** "Hosting: where will it run (own server, cloud), who administers it, who gets alerts?"

**2. In simple business language.** The system today runs only on your computer. To let you and your team use it online, it needs a computer that is always on, has a secure web address (https), is backed up every night, and is watched so someone is told when it stops. Someone must be responsible for updates and for restoring a backup.

**3. Options.** Details and prices are in `docs/STAGING_DEPLOYMENT_PLAN.md`.

| Option | What it is | Fit |
|---|---|---|
| Free or trial cloud services for a one-week staging | Free web hosting and a free database, with sleeping and limits | Good enough for a short owner test only |
| Low-cost cloud platform (managed web service and database) | Easy to run, monthly bill | Good for staging and a small production |
| Small virtual server (VPS) running the same stack in containers | A few euros a month; you or I administer it | Best long-term value; the staging setup can become production by choosing a bigger server |
| Office computer or own server | Running on a PC in your office | Not recommended: power cuts, internet changes, security, no offsite backup |

**4. Advantages and disadvantages.** In short: free tiers cost nothing but sleep when idle and may delete the free database after 30 days, so they are only for a trial; a platform is the easiest; a VPS is the cheapest and most flexible but needs someone to administer it; an office PC is the weakest.

**5. Recommended option.**
- **Staging (one week):** a separate, temporary online copy with test data only, protected twice (a shared gate plus personal logins). I recommend a small VPS with Docker or, if you want zero server work, a low-cost platform for one month. Final choice depends on who will administer it.
- **Production:** the same stack on a paid server with automatic nightly backups, offsite copies, monitoring and a named administrator. A different, tested restore procedure before real money starts.
- **Alerts:** at least two people (you and the administrator) receive an email or message when the site is down, when a backup fails, or when sign-in attacks are detected.

**6. Effect.**
- Accounting: none directly; backup and restore protect all financial history.
- Operations: a named administrator; an upgrade and restart routine; a cost line in the budget.
- Permissions: server access is separate from application roles (only the administrator).

**7. Blocks production?** Yes: staging cannot start without a chosen host; production cannot start without a named administrator, backups and alerts.

**8. What I need you to approve.**
- [ ] Staging platform: VPS / low-cost platform / free tiers for the first week.
- [ ] A web address: use the provider's free address / buy a domain (about 10 to 15 USD a year).
- [ ] Who administers the server: ______
- [ ] Who receives alerts (names and email or phone): ______
- [ ] Budget ceiling for staging: ______ and for production per month: ______

---

## D-9. Weights: always one decimal, or allow finer?

**1. Original question.** "Weights: always one decimal, or allow finer?"

**2. In simple business language.** The database stores weights with three decimals. Invoices show one decimal (8.0 kg, as you asked). The weight box on Receive Goods only accepts steps of 0.1, so a real weight such as 8.25 kg cannot be typed. Also, the shipping charge is calculated from the exact stored weight, while the invoice shows a rounded weight, so weight × rate on paper can differ from the charge by a few cents.

**3. Options.**
- A. Everything in 0.1 kg: input, storage and billing (simple and consistent).
- B. **Input allows 0.01, stored with 3 decimals, billed on the exact weight, invoice shows one decimal** (the audit's recommendation).
- C. As B but the invoice shows two decimals.
- D. Bill on the rounded weight (the invoice always adds up by hand).

**4. Advantages and disadvantages.**

| Option | Advantages | Disadvantages |
|---|---|---|
| A | Invoice always equals weight × rate | Real weights get rounded; the customer may lose or gain money |
| B | Fair billing; keeps your 8.0 style | Invoice may differ by cents from the shown weight × rate |
| C | Closer match | Not the format you asked for |
| D | Adds up by hand | **Changes how charges are calculated** (a financial rule) |

**5. Recommended option: B**, with a small note on the invoice: "Weight shown rounded to 0.1 kg; the charge uses the exact weight." This does not change any existing financial calculation. Option D would change a financial rule and needs your explicit approval.

**6. Effect.**
- Accounting: option B changes nothing; D changes charges.
- Operations: staff can type finer weights.
- Permissions: none.

**7. Blocks production?** No. Decide before invoices go to real customers.

**8. What I need you to approve.**
- [ ] Option A / B (recommended) / C / D.
- [ ] If D: confirm you approve changing the charge calculation (affects new shipments only).

---

## Questions raised by the browser tests (Phase 6) — not decided, nothing was changed

These are behaviours the automated browser tests found. They are **not** money rules, and I did not change them on my own.
Three browser tests for them are marked "known gap" so they stay visible and are not silently deleted.

### Q-1. Work saved offline is thrown away when the person signs in again

When there is no internet, the screens keep new customers and goods receivings in a waiting list on that computer and send
them when the connection returns. If the sign-in has **expired** in the meantime and the person signs in again, the waiting
list is **erased** (this was written on purpose, so one person's waiting work is never sent under another person's name).
Result: work typed while offline can be lost after an expired sign-in.

- Option A (recommended): keep the waiting list when the **same person** signs in again; erase it only when a **different** person signs in.
- Option B: keep the current behaviour and warn clearly before erasing ("3 items were not sent and will be lost").
- Option C: keep it as it is (offline mode is for short breaks only; staff must reconnect before signing out).

### Q-2. A customer who is only waiting offline cannot be chosen when receiving goods

The customer list in "Receive goods" asks the server, so a customer created offline (not yet sent) is not in it. Staff must
wait until the customer has been sent. This was already the case before this work (an unused list of waiting customers was
left in the code). Decide whether offline receiving for brand-new customers is needed, or whether "reconnect first" is enough.

- [ ] Q-1: A / B / C      - [ ] Q-2: needed / reconnect first is enough

---

## Approval sheet (copy your answers here or reply in the chat)

| Decision | Your answer |
|---|---|
| D-1 | |
| D-2 | |
| D-3 | |
| D-4 | |
| D-5 | |
| D-6 | |
| D-7 | |
| D-8 | |
| D-9 | |

Decisions that must be answered **before the owner can use staging**: D-6 and D-8.
Decisions that must be answered **before real business operations**: D-1, D-2, D-3, D-5, D-6, D-8 (and D-4, D-7, D-9 before launch).
