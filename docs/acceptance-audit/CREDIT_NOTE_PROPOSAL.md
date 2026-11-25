# Cancelled and returned deliveries — credit notes (investigation, for your decision)

Status: **approved 25 Nov 2026 and implemented** (shipping credit notes and the driver-compensation exception).
Merchant goods refunds (rule 6) are **not** implemented yet; they need their own rules (see the report, update 4).

**The approved rules and how they are built:**
1. Credit notes are allowed on cancelled and returned parcels. On a delivered parcel they are an exception: the
   "exceptional" confirmation is required.
2. Admin and Owner only. The route needs `invoices:write` and the role is checked again in the service.
3. Full or partial, with a required reason. A credit can never exceed the shipment's shipping charge minus the credit
   notes already in force (the delivery row is locked, so two credits at once cannot both pass).
4. Each credit note is its own document, `CN-0001…` (PDF), linked to the shipment's latest non-void invoice. Issued
   invoices are frozen and never changed; later invoices show a "Credit notes (shipping)" line.
5. No automatic driver compensation for cancelled or returned parcels. Admin/Owner can grant one, with an amount and
   a reason, once per delivery. It is posted as a normal driver earning.
6. Shipping only; goods are not touched.

**Posting** (existing ledger, no migration):
- one customer credit, `ADJUSTMENT` / `SHIPMENT`, with an idempotent request id;
- no cashbox movement;
- the details are in the audit log;
- a reversal is a mistake correction only: Admin/Owner, with a reason, never twice, and a reversal cannot itself be
  reversed.

## 1. What the system does today

| Step | What happens |
|---|---|
| Load check-in | One `SHIPPING_CHARGE` (customer debit) per shipment; the delivery is created with `amountDue` = that charge. |
| Delivery → CANCELLED or RETURNED | Only the status changes. Nothing is posted; the charge stays on the customer. |
| Collecting on it | Refused (`DELIVERY_NOT_COLLECTABLE`). |
| Customer credit / deposits | Not applied to it: it is not an "eligible charge" (approved rule R2). |
| Office shipping payments | Not given to it at the door (only open deliveries take office credit). |
| Reversing the charge | **Impossible.** `SHIPPING_CHARGE` is not a reversible kind, and Finance's "charge" action only adds debits. |
| Cancelled → READY (re-opened) | Allowed by the status rules. The same charge applies again; nothing is double-posted. |

**Audit example.**
- Customer Hiba (C-025) was charged 11.00 for a parcel that was **cancelled** before delivery (SHP-00029).
- She was also charged 11.00 for a parcel **returned** after a failed attempt (SHP-00027).
- Both charges are still on her account. The only way to settle them was to pay them.
- No user can correct this today, short of a ledger reversal, which the system refuses for shipping charges.

## 2. What is missing

There is no business-approved way to say "the customer does not owe this shipping, or owes only part of it".

## 3. Proposed process — "Credit note" (please confirm or change each point)

1. **Where.** A "Credit note" action on a delivery that is CANCELLED or RETURNED (and, if you want, also on a
   delivered one for a goodwill discount — **decision 1**).
2. **Who.** Owner and Admin only. Alternatively, Finance with Owner/Admin approval above the approval limit —
   **decision 2**.
3. **How much.**
   - Any amount up to what is still charged and not already credited for that shipment.
   - Partial credit notes are allowed, for example keeping a return fee — **decision 3**: full only, or partial
     allowed?
4. **Reason.** Required (at least 5 characters), with a short list such as "cancelled before dispatch",
   "returned — not the customer's fault", "goodwill", "other".
5. **Posting** (no new table, no migration):
   - one customer **credit** entry of type `ADJUSTMENT`;
   - linked to the shipment (`referenceType SHIPMENT`), numbered `CN-0001…`, described "Credit note CN-… — reason";
   - no cashbox movement, because no cash moves.
   - The customer's balance goes down by exactly the credited amount.
6. **Effect on allocation.**
   - The credit note reduces that shipment's charge, so the charge is no longer owed.
   - It does **not** become free customer credit.
   - If the customer had already paid that charge (office, deposit or door), the money paid becomes the customer's
     credit and pays their other open charges in time order, like every other credit. It is never refunded
     automatically: a real cash refund remains a separate decision (you chose no refund action for now).
7. **Reversal.** A credit note entered by mistake can be reversed by Admin/Owner with a reason (the same audited
   reversal as other entries). The charge then becomes owed again.
8. **Invoices.**
   - An issued invoice is a frozen copy, so it is never changed.
   - The credit note is printed as its own document (CN number, the shipment, the amount, the reason).
   - The next invoice for that customer shows it as a credit line.
   - Option: void and re-issue the invoice instead — **decision 4**.
9. **Order money, statement, door.**
   - The order's charged amount goes down by the credit note.
   - The statement shows the `ADJUSTMENT` credit.
   - A cancelled delivery stays closed at the door.
10. **Driver earning.**
    - A returned delivery posts no driver earning today (earnings post only on DELIVERED).
    - Should a returned delivery earn the driver anything — **decision 5**?
11. **Goods money.**
    - A credit note concerns shipping only.
    - Funded goods (what the customer owes for goods we paid the merchant) are not touched. Goods returned to a
      merchant would need their own process — **decision 6**.

## 4. Decisions needed before building it

1. Credit notes on CANCELLED/RETURNED only, or also on delivered shipments (goodwill)?
2. Who may issue them: Owner/Admin only, or Finance with approval above a limit?
3. Full credit only, or partial allowed (for example keeping a return fee)?
4. Invoices: a separate credit-note document plus a credit line on the next invoice (recommended), or void and
   re-issue?
5. Driver earning for a returned delivery: none (today), or a fixed amount?
6. Goods returned to the merchant: out of scope for now, or include a goods credit?

Once decided, the implementation follows the same pattern as the deposit allocation:
- the credit note reduces the shipment's charge inside the one allocation;
- regression tests;
- a full audit replay with reconciliation to the cent.
