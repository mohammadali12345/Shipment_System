# How shipping is charged today, and what needs your decision

Written 18/10/2026 (decision D-9: document the formula, never change it silently).
Nothing in this file has been changed in the system. Items marked **Decision needed** are waiting for you.

## The formula, exactly as the system does it

For every shipment:

1. **Weight** is stored in kg with 3 decimals (for example 8.460). A weight is accepted from 0.001 upward (0.01 works). A weight with more than 3 decimals is now **refused**, not rounded. Weight is never added or multiplied with floating-point numbers.
2. **Rate per kg** is chosen in this order: a rate typed on the shipment (manual, needs a reason), else the customer's own rate for Air or Sea, else the standard rate in Settings → Pricing.
3. **Base charge** = weight × rate, rounded **once** to 2 decimals (half up: 0.075 becomes 0.08).
4. **Final charge** = base charge + delivery fee + additional fees − discount, rounded to 2 decimals.
5. The final charge is posted to the customer's account when the load arrives in Lebanon. The shipment keeps the weight, rate and charge it was created with.

Worked examples (checked by tests): 8.46 kg × 7.50 = 63.45; with a 1.00 delivery fee and a 0.50 discount the final charge is 63.95. 0.01 kg × 7.50 = 0.075, shown and charged as 0.08.

## What the invoice shows

The invoice now shows the weight that was billed: one decimal when that is exact (8.0, 8.5), and two or three decimals when the weight has them (8.46, 8.457). Before, it showed one decimal only, so 8.46 kg appeared as 8.5 kg next to a charge calculated on 8.46. Invoices already saved keep what they showed; they are never changed.

## Differences you should know about

| # | Today | Why it matters | Status |
|---|---|---|---|
| 1 | **A rate with more than 2 decimals is rounded to 2 decimals before billing.** A customer rate of 6.125 is billed at 6.13. | The customer's profile says 6.125 but the shipment is charged 6.13 (0.005 per kg more). On 400 kg that is 2.00 extra. | **Decision needed.** Options: (a) keep 2 decimals and refuse rates with more at the customer form (nothing changes for existing prices: all real rates today have 1 decimal); (b) allow up to 4 decimals and bill exactly. Today's behaviour is pinned by a test so it cannot change by accident. |
| 2 | The base charge is rounded once, after multiplying. | Fine and standard. Listed so nobody is surprised that 0.075 → 0.08. | No decision needed. |
| 3 | The invoice's **rate per kg** column shows up to 4 decimals trimmed (6.13), the **shipment** stores 4 decimals (6.1300). | Same number, different length. | No decision needed. |
| 4 | Customer rates are not checked for decimals or limits when saved (that arrives with the shared validation in the next phase). | A mistyped rate is accepted. | Covered by the next phase. |

Real data today (read only, 18/10/2026): 6 shipments, all with whole-kg weights, all rates with 1 decimal. No existing charge is affected by item 1.

## The goods value rule (decision D-7)

A goods value must be **above zero**, or **exactly zero only when "No goods value" is chosen on purpose**. Negative values are refused. The same rule applies on the Receive Goods form, the Create Shipment form, the shipment edit form, the API and the database. The two real receivings that already had a goods value of 0 (RCV-0004 and RCV-0006) and their shipments were **kept exactly as they are**: the migration only marks them "No goods value" so they satisfy the rule (their value stays 0). A receiving with "No goods value" has no goods money to confirm or fund. Imports of receivings and shipments, when they are built, must use the same rule (today only customers and merchants can be imported).
