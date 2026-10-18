# 03 · Financial verification

All figures are what the code should produce for the data in `01-test-data.md` and the steps in `02-step-by-step.md`. Each currency is kept apart: USD, TRY and LBP are never added together (no exchange rate is defined in the app).

Sign rules used by the app:
- Customer: positive = the customer owes us. Negative = paid in advance (credit).
- Merchant: positive = we owe the merchant.
- Cashbox: positive = cash in the box.
- Driver "cash held": positive = the driver holds company cash. "Missing": positive = driver owes it. "Advance": positive = driver owes it. "Earnings": positive = we owe the driver.
- Employee: positive = the employee owes us an advance.

Starting balance for **every** account below is **0.00**.

---
## 1. Customers (USD)

| Step | Event | Rami C-001 | Mariam C-002 | Hassan C-003 |
|---|---|---|---|---|
| start | | 0.00 | 0.00 | 0.00 |
| B5 | goods confirmed, we pay the merchant, 1% commission (R2) | | +2,400.00 +24.00 → **2,424.00** | |
| D1 | pays 100.00 Shipping in advance | −100.00 → **−100.00** | | |
| E2 | arrival: shipping charged | +150.00 +37.50 → **87.50** | +51.00 → **2,475.00** | +600.00 → **600.00** |
| F2 | office collects 30.00 | | −30.00 → **2,445.00** | |
| F5 | Dev Driver collects 150.00 | −150.00 → **−62.50** | | |
| F6 | Khaled collects 37.50 | −37.50 → **−100.00** | | |
| F7 | Joseph collects 21.00 | | −21.00 → **2,424.00** | |
| F8 | Khaled collects 250.00 | | | −250.00 → **350.00** |
| F9 | office collects 350.00 | | | −350.00 → **0.00** |
| H1 | pays 800.00 Goods | | −800.00 → **1,624.00** | |
| H3 | goods confirmed: we fund 2,000.00 at 1% (R3) | | | +2,000.00 +20.00 → **2,020.00** |
| H6 | pays 1,000.00 Goods | | | −1,000.00 → **1,020.00** |
| **final** | | **−100.00** (paid in advance) | **1,624.00** owed | **1,020.00** owed |

Shipping charged (information): Rami 187.50 (150.00 + 37.50), Mariam 51.00, Hassan 600.00 = **838.50**.
Hassan is over his limit of 300.00 at the end (1,020.00): the app should warn.

## 2. Merchants (USD, what we owe)

| Step | Event | M-001 Yilmaz | M-002 Anadolu | M-003 Kaya |
|---|---|---|---|---|
| B4 | R1: customer deals with merchant | 0.00 (nothing posted) | | |
| B5 | R2 confirmed, we fund all 2,400.00, paid now 0 | | +2,400.00 → 2,400.00 | |
| H3 | R3 confirmed: we fund 2,000.00, paid 500.00 | | | +2,000.00 −500.00 → **1,500.00** |
| H4 | we pay 700.00 | | −700.00 → **1,700.00** | |
| **final** | | **0.00** | **1,700.00** | **1,500.00** |

Total we owe merchants: **3,200.00**. This is **not** company income or expense. The merchant is owed only what **we** funded (R3: 2,000.00, not 3,000.00); the 1,000.00 Hassan paid the merchant himself never appears.

## 3. Cashboxes

| Step | Event | LCU | TCU | SAFE | TCT (TRY) | LCL (LBP) |
|---|---|---|---|---|---|---|
| start | | 0.00 | 0.00 | 0.00 | 0.00 | 0.00 |
| C3 | X3 trucking from TCT | | | | −1,200.00 | |
| D1 | Rami pays 100.00 | 100.00 | | | | |
| F2 | office collects 30.00 | 130.00 | | | | |
| F9 | office collects 350.00 | 480.00 | | | | |
| G1 | Dev hand over 150.00 | 630.00 | | | | |
| G2 | Khaled hand over 200.00 | 830.00 | | | | |
| G3 | Khaled hand over 80.00 | 910.00 | | | | |
| G4 | Joseph hand over 15.00 | 925.00 | | | | |
| G5 | pay Dev earnings 5.00 | 920.00 | | | | |
| G6 | advance to Khaled 40.00 | 880.00 | | | | |
| G6 | Khaled pays back 15.00 | 895.00 | | | | |
| H1 | Mariam goods payment 800.00 | 1,695.00 | | | | |
| H2 | transfer to TCU 1,500.00 | 195.00 | 1,500.00 | | | |
| H3 | pay merchant at confirmation 500.00 | | 1,000.00 | | | |
| H4 | pay M-002 700.00 | | 300.00 | | | |
| H5 | Ahmad advance 100.00 | | 200.00 | | | |
| H5 | Ahmad pays back 60.00 | | 260.00 | | | |
| H5 | Layla advance 120.00 | 75.00 | | | | |
| H6 | Hassan goods payment 1,000.00 | 1,075.00 | | | | |
| H7 | transfer to SAFE 800.00 | 275.00 | | 800.00 | | |
| H8 | X4 handling 25.00 | 250.00 | | | | |
| H8 | X5 generator fuel | | | | | −900,000.00 |
| H8 | X6 warehouse 100.00 | | 160.00 | | | |
| **final** | | **250.00** | **160.00** | **800.00** | **−1,200.00** | **−900,000.00** |

USD cash in all boxes: 250.00 + 160.00 + 800.00 = **1,210.00**.
TRY and LBP go below zero because the app has no way to add money to them (finding F-02). Do not mark that as a bug in the arithmetic; it is a question for the owner.

## 4. Driver money (USD)

| Step | Event | Dev Driver held / earn | Khaled held / missing / advance / earn | Joseph held / earn |
|---|---|---|---|---|
| F5 | Dev collects 150.00; delivered | 150.00 / 5.00 | | |
| F6 | Khaled collects 37.50; delivered | | 37.50 / 0 / 0 / 4.00 | |
| F7 | Joseph collects 21.00; delivered | | | 21.00 / 6.00 |
| F8 | S3 failed (no change); Khaled collects 250.00; delivered | | 287.50 / 0 / 0 / 8.00 | 21.00 / 6.00 |
| G1 | Dev hands over 150.00 | 0.00 / 5.00 | | |
| G2 | Khaled hands over 200.00 | | 87.50 / 0 / 0 / 8.00 | |
| G3 | Khaled hands over 80.00 + missing 7.50 | | 0.00 / **7.50** / 0 / 8.00 | |
| G4 | Joseph: 15.00 received + 6.00 earnings kept back | | | 0.00 / 0.00 |
| G5 | Pay Dev earnings 5.00 | 0.00 / **0.00** | | |
| G6 | Advance 40.00 to Khaled, he pays back 15.00 | | 0.00 / 7.50 / **25.00** / 8.00 | |
| **final** | | held 0.00, earn 0.00 | held 0.00, missing **7.50**, advance **25.00**, earn **8.00** | held 0.00, earn 0.00 |

Driver earnings are costs when the delivery is marked delivered (5.00 + 4.00 + 6.00 + 4.00 = 19.00). Paying them out, keeping them back, advances and pay-backs are cash moves, **not** more expenses.

## 5. Employees (USD)

| Employee | Advance | Pay-back | Final owes us |
|---|---|---|---|
| Ahmad Salloum | 100.00 | 60.00 | **40.00** |
| Layla Nasser | 120.00 | 0.00 | **120.00** |
| Omar Dib | 0.00 | 0.00 | **0.00** |

Money Overview "Advances Not Paid Back" = employees 160.00 + driver (Khaled) 25.00 = **185.00**.

## 6. Shipping income, expenses and profit

### Shipping income (cash basis: when money is received)
| Source | Amount |
|---|---|
| Collections on deliveries (Dev 150.00, Khaled 37.50, office 30.00, Joseph 21.00, Khaled 250.00, office 350.00) | 838.50 |
| Customer payment marked Shipping (Rami, advance) | 100.00 |
| **Shipping collected (company income)** | **938.50** |

Not income: goods payments 800.00 + 1,000.00 = **1,800.00** (this includes the commission part of what the customers repay) (shown as "Goods Money (Not Income)"), merchant payments, advances, hand overs, transfers, money kept by drivers.

### Commission earned (income when the funding is confirmed, shown on its own line)
| Receiving | Funded | Rate | Commission |
|---|---|---|---|
| R2 | 2,400.00 | 1% | 24.00 |
| R3 | 2,000.00 | 1% | 20.00 |
| **Commission earned** | | | **44.00** |

It is counted when the funding is confirmed (B5, H3), not when the customer pays it. It is kept apart from "Shipping Collected" (cash received).

### Expenses
| Currency | Items | Total |
|---|---|---|
| USD | X1 420.00 · X4 25.00 · X6 100.00 · driver costs 19.00 | **564.00** |
| TRY | X2 3,500.00 · X3 1,200.00 | **4,700.00** |
| LBP | X5 900,000.00 | **900,000.00** |

By office: Turkey = USD 420.00 and TRY 4,700.00 · Lebanon = USD 44.00 (25.00 + 19.00) and LBP 900,000.00 · Company (entered by Finance) = USD 100.00.

### Company profit (per currency)
| Currency | Shipping collected | Commission earned | Expenses | Profit |
|---|---|---|---|---|
| USD | 938.50 | 44.00 | 564.00 | **418.50** |
| TRY | 0.00 | 0.00 | 4,700.00 | **−4,700.00** |
| LBP | 0.00 | 0.00 | 900,000.00 | **−900,000.00** |

Cash-basis note: the 100.00 advance is income when received even though no shipment was charged for it yet, so shipping income (938.50) is higher than shipping charged (838.50). This follows the rule already approved. See question Q-06.

### Per load (Load detail page, shipping charged compared with linked expenses; a different label from company profit)
| Load | Shipping charged | USD expenses linked | Other currency linked |
|---|---|---|---|
| AIR-0001 | 201.00 (150.00 + 51.00) | 456.00 (420.00 + 25.00 + driver costs 5.00 + 6.00) | TRY 3,500.00 |
| SEA-0001 | 600.00 | 4.00 (driver cost) | none |
| AIR-0002 | 37.50 | 4.00 (driver cost) | none |

If the page shows these differently, write down exactly what it shows. TRY must never be added to USD.

---
## 7. Final snapshot (what Money → Overview must show)

| Box | Expected |
|---|---|
| Money customers owe | USD **2,644.00** (2 customers; Hassan 1,020.00, Mariam 1,624.00) |
| Cash with drivers | **Nothing** |
| Advances not paid back | USD **185.00** |
| Money we owe merchants | USD **3,200.00** (Kaya 1,500.00, Anadolu 1,700.00) |
| Money we owe drivers | USD **8.00** |
| Paid in advance | USD **100.00** (1 customer) |
| Cash available | Lebanon Cash USD 250.00 · Turkey Cash USD 160.00 · Lebanon Safe USD 800.00 · Turkey Cash TRY −1,200.00 · Lebanon Cash LBP −900,000.00 |
| This month: money in | USD 938.50 |
| This month: goods money received | USD 1,800.00 |
| This month: costs | USD 564.00 · TRY 4,700.00 · LBP 900,000.00 |
| This month: commission earned | USD 44.00 (own line in the Company Profit report) |
| This month: profit | USD 418.50 · TRY −4,700.00 · LBP −900,000.00 |
| Alerts | "1 customer is over their limit" · "Some driver money is recorded as missing" |

Hand Over page: holding 0.00 · missing USD 7.50 · advances to drivers USD 25.00 · we owe drivers USD 8.00.

"This month" means the calendar month of the day you run the test. If the test crosses 31/10 → 01/11, money in and costs entered on different sides of the month change will not add up; run it within one month.

## 8. Checkpoints (quick compare after each part)

| After | Check |
|---|---|
| Part B | all money still 0.00 except Mariam 2,424.00 owed and M-002 2,400.00 owed |
| Part C | TCT −1,200.00; expenses USD 420.00, TRY 4,700.00 in the list |
| Part D | Rami −100.00; LCU 100.00 |
| Part E | Rami 87.50, Mariam 2,475.00, Hassan 600.00; loads Ready for Delivery (E2b); 4 deliveries (150.00, 51.00, 600.00, 37.50) |
| Part F | LCU 480.00; held: Dev 150.00, Khaled 287.50, Joseph 21.00; Rami −100.00, Mariam 2,424.00, Hassan 0.00 |
| Part G | LCU 895.00; held all 0.00; Khaled missing 7.50, advance 25.00, earnings 8.00 |
| Part H | LCU 250.00, TCU 160.00, SAFE 800.00; customers −100.00 / 1,624.00 / 1,020.00; merchants 0.00 / 1,700.00 / 1,500.00 |

## 9. Invoices (Part K)

| Invoice | Shipping | Goods owed (funded + commission) | Total | Recorded payments | Estimated payments | Remaining |
|---|---|---|---|---|---|---|
| Mariam, SHP-00002 | 51.00 | 2,400.00 + 24.00 = 2,424.00 | 2,475.00 | 51.00 (30.00 + 21.00) | 800.00 (goods) | **1,624.00** |
| Hassan, SHP-00003 | 600.00 | 2,000.00 + 20.00 = 2,020.00 | 2,620.00 | 600.00 (250.00 + 350.00) | 1,000.00 (goods) | **1,020.00** |
| Rami, SHP-00001 + SHP-00004 | 187.50 | 0.00 (goods paid by the customer directly) | 187.50 | 187.50 (150.00 + 37.50) | 0.00 | **0.00** |

Each remaining figure equals the customer's balance when no other shipment is open for that customer (Rami's account also holds his 100.00 advance, shown as −100.00; the invoice never shows more paid than owed). "Estimated" means payments on the account that are not tied to one shipment, spread oldest first, display only; the ledger is not touched.
