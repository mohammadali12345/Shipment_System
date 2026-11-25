# Customer deposits — how they work today, and the exact rules proposed for approval

Status: **approved 25 Nov 2026 and implemented** (`server/src/services/customer/customerCredit.ts`).

The decisions:
- **A:** an order's deposit pays its own order first.
- **B:** inside that order, goods first, then shipping.
- **C:** no refund action; Admin/Owner reversals are only for correcting mistakes.
- Unused deposit stays customer credit. The same money is never allocated twice.

**One refinement made during implementation — time order (rule 6 in the code).** Credit is applied in the order
events happened:
- When a deposit or overpayment is received, it follows A and B among the charges that exist at that moment.
- A charge that arises later takes only credit that is still unused, the same order's deposits first.

Why: with a purely static allocation, a new parcel on order O2 pulled O2's deposit back to itself (rule A). That made
an already settled delivery of another order (D1) ask for money again (found by `deposit-allocation` step 7). The time
order keeps rules A and B for every deposit and never moves money already applied.

Consequence: if goods are funded *after* the deposit was already applied to that order's shipping, the shipping stays
paid and the goods take only what is left.

## 1. Where customer credit comes from today

| Source | How it is recorded | Linked to |
|---|---|---|
| Order deposit (Turkey or Finance, "Deposit" on an order) | customer **ADVANCE** credit + cashbox COLLECTION debit | the order (`referenceType MANUAL`, `referenceId` = order id) |
| Overpayment at the door (customer pays more than is left) | customer **ADVANCE** credit for the extra; the driver or cashbox receives the full amount | the collection (not an order) |
| Office payment above what is owed ("keep as customer credit" ticked) | one **PAYMENT** credit, marked SHIPPING or GOODS | nothing (account level) |

A deposit can only be **reversed** (Admin/Owner, with a reason). There is no "refund deposit" action.

## 2. How each part of the system treats a deposit today (the inconsistency)

| Calculation | Counts ADVANCE (deposits, overpayments)? | Effect |
|---|---|---|
| Customer ledger balance, statements, "customers who owe" | **Yes** | The customer shows in credit. |
| Order money (`orderPayment`: charged / paid / remaining) | **Yes**, but only that order's deposits | The order can show PAID. |
| What is left at the door (`officeShippingCredit`) | **No** | The door still asks for the full amount. |
| Pay-before-release rule | **No** (it looks at the door amount) | Release stays blocked. |
| Invoice (paid / remaining) | **No** | The invoice says the full amount is remaining. |
| Office payment overpayment check | **Yes** (it uses the ledger balance) | Shipping cannot be paid without "keep as credit". |

**Reproducible example** (audit customer C-028, records in `evidence/state.json` → `depositExample`):
1. Deposit 100.00 on the order.
2. Shipment of 10 kg × 5.00, checked in → shipping charge 50.00.
3. The result:
   - Ledger: −50.00 (in credit).
   - Order: PAID.
   - Door: **50.00 to collect**.
   - Invoice: **50.00 remaining**.
   - Recording the 50.00 at the office: refused unless "keep as credit" is ticked.

In the audit, customer Rima paid shipping at the office *with* a deposit on file. The driver then collected the same
21.00 again, which was booked as an advance. Nothing was lost, but the customer paid twice for one charge.

## 3. Proposed rules — please approve or change each one

The approved principle is: **available deposits are applied to outstanding eligible charges, including delivery
amounts, with no double collection.** These are the exact rules I propose:

**R1 — What counts as available credit.**
- Counted: order deposits and door overpayments (ADVANCE credits), net of reversals.
- Already applied elsewhere and not counted again: office payments marked SHIPPING or GOODS (these keep their current
  rules).
- Per customer and per currency. USD only today.

**R2 — Eligible charges.**
- Shipping charges of deliveries that are still open (ready, assigned, out for delivery, delayed, rescheduled, failed,
  delivered and not fully paid).
- Funded goods plus commission (the customer's own part on a shared carton).
- *Not* eligible: cancelled or returned deliveries.

**R3 — Order of application (decision A).**
- **Recommended:** a deposit taken on an order is applied **first to that order's own charges**. Any rest goes to the
  customer's other charges, oldest first.
- A door overpayment (not linked to an order) goes straight to the customer's charges, oldest first.
- *Alternative:* ignore the order link and apply all credit to the oldest charge first.

**R4 — Within an order (decision B).**
- **Recommended:** goods first (funded goods plus commission), then the order's shipping, deliveries oldest first. This
  matches why deposits are usually taken (to buy the goods).
- *Alternative:* shipping first, so that deliveries are released sooner.

**R5 — Tie-breaks.** "Oldest" means:
- goods: by received date;
- deliveries: by check-in time, then delivery number (the same rule as office payments);
- each kept in cents, with no rounding drift.

**R6 — Where it shows.** The same computed allocation (never stored, so no database migration) is used by:
- the door: "left to collect" becomes due − collected − office shipping credit − **deposit applied**, and the driver
  screen says "paid by deposit";
- the pay-before-release rule;
- the invoice: a new "deposit applied" line, with remaining reduced;
- the Customer, Order and Finance workspaces.

**R7 — Office payments when credit exists.**
- The overpayment check already uses the full balance, so a customer whose deposit covers a charge is shown as owing
  nothing for it.
- Finance is told "covered by deposit" instead of being asked to tick "keep as credit".

**R8 — Reversal.**
- Reversing a deposit simply removes it from the pool. The allocation is recomputed and the door amount goes back up.
- If the delivery was already marked paid by that deposit, its status returns to unpaid or partial (as happens today
  when an office payment is reversed).

**R9 — Refunds (decision C).** Should "refund deposit to the customer" (cash out of a cashbox, Admin/Owner, with a
reason) be added, separate from reversal (which means "entered by mistake")?

## 4. What I need from you

1. **Decision A:** an order's deposit goes to its own order first (recommended), or simply oldest first?
2. **Decision B:** within the order, goods first (recommended) or shipping first?
3. **Decision C:** add a "refund deposit" action — yes or no?
4. Confirm R1, R2 and R5–R8 as written, or tell me what to change.

Once approved, I will implement it as one shared allocation (like the office-payment allocation), add regression
tests, and re-run the acceptance audit's reconciliation.

## 5. Additions approved and implemented on 25 Nov 2026 (update 3)

- **Order balances** count office payments given to the order's deliveries and goods (same allocation).
- **Office money that found no delivery or goods item** joins the customer's credit from the time it was paid. If it
  is still unused, it settles shipping still charged on cancelled or returned deliveries (never deposits).
- **Manual fees** are eligible charges: after goods and shipping inside an order, and in time order (only unused
  credit; settled amounts never move).
- **Collections** cannot exceed what is left at the door unless the extra is explicitly confirmed as the customer's
  advance (`confirmAdvance`).
