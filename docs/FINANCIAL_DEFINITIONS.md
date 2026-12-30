# Financial definitions

One set of definitions used by every screen, report and export. Written 14/10/2026.
Status: **applies to new transactions only.** No historical record is rewritten.

## Where money can sit

| Place | What it means | Normal balance |
|---|---|---|
| Customer account | What the customer owes us (shipping and goods kept apart by purpose) | Positive = customer owes us |
| Merchant account | What we owe a merchant for goods | Positive = we owe the merchant |
| Cashbox (Turkey / Lebanon) | Company cash in that office | Positive = cash in the box |
| Driver: cash held | Customer cash a driver collected and has not handed over | Positive = driver holds company cash |
| Driver: shortage | Money confirmed missing, still owed by the driver | Positive = driver owes |
| Driver: advance | Advance the driver has not paid back | Positive = driver owes |
| Driver: earnings | Delivery earnings we have not paid yet | Negative = we owe the driver |
| Employee account | Advance the employee has not paid back | Positive = employee owes |

The four driver balances are separate accounts. Nothing moves between them unless a person does it on purpose, with a reason, and it is recorded.

## What counts as what

| Word | Definition |
|---|---|
| **Shipping charged** | Shipping charge posted to a customer when a load arrives. Information. |
| **Shipping collected** (company income) | Cash received for shipping: delivery collections, plus customer payments marked "Shipping". Counted when the money is received (cash basis, as already approved). |
| **Goods money** | Money for the merchant's goods. It passes through the company. **Never income.** |
| **Operating expenses** | Real costs, grouped by office: freight, customs, trucking, packing, warehouse, driver delivery cost, and similar. |
| **Profit** | Shipping collected minus operating expenses, per currency. Currencies are never mixed. |

These are **not** expenses and **not** income: advances to staff or drivers, repayments, driver cash handed over, cash moved between cashboxes, payments to merchants for goods, customer goods payments, and shortages.

Per-load profit still compares shipping **charged** on the load with the expenses linked to it, because cash received cannot be tied to one load. It is labelled that way so it is not mixed up with company profit.

## Customer payment: what was it for?

Every payment from a customer says **Shipping** or **Goods**. Delivery collections are always Shipping.
Older payments recorded before this rule have no purpose. They stay in the customer's balance, are shown on the profit report as **Old Payments (Not Sorted)**, and are **not** counted as income until someone decides how to treat them (see "Historical records" below).

## Goods: who deals with the merchant (updated 16/10/2026)

Chosen once per receiving, with "Confirm goods payment". It cannot be posted twice.

* **Customer deals with the merchant:** the company posts nothing.
* **We pay the merchant (all or part):** we choose **the amount we fund (F)**. The rest of the goods value is paid by the customer to the merchant directly and is **never** posted.
  * the customer owes us **F** (goods charge) **plus commission on F only**;
  * we owe the merchant **F**, never the whole invoice (merchant payable);
  * if we pay the merchant now (up to F), cash leaves a cashbox and the merchant payable goes down;
  * the customer later pays us for goods ("Goods" payment) and we pay the merchant when we choose. Neither side is entered twice.
* **Commission:** a percentage of F. The standard percentage is set by the Admin (Settings > Pricing, 1% to start, can be 0). Staff use the standard; only an Admin or Owner can use another percentage for one receiving.
  * It is **earned when the funding is posted** (not when the customer pays it) and is the company's income. It is shown on its own line, "Commission Earned (Income)", apart from "Shipping Collected" (cash received). Profit = shipping collected + commission earned − expenses.
  * F is money to get back. It is **never income**, and the customer's later goods payment does not change income either.

Example: goods 2,000. The customer pays the merchant 1,000 directly. We fund 1,000 at 1%. The customer owes us 1,010 (1,000 to get back + 10 commission). We owe the merchant 1,000. Income recorded: 10.

Receivings confirmed before 16/10/2026 keep exactly what was posted (they behave as "we funded the whole value, no commission").

## Driver hand over

* A driver recording a collection holds the cash. It does not go into a cashbox until the hand over.
* **Default hand over:** the driver gives everything they hold.
* **Part hand over:** money not handed over stays as **cash held** (the driver is still holding it legitimately).
* **Shortage:** only when the office confirms money is missing, with a reason. It moves to its own balance and stays owed by the driver. It is never cleared automatically.
* **Keeping earnings or advances back:** a separate, explicit choice with a reason, allowed only for users with the "keep back" permission. Every such line is in the hand over record and the audit log.
* Settlements no longer change balances. They only record a count against the system figure.

## Customer rules

* **Status:** Active, On Hold, Blocked (and Inactive for archived). On Hold and Blocked stop new shipments and releasing goods.
* **Payment rule:** Pay before release / Pay on delivery / Pay later / Partial allowed. "Pay before release" stops a driver being assigned until the shipping is paid.
* **Credit limit:** a shipment that would take the customer (balance + shipments not yet charged + this shipment) above the limit is stopped.
* **Exceptions:** only users with the exception permission can approve one, with a written reason. Each exception is saved (who, when, why, for what) and audited.
* Changing a rule, a limit, or lifting a hold needs the same permission.

## Historical records (proposed separately, not applied)

1. Old customer payments with no purpose (shown as "Old Payments (Not Sorted)").
2. Driver settlements that already cleared balances before this change.
3. Receivings recorded before goods responsibility existed (goods were never posted for them).

Each needs a reviewed list and your approval before anything is changed.

## Reversals, limits and cash control (added 18/10/2026, approved decisions D-1 to D-3)

**Reversals (D-1).** A mistake is never edited or deleted. A reversal adds cancelling entries (same account, same kind, debit and credit swapped), links them to the original, and records who did it and the written reason. The original stays in the history. The business record is put back (for example the amount collected on a delivery). A reversal is dated when it is made, so earlier days are not rewritten.
* Reversible: delivery collections, customer and merchant payments, expenses, transfers between accounts, driver hand overs, goods funding (with its commission and the cash paid to the merchant), employee and driver advances and repayments, driver earnings payouts, and cash movements (opening balance, injections, withdrawals).
* Not reversible this way: shipping charges, additional fees, invoices, settlements (they post no money), and a reversal itself. A reversed record cannot be reversed again; record a new entry instead.
* Needs the "reverse" right: the Admin by default; the Owner only if the Admin grants it. The Admin's authority does not skip the dependency check.
* Refused when later activity depends on it, which means it would leave an account on the wrong side of zero: a cashbox below zero, a merchant paid more than we owe, a driver holding negative cash, an employee advance below zero, a customer ending up in credit by accident. The message names the account; reverse the later entries first.
* Reports: reversed collections and expenses are shown but never counted; shipping collected and commission are net of reversals.

**Hard limits (D-2).** Nobody, Admin and Owner included, can pay cash out of a cashbox that does not hold it (merchant payments, goods paid to a merchant, expenses, advances, transfers from a cashbox, driver advances and payouts, withdrawals). A merchant is never paid more than we owe (no advance process exists yet; paying ahead needs a decision). A customer pays more than they owe only when the extra is confirmed as credit; it is written on the entry. Amounts must be plain numbers with at most 2 decimals; zero, negative, "1,5", extra decimals and anything above 1,000,000,000.00 in one entry are refused and never rounded (the ceiling is a typing guard, not a business rule).
* Approval limit: the Admin may set a limit per currency (Settings → Approval Limits). Money out above it needs someone with the approve right. Nothing is set by default and the system suggests no number.

**Cash control (D-3).** Opening balance (once per cashbox), owner or company money put in, and owner withdrawals are recorded in Cash with a reason. They are history entries of their own kind: never income, never an expense. A cash count compares the box with the system; a match posts nothing; a difference needs an explanation and an approver (not the person who counted, unless Admin). Approving posts one adjustment (not income, not an expense); rejecting records it and changes nothing. Data checks (read only) list money that does not add up.

## Delivery states, invoice void, goods value and weights (added 18/10/2026, decisions D-4, D-5, D-7, D-9)

**Delivery states (D-5).** Besides Ready, Assigned, Out for Delivery, Delivered and Failed there are now **Delayed** (held up, keeps its driver), **Rescheduled** (moved to a new day, keeps its driver), **Cancelled** and **Returned**. Each needs a written reason; Rescheduled also needs a new day that is not in the past. Only the listed moves are valid (for example Ready cannot be Delayed; Delivered is final; Cancelled and Returned can be re-opened to Ready). A driver may mark their own delivery Delayed and nothing else; Rescheduled, Cancelled, Returned and taking a delivery back to Ready need the right to assign deliveries (Admin, Owner, Lebanon). Assigned and Out for Delivery always have a driver (database rule). **No state change moves money**: a charge already posted stays, a collection already recorded stays, and nothing new can be collected on a Cancelled or Returned delivery. Such a delivery no longer counts as "still to collect" on the delivery screens, but the customer's account still shows what is owed until someone reverses it on purpose.

**Invoice void (D-4).** Voiding adds a record (who, when, why); the invoice and its saved copy are untouched (the database forbids changing them) and the PDF carries a VOID mark and, if any, the replacement's number. Payments and balances do not change. The shipments can be invoiced again. A replacement invoice points back to the voided one, once per voided invoice. Needs the "void invoice" right (Admin by default; the Owner only if granted). Credit notes are not built: a customer-facing refund or correction is a new invoice plus, if money must move, a reversal (see above).

**Goods value (D-7).** Above zero, or exactly zero only with "No goods value" chosen on purpose; never negative. Same rule on the screens, the API and the database. See docs/BILLING_FORMULA.md.

**Weights (D-9).** 0.01 kg and up, 3 decimals kept exactly, more decimals refused, no floating-point arithmetic. The billing formula is unchanged and documented in docs/BILLING_FORMULA.md, with one difference waiting for your decision (rates with more than 2 decimals).

## Money transfer fee and fixed cashboxes (added 30/12/2026, owner request)

* **Customers always pay into the Lebanon cashbox.** Payments, order deposits, collections taken at the office and driver hand overs refuse a Turkey cashbox (`LEBANON_CASHBOX_ONLY`). Every payment names its cashbox, whatever the method.
* **Merchants are always paid from the Turkey cashbox** (`TURKEY_CASHBOX_ONLY`). When it is short, move money from Lebanon with a transfer first.
* **Money transfer fee:** a percentage the customer pays for having their money sent outside. The Admin sets the standard (Settings > Pricing, `transferFeePercent`, 0 until set). Only an Admin or Owner can use another percentage.
  * With the goods: on the part we fund, posted together with the goods and the commission. The merchant gets no part of it. On a shared carton it is split like the commission. Reversing the goods confirmation takes it back. A goods return does not (the money was already sent).
  * With a payment: added on top. The customer pays amount + fee; the debt falls by the amount only; the fee is charged and paid on lines of its own, so it is never counted as goods or shipping money.
  * It is company income ("Transfer fees earned" in the profit report). What the transfer costs the company is recorded as an expense.
* It is a separate line on the order, the invoice and the receipt.
