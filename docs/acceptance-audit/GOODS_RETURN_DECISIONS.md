# Merchant goods returns and refunds — decisions

Status: **decided 26 Nov 2026 and implemented** (local only, isolated test database; nothing pushed or deployed).

**Your decisions:**
- **D1 — merchant refuses or never repays:** case by case. The claim stays open until the Admin or Owner decides,
  with a reason, either "the company absorbs it" (the customer is credited now: a write-off with no cash and no
  merchant posting) or "the customer bears it" (nothing more is credited). Nothing happens automatically.
- **D2 — when the customer is credited:** only when the merchant actually settles (a deduction recorded, or cash
  received). An approval alone posts nothing.
- **D3 — goods the customer paid the merchant directly:** the physical return is tracked; the company records no money.
- **D4 — partly funded goods:** customer credit = approved value × funded / value, with the same share of the commission.

**How it is built:**
- **Tables** (one additive migration, `20261126100000_goods_returns`):
  - `goods_returns` holds the physical status and the refund status, each tracked separately;
  - `goods_return_settlements` holds the money recovered or written off;
  - a new ledger reference type, `GOODS_RETURN`.
- **Settlement postings:**
  - *deduction:* merchant `ADJUSTMENT` credit (never more than we owe that merchant);
  - *cash:* cashbox `REPAYMENT` debit;
  - in both cases, customer `ADJUSTMENT` credits (appliesTo GOODS) for the goods and the commission share.
  - The original goods charge, the commission and issued invoices are never changed.
- **Allocation:** a goods refund settles its own goods item first (like a credit note settles its shipment). The same
  allocation drives order balances, invoices ("Goods refunds (returned goods)"), statements and the door.
- **Permissions:** Admin/Owner approve, reject, settle, close and reverse. Turkey staff (receiving:write) record
  returns and their physical status.
- **Safeguards:**
  - over-returns, over-approvals and over-refunds are refused under a row lock;
  - requests are idempotent;
  - a settlement is reversed at most once, and only while the refund is not closed (a write-off can be reversed,
    which re-opens the claim);
  - goods funding cannot be reversed while returns exist.

**Refinements decided 26 Nov 2026 (implemented):**
1. Commission is kept when it was earned under the agreed terms. It is given back only together with goods money
   actually credited, and never when the customer bears the loss.
2. Admin/Owner approve refunds. Finance may record the merchant's settlement (deduction or cash) once a refund is
   approved. The audit record keeps the role of whoever recorded it.
3. Admin/Owner may re-open a mistaken "customer bears it" decision, with a reason. Re-opening posts nothing, and the
   earlier decision (who, when, why) stays in the audit log.
4. A merchant settlement needs the goods confirmed as received by the merchant. Admin/Owner may record an exception,
   with a written reason; Finance cannot. A company write-off is not a merchant settlement, so this rule does not
   apply to it.

---

*The investigation that led to these decisions:*

## 1. What the system has today (facts from the code)

| Fact | Consequence for returns |
|---|---|
| Goods "the customer pays the merchant" (CUSTOMER_DIRECT) post **nothing** to the company's books. | A return of such goods involves no company money unless the company steps in. |
| Goods "we pay the merchant" (COMPANY_ADVANCES) post: customer GOODS_CHARGE (funded part) + COMMISSION; merchant payable; optional cash paid to the merchant. Partial funding exists (funded < goods value). | The refund mirrors these postings. |
| Shared cartons split goods money by line (customer and merchant) since D3/D10. | Returns must use the line's own customer, merchant and split. |
| A merchant balance only means "we owe the merchant"; it is designed never to go below zero. | "The merchant owes us a refund" (rule 6) needs a **merchant receivable**: an open refund claim. |
| There is no return record at all. | Rule 3 (goods return tracked apart from the money) needs a new `goods_returns` table: **one migration**, justified because it is a new kind of record. |

## 2. What I would build (from your rules 1–10, no open question)

- **Goods return record** (rule 3): which goods entry and line, customer, merchant, returned quantity/value, reason.
  Physical status: `REQUESTED → SENT_BACK → RECEIVED_BY_MERCHANT` (or `REJECTED_BY_MERCHANT`). This is separate
  from the financial status.
- **Refund approval** (rules 2, 5): Admin/Owner only, with a reason. The approved value can never exceed the goods
  value still unreturned on that line (rule 8).
- **Merchant settlement** (rules 4, 6), recorded only when it happens:
  - *deduction*: reduces what we still owe that merchant, never below zero;
  - *cash*: the merchant pays the company into a cashbox (cashbox debit).
  - A return alone never marks anything as repaid (rule 6).
- **Customer credit** (rule 5): only the approved returned value, with the commission reversed in proportion. It is a
  separate entry; the original GOODS_CHARGE and COMMISSION entries are never edited (rule 7). It is applied through
  the existing customer-credit allocation.
- **Duplicates and over-refunds** (rule 8): idempotent requests, row locks, a cap per line, and audited reversals
  (Admin/Owner, with reason, never twice).
- **Shared cartons and several merchants** (rule 9): everything is per line, so the customer and merchant of that line
  only.
- **Verification** (rule 10): regression tests, a full audit replay, and reconciliation of customers, merchants,
  cashboxes, invoices and statements.

## 3. Decisions needed

**D1 — Who bears the loss if the merchant refuses or never repays?** (You asked me not to invent this.)
- A. The company absorbs it. After a time or a decision, the Admin/Owner writes the claim off as a company expense;
  the customer keeps the credit.
- B. The customer bears it. The customer is credited only when, and only as far as, the merchant actually repays.
  Nothing is written off.
- C. Case by case. The claim stays open; the Admin/Owner later decides A or B for that return, with a reason. Nothing
  is automatic.

**D2 — When is the customer credited?**
- a. **Only when the merchant actually settles** (cash received or deduction recorded). The company is never out of
  pocket, and nothing about a merchant refusal has to be assumed.
- b. **When the Admin/Owner approves the refund.** The merchant then owes the company until it repays (an open
  receivable). If it refuses, D1 decides.

**D3 — Goods the customer paid the merchant directly (CUSTOMER_DIRECT).**
- a. Track the **physical return only**; the merchant refunds the customer directly and the company records no money.
- b. The company handles the refund: money goes merchant → company → customer.

**D4 — Partly funded goods** (we funded F of a goods value V; the customer paid the merchant the rest).
- a. The customer's credit = returned value × F / V (the funded share), and the rest is between the customer and the
  merchant.
- b. The returned value is credited first against the funded part, up to F.

Smaller points I will follow unless you say otherwise:
- shipping is not refunded here (that is the credit-note process);
- return transport costs are out of scope;
- a deduction cannot take a merchant below zero, so the remainder must be cash;
- a refund is approved per line, in the goods currency of the receiving.
