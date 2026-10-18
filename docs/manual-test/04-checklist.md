# 04 · Pass / Fail checklist

Mark each line **P** (pass), **F** (fail) or **N** (not tested). For every F write what you saw and the screen. Keep this file up to date between sessions.

Tester: ____________    Started: __/__/____    Finished: __/__/____    Build: the commit "Phase D: customer invoices" (17/10/2026) or later

## Legend

P = matches the guide exactly · F = different from the guide · N = not tested yet · B = blocked (cannot continue)


## PART A · Check-in and set-up

| Step | What | P / F / N / B | What I saw (if not P) |
|---|---|---|---|
| A1 | All five roles · sign in |  |  |
| A2 | Owner · check Settings |  |  |
| A3 | Owner · hide old junk (optional) |  |  |
| A4 | Turkey · add the 3 merchants |  |  |
| A5 | Turkey · add the 3 customers |  |  |
| A6 | Owner · set the rules |  |  |
| A7 | Finance · add the 3 employees |  |  |
| A8 | Lebanon · add 2 drivers, edit the existing one |  |  |
| A9 | Owner · expense categories (new) |  |  |

## PART B · Turkey: goods and shipments

| Step | What | P / F / N / B | What I saw (if not P) |
|---|---|---|---|
| B1 | Turkey · receive R1 |  |  |
| B2 | Turkey · receive R2 |  |  |
| B3 | Turkey · receive R3 (old fields filled) |  |  |
| B4 | Turkey · R1: the customer deals with the merchant |  |  |
| B5 | Turkey · R2: we pay the merchant (all of it), nothing paid yet |  |  |
| B6 | Turkey · confirm R2 again |  |  |
| B7 | Turkey · create S1 from R1 |  |  |
| B8 | Turkey · create S2 from R2 |  |  |
| B9 | Turkey · create S3 from R3 (should be stopped) |  |  |
| B10 | Owner · create S3 with approval |  |  |
| B11 | Turkey · direct shipment S4 (no receiving) |  |  |

## PART C · Loads

| Step | What | P / F / N / B | What I saw (if not P) |
|---|---|---|---|
| C1 | Turkey · create L1, L2, L3 |  |  |
| C2 | Turkey · put shipments on loads |  |  |
| C3 | Turkey · Turkey expenses X1, X2, X3 |  |  |
| C4 | Turkey · move loads along |  |  |

## PART D · Customer pays in advance

| Step | What | P / F / N / B | What I saw (if not P) |
|---|---|---|---|
| D1 | Finance · Rami pays 100.00 before anything arrives |  |  |

## PART E · Arrival in Lebanon

| Step | What | P / F / N / B | What I saw (if not P) |
|---|---|---|---|
| E1 | Lebanon · look at the arrival list |  |  |
| E2 | Lebanon · process arrival for every load |  |  |
| E2a | Lebanon · no driver before the load is Ready for Delivery (new) |  |  |
| E2b | Lebanon · Start Unloading, then Ready for Delivery (new) |  |  |
| E3 | Turkey/Owner · locks after arrival |  |  |

## PART F · Deliveries

| Step | What | P / F / N / B | What I saw (if not P) |
|---|---|---|---|
| F1 | Lebanon · Mariam (pay before release): assign a driver |  |  |
| F2 | Lebanon · take part payment at the office: 30.00 |  |  |
| F3 | Owner · approve and assign Joseph |  |  |
| F4 | Lebanon · assign Dev Driver to SHP-00001 |  |  |
| F5 | Driver · deliver SHP-00001 on the phone |  |  |
| F6 | Lebanon · deliver SHP-00004 with Khaled |  |  |
| F7 | Lebanon · finish SHP-00002 (Joseph) |  |  |
| F8 | Lebanon · SHP-00003 fails, is reassigned and delivered |  |  |
| F9 | Lebanon · Hassan pays the 350.00 at the office |  |  |

## PART G · Driver cash

| Step | What | P / F / N / B | What I saw (if not P) |
|---|---|---|---|
| G1 | Lebanon · full hand over, Dev Driver |  |  |
| G2 | Lebanon · part hand over, Khaled |  |  |
| G3 | Lebanon · second hand over with missing money |  |  |
| G4 | Owner · hand over with earnings kept back, Joseph |  |  |
| G5 | Finance · pay Dev Driver his earnings |  |  |
| G6 | Finance · advance to Khaled and part pay-back |  |  |

## PART H · Goods money, merchants, cash moves, expenses

| Step | What | P / F / N / B | What I saw (if not P) |
|---|---|---|---|
| H1 | Finance · Mariam pays 800.00 for goods |  |  |
| H2 | Finance · send money to Turkey: 1,500.00 |  |  |
| H3 | Owner · R3 goods: we fund 2,000.00 of 3,000.00, paid 500.00 |  |  |
| H4 | Finance · pay merchant M-002: 700.00 |  |  |
| H5 | Finance · employee advances |  |  |
| H6 | Finance · Hassan pays 1,000.00 for goods |  |  |
| H7 | Finance · move 800.00 to the safe |  |  |
| H8 | Lebanon and Finance expenses X4, X5, X6 |  |  |
| H9 | Finance · Check Balances (count against the system) |  |  |

## PART I · Final checks

| Step | What | P / F / N / B | What I saw (if not P) |
|---|---|---|---|
| I1 | Owner · Money Overview |  |  |
| I2 | Owner · Home |  |  |
| I3 | Owner · Reports |  |  |
| I4 | Owner · statements |  |  |
| I5 | Owner · close finished loads (optional) |  |  |

## PART J · Permissions and edge cases

| Step | What | P / F / N / B | What I saw (if not P) |
|---|---|---|---|
| J1 | Turkey: open `/money` or `/hand-over` by typing the address |  |  |
| J2 | Lebanon: open People → Employees or Money → Overview |  |  |
| J3 | Lebanon: look for **Customer Pays Us** on a customer |  |  |
| J4 | Finance: look for Shipping, Deliveries, Process Arrival |  |  |
| J5 | Driver: type `/customers`, `/money`, `/shipments` |  |  |
| J6 | Driver: open the phone app when another driver has jobs |  |  |
| J7 | Turkey: Record Expense → try to choose another office |  |  |
| J8 | Lebanon: Record Expense |  |  |
| J9 | Owner: set C-001 to **On Hold** (reason "Old invoice unpaid"); Turkey tries a new shipment for C-001 |  |  |
| J10 | Owner: set C-001 **Blocked** the same way |  |  |
| J11 | Any: enter 0, a negative amount, or text in any money box |  |  |
| J12 | Any: submit a form with a required box empty |  |  |
| J13 | Finance: collect payment more than left |  |  |
| J14 | Owner: try to delete a customer, merchant or driver that has history |  |  |
| J15 | Turkey: confirm goods "We pay the merchant" with cash we already paid greater than 0 (use a spare receiving, or just look at the form) |  |  |
| J16 | Any: check every date shown |  |  |
| J17 | Any: resize the browser to 390px |  |  |
| J18 | Owner: look for Users & Access in Settings (only Admin has it) |  |  |
| J19 | Turkey: look for Start Unloading / Mark Ready for Delivery (not offered) |  |  |

## PART K · Invoices (new)

| Step | What | P / F / N / B | What I saw (if not P) |
|---|---|---|---|
| K1 | Owner · invoice for Mariam |  |  |
| K2 | Owner · download and print |  |  |
| K3 | Owner · invoice for Hassan |  |  |
| K4 | Owner · invoice for Rami (two shipments) |  |  |
| K5 | Owner · the saved copy never changes |  |  |
| K6 | Roles · who can see invoices |  |  |

## Money checkpoints (from 03-financial-verification.md)

| After | Matches? (P/F) | Difference seen |
|---|---|---|
| Part B |  |  |
| Part C |  |  |
| Part D |  |  |
| Part E |  |  |
| Part F |  |  |
| Part G |  |  |
| Part H |  |  |
| Invoices (K1, K3, K4 totals and remaining) |  |  |
| Final snapshot (Money Overview) |  |  |
| Company Profit report |  |  |
| Cash With Drivers report |  |  |
| Who Owes What report |  |  |
| Merchant Activity report |  |  |
| Turkey / Lebanon Expenses report |  |  |
| Load Profitability report |  |  |

## Sign-off

- [ ] Every step is P, or every F is written up and sent to the developer
- [ ] Money checkpoints all match
- [ ] Questions in 05-findings-and-questions.md are answered

Signed: ____________   Date: __/__/____
