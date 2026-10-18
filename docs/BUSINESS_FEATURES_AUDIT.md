# Business improvements: audit, design and approvals needed

Audit date 16/10/2026. Nothing in section C has been built. Sections A and B are the audit. Phases that need no financial decision are built first (see the plan at the end).

## A. Audit of what exists

| Request | Already there | Partly there | Missing |
|---|---|---|---|
| 1. Custom customer code | Unique `code` per customer. Prefix and "next number" editable in Settings > Numbering. | Auto numbering gives C-001, C-002 (prefix + padded counter). | Choosing a number when creating a customer; skipping numbers already taken by hand. |
| 2. Created dates | Every table stores `createdAt` with full time. A date formatter gives DD/MM/YYYY. | Customer profile shows "Created" (with time). Some lists show other dates. | A "Created" date column in the lists and details of customers, merchants, employees, drivers, shipments, loads, receivings, deliveries, payments, expenses; same format in PDFs. |
| 3. Admin archive / delete | Archive, restore and safe delete for customers, merchants, employees, drivers (done 15/10). Shipments: archive, restore, safe delete exist in the API. Audit records for deletes. | Shipment delete/archive exists but its screen is a menu on the detail page only. | Loads cannot be deleted or archived at all. |
| 4. Delivery areas, expense categories | Areas: Admin can add, rename, switch off (Settings > Areas & Drivers). Drivers get areas. Deliveries take the customer's area. | Areas cannot be archived separately from "inactive". | **Expense categories are fixed in code** (12 values). Admin cannot add or rename them. |
| 5. Tracking steps | Load: Preparing, Loading, On the Way, Arrived, Closed. Shipment: Waiting for Load, Loading, On the Way, Arrived, Ready for Delivery, Assigned, Out for Delivery, Delivered. | Arrival processing makes shipments Ready for Delivery immediately. | **Unloading** and a separate **Ready for Delivery** step for the load; blocking driver assignment until the load is ready. |
| 6. Optional notes | Notes on most forms are already optional. | Some required text: expense description, extra charge description, advance description, driver payout/advance text, shipment description (API). | Make these optional with a sensible automatic text, in frontend and backend together. |
| 7. Customer invoice (PDF + print) | PDF engine (pdfkit) and printable documents already exist: statement, receipt, packing list, manifest, delivery sheet. | Data for shipping charge, weight, rate, goods value exists. | The invoice itself, its number, goods funding lines, commission, payments allocated, delivery fee line. |
| 8. Goods funding + commission | One-time "Who pays the merchant?": customer pays directly, or the company funds the **whole** invoice. Cash paid now reduces what we owe the merchant. | Customer is charged the whole goods value when the company funds. | **Partial** funding (part by customer, part by company), a **commission %**, commission income in profit. |

## B. What the current goods money does (so the new rule can be added without breaking it)

For a receiving, when the office confirms "We deal with the merchant":
- the customer account gets a **debit** for the full goods value (goods charge);
- the merchant account gets a **debit** for the same amount (we owe the merchant);
- if the company paid the merchant now, the merchant account gets a **credit** and the cashbox pays out;
- this is posted **once** (the receiving remembers it), so it cannot be posted twice.
Goods money is never income and never an expense. Older receivings that were never confirmed stay untouched.

## C. Financial policy for your approval (nothing built yet)

### C1. Goods funding with commission
Add three values to a receiving: **amount the company funds (F)**, **commission % (r)**, and the cash paid to the merchant now. The rest of the goods value is paid by the customer to the merchant directly, and **never touches our books**.

Your example: goods 2,000; customer pays the merchant 1,000; company funds F = 1,000; r = 1%.
- Customer account: debit **1,000** (money to recover for goods) and debit **10** (commission). Customer owes **1,010** for goods, before shipping and delivery.
- Merchant account: we owe the merchant **1,000** (only what we funded). When we pay it, the merchant balance goes down and the cashbox goes out.
- The 1,000 is **not income**. It is money we advanced and will get back.
- The 10 is **company income** (commission).

Cases: fully customer-paid = F 0 (nothing posted, as today). Fully company-paid = F is the whole invoice. Partial = in between. Commission 0% is allowed. **Existing confirmed receivings keep exactly their current postings** (they behave as "F = whole invoice, commission 0%"). No existing record is changed.

How the three risks are avoided:
- **Duplicate merchant payment:** the funding is posted once per receiving (the existing guard), and the merchant is owed only F, never the whole invoice. Later cash to the merchant goes through "Pay Merchant" and is shown against that merchant's balance; the invoice never posts anything.
- **Double-counting customer debt:** the customer is charged only F plus commission. The part the customer paid to the merchant himself is never a debt. Shipping is still charged only when the load arrives.
- **Wrong profit:** F is a pass-through. Only the commission (and shipping) are income. The profit report gets a separate "Commission earned" line, so goods money can never leak into profit.

**Decision 1: when is the commission counted as income?**
- **(A) Recommended: when the goods funding is posted.** Simple to explain: "commission earned". Shown as its own line next to shipping income. Small risk: counted before the customer pays it.
- (B) When the customer pays goods money. Matches the cash-basis rule used for shipping, but needs a rule for which part of a customer's goods payment covers the loan and which covers the commission.

### C2. Invoice
- Generated on demand for one customer and a chosen set of shipments, by an authorised user (Admin by default; Admin can allow others).
- Shows: customer, code, contact; invoice number and date; shipment numbers; for each shipment parcels, weight with one decimal (8.0 kg), method, rate per kg, goods type, shipping charge; goods in Turkey (invoice value, paid by the customer, funded by the company, still owed for goods, commission); delivery fee; any discount; totals; payments received; remaining to collect.
- PDF download plus a print view that is clear in black and white.
- Shipping payments are tied to the shipment's delivery, so they are exact. Goods payments are recorded on the customer account, not on one receiving.

**Decision 2: how to show goods payments on an invoice.**
- **Recommended:** show them oldest-receiving-first as a *display only* allocation (no ledger change), so the invoice always adds up and matches the customer's balance.
- Alternative: show goods payments as one separate line "Goods payments received" without allocating them.

**Decision 3: keep a saved copy of each invoice.** Recommended: yes. A small `invoices` table stores the invoice number and the figures shown, so a reprint is identical even if rates change later. It posts no money.

### C3. Status steps
Load: Preparing, Loading, On the Way, **Arrived**, **Unloading**, **Ready for Delivery**, Closed.
- Charging customers and creating the deliveries stays at **Arrived** (as today), so no money timing changes.
- Drivers **cannot be assigned until the load is Ready for Delivery**. The delivery shows "Waiting for unloading" until then.
- Each step stores its own time. A load can only move forward one step at a time. Arrival cannot be processed twice (existing guard).

**Decision 4: loads that are already Arrived or checked in** (your test data). They would be blocked by the new rule. Recommended: mark loads that were already checked in before today as **Ready for Delivery** once, so nothing already in progress stops. This changes the status of existing loads, not any money.

### C4. Expense categories
A new small list "Expense categories" in Settings (name, on/off). The 12 existing categories are loaded into it so old expenses keep their category; Admin can add, rename and switch off categories. Separate from delivery areas.

**Decision 5: OK to add that list and link expenses to it** (a database change; old expenses unchanged)?

## D. Customer codes
Show the code the same way as today: prefix + number, for example **C-200** (the prefix stays editable in Settings). Admin may type a number 1 to 99999 when creating a customer; it must be free. Automatic numbering continues from the "Next #" in Settings > Numbering (you can set it to 200) and **skips any number already taken by hand**. Existing codes never change.

## E. Phases
1. Customer codes, created dates (DD/MM/YYYY) in lists and details, optional notes. **No decision needed. Built first.**
2. Admin: delete/archive loads, shipment delete in the lists, audit entries. No decision needed.
3. Delivery areas polish and expense categories (needs Decision 5).
4. Unloading and Ready for Delivery (needs Decision 4).
5. Goods funding and commission (needs Decisions 1 and C1 approval).
6. Invoice PDF and print (needs Decisions 2 and 3, and phase 5 for the goods lines).

## F. Approvals needed from you
1. Approve the goods funding and commission policy in C1, and choose A or B for the commission.
2. Invoice: approve the display allocation (Decision 2) and saved copies (Decision 3).
3. Approve the new load steps and the one-time status update of loads already checked in (Decision 4).
4. Approve the expense categories list (Decision 5).
