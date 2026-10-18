# 05 · What I found while preparing, and questions for the owner

Found by reading the code and screens on 15/10/2026. Nothing here was changed (except the one wrong hint text in F-18). **F** = something missing or odd in the application. **Q** = a business rule I will not decide on my own: please answer.

## A. Rules the application follows today (so you can compare with what you expect)

1. **Shipping charge** = weight × rate + delivery fee + extra fees − discount, rounded to 2 decimals. Only weight × rate can be entered on screen today (F-06).
2. **Rate used**: the manual rate if one is given, else the customer's own Air/Sea rate if set, else the default Settings rate for that method (USD).
3. **The charge is posted to the customer when the load's arrival is processed**, not when the shipment is created. At that moment a delivery (amount due = the charge) is created.
4. A shipment's method (Air/Sea) must match its load's method. Shipments can leave a load only while it is Preparing or Loading. A load cannot be edited after arrival is processed.
5. **Load status path**: Preparing → Loading → On the Way → Arrived → **Unloading → Ready for Delivery** → Closed (Preparing can go straight to On the Way). Checking a load in at Arrived still creates the deliveries and charges once. A driver cannot be assigned or start delivering until the load is Ready for Delivery. Loads checked in before these steps existed were not moved automatically; the owner confirms them by hand.
6. **Delivery status path**: Ready → Assigned → Out for Delivery → Delivered or Failed. Failed needs a reason and can be assigned again. Delivered stops all further changes.
7. A collection on a delivery cannot be more than what is left to pay. An office user chooses a cashbox, or leaves the money with the assigned driver. A driver on the phone always holds the cash.
8. **Driver cash** is not company cash until a hand over. Default hand over = everything. Money not handed over stays "held", or is recorded as missing with a reason. Keeping earnings or advances back needs the owner/admin permission and a reason.
9. **Driver earning** (the driver's default, or a value set on the delivery) becomes a cost, and money we owe the driver, when the delivery is marked Delivered.
10. **Customer rules**: Active / On Hold / Blocked / Inactive. On Hold and Blocked need a manager's written approval to create a shipment or release a delivery (assign driver or send out). Inactive cannot be approved. "Must pay before release" checks the money collected **on the delivery**. The credit limit is checked when a shipment is created: customer balance + shipments not yet charged + the new charge.
11. **Goods money** is posted once per receiving, by "Who pays the merchant?". "Customer deals with the merchant" posts nothing. "We pay the merchant (all or part)": we choose the amount we fund (F); the customer pays the rest to the merchant directly (never posted). The customer owes F plus commission on F only; we owe the merchant F; cash we pay now (up to F) reduces the payable and the cashbox. The standard commission (1%) is set by the Admin; only Admin or Owner can use another percentage for one receiving.
12. **Income** = collections on deliveries + customer payments marked Shipping, counted when received, **plus commission earned**, counted when the goods funding is confirmed and shown on its own line. Goods payments and the funded amount are never income. **Expenses** are every recorded expense. **Profit** = shipping collected + commission earned − expenses, per currency.
13. Advances to staff or drivers, pay-backs, hand overs, transfers, merchant payments and shortages are never income or expense.
14. Cash payments, collections and expenses paid "from cash" move a cashbox of the same currency. Bank transfer, check and card payments do **not** move any cashbox.
15. Turkey staff can only record Turkey expenses, Lebanon staff only Lebanon expenses.
16. Check Balances only records a count against the system. It never moves money.
17. **Invoices** (Owner and Admin by default; the Admin can allow others): built from chosen shipments and saved as an unchangeable copy; saving posts no money. Download PDF is branded, Print is plain black and white. Payments are shown as **Recorded** (collected on the shipment) and **Estimated** (account payments spread oldest first, display only).
18. **Expense categories** are managed in Settings (Admin/Owner). The 12 original ones are built in. Old expenses never change.
19. Only the **Admin** manages users and permissions. The Admin sets who may archive and delete records.

## B. Findings (missing or odd)

| ID | Finding | Why it matters | How the test handles it |
|---|---|---|---|
| F-01 | **Everything is USD.** Receive Goods and Create Shipment have no currency choice (always USD). Customer, merchant and employee accounts are created in USD, one currency per account, and a driver holds one currency. TRY and LBP exist only for expenses and cashboxes. | You cannot bill or collect in TRY or LBP. A merchant paid in Turkish Lira cannot be recorded in TRY. | TRY and LBP are tested through expenses and cashboxes only. See Q-01. |
| F-02 | **No way to put money into a cashbox** (no opening balance, no owner deposit). TRY and LBP cashboxes cannot receive money at all (payments are USD, transfers need the same currency on both sides). Cashboxes may go below zero (no stop). | Cashbox figures can be negative. Turkey needs cash from somewhere. | The test moves USD from Lebanon to Turkey by Transfer (T1). TRY and LBP end negative on purpose. See Q-02. |
| F-03 | Bank transfer, check and card payments are recorded on the customer account but touch no cashbox or bank account. | Money received by bank is not visible in any cash figure. | Test uses Cash only. See Q-08. |
| F-04 | A payment recorded on the customer's account ("Customer Pays Us") is **not linked to a delivery**. It does not reduce a delivery's amount due, and it does not satisfy "must pay before release". An advance stays as credit and the driver is still asked to collect the full amount. | Customers can be asked twice; staff may think a prepaid customer has paid. | Steps D1 and F5 show it (Rami's credit stays at 100.00). See Q-04, Q-05. |
| F-05 | The credit limit counts the **whole** customer balance including goods money. | A customer who owes only goods can be stopped from new shipments. | Hassan's limit is 300.00; the check happens before goods are confirmed. See Q-07. |
| F-06 | Delivery fee, extra fees, discount and manual rate exist in the database and the API but **no screen can enter them**. The setting "Allow Changing the Rate by Hand" is not used by any screen. | Cannot test those prices; staff cannot give a discount. | Not tested. |
| F-07 | **Cashboxes cannot be created or renamed** in the app. The 5 existing ones have no names. | The cashbox choices say only "Cashbox (USD)". The app preselects a cashbox whose name contains "Lebanon". | I name them in the test copy (see 00). |
| F-08 | The Users screen cannot link a new driver to a login. Only DRV-001 has one. | Only one driver can use the phone app. | Khaled and Joseph are handled by the office. |
| F-09 | **FIXED 15/10/2026.** The Arrival screen listed at most 2 loads, only those not yet checked in, so a load marked Arrived (especially an empty one) vanished. It now has On the Way / Waiting to Check In / Checked In tabs that list every load. | | Step E1. |
| F-10 | Receive Goods has three old goods-payment fields (arrangement, amount paid, "payment confirmed (legacy)") that post **no** money. The real step is "Who pays the merchant?". | Staff may think they recorded a payment. | Step B3 proves it. |
| F-11 | The transfer code only checks same currency and different accounts. The screen may offer customers or merchants as source or destination. | Money could be moved to or from a party account by mistake. | Step H2 asks you to look. |
| F-12 | A delivery can be marked Delivered with money still owed, for any rule except "must pay before release". | Delivered but unpaid for a "pays on delivery" customer. | Step F8 does it on purpose. See Q-03. |
| F-13 | **FIXED 15/10/2026.** The Shipments list had no create button, the receiving row hid Create Shipment in a menu, and the load page's "Add Shipments" only jumped to the Shipments list. Now: New Shipment button, a how-to line, visible Create Shipment on each receiving, and a working Add Shipments picker on the load. | | B7, B11, C2. |
| F-21 | **FIXED 15/10/2026.** Turkey and Lebanon staff could not read the currency list (it needed a finance permission), so Receive Goods, Create Shipment and Record Expense said "No currency configured" for them. Any signed-in user can now read the currency codes. | | B1, B7, C3. |
| F-22 | **FIXED 15/10/2026.** An empty load could be marked On the Way or Arrived, which locked it with nothing to deliver and no way to add shipments. Empty loads now cannot leave or arrive, and a load that has arrived cannot take more shipments. | | C4, E2. |
| F-14 | Finance cannot open Receiving, so only Turkey (no cash) or Owner/Admin (with cash) can confirm goods payments. Turkey cannot change the commission either. | Finance cannot post goods money. | Steps B4, B5, H3. See Q-11. |
| F-15 | An expense saved without "paid from cash" has no later way to be marked paid. No supplier payable list exists. | Unpaid invoices (e.g. freight) cannot be tracked. | X1 and X2 are saved unpaid. See Q-12. |
| F-16 | A payment to a merchant is not limited to what we owe. | We can overpay a merchant (negative owed). | Not tested. See Q-13. |
| F-17 | "This month" on Money Overview and Home is the calendar month of today (UTC). | A test across month end gives odd totals. | Run the test within one month. |
| F-18 | The hint under Money → Cash said "Move money between cashboxes here" but the Transfer button is on Payment History. | Wrong hint. | **Corrected** (it now says to use Payment History). |
| F-20 | Check Balances can only count driver and employee accounts with a balance. It cannot count a cashbox, so there is no way to compare real cash in a box with the system. | The most useful cash check is missing. | Step H9 counts employees instead. See Q-14. |
| F-19 | Reference data contains test leftovers: goods types `a`, `fds`; area `chwayfat`. | Shows up in dropdowns. | Step A3. |

## C. Questions for the owner (please answer before or while testing)

| ID | Question | My recommendation |
|---|---|---|
| Q-01 | Do you need to bill customers and pay merchants in TRY or LBP, or is USD enough for shipping and goods? | Keep USD for shipping. Allow TRY for merchant goods only if Turkish merchants are paid in lira. Decide before building anything. |
| Q-02 | How should cash get into a cashbox (opening balance, owner deposit, a "Fund cashbox" action)? Should a cashbox be allowed to go below zero? | Add an explicit "Add money to cashbox" with a reason, and warn (not block) when it would go below zero. |
| Q-03 | May a "pays on delivery" customer's delivery be marked Delivered with money still owed? | Warn and ask for a reason; keep the debt. |
| Q-04 | Should money a customer paid in advance be applied to the next delivery's amount due? | Yes, with a visible "Credit used" line, never silently. |
| Q-05 | Should a customer payment on the account count as "paid" for a customer who must pay before release? | Yes, if it is marked Shipping and covers the charge. |
| Q-06 | Confirm: an advance counts as income the day it is received (cash basis, as approved earlier), even before the shipment is charged? | Keep, since you approved cash basis. Show it as "received in advance" on the profit report. |
| Q-07 | Should the credit limit count goods money, or shipping only? | Shipping only, with goods shown on a separate line. |
| Q-08 | Do you want one or more bank accounts (bank transfer, check, card) instead of leaving them out of cash? | Yes: bank accounts as a second kind of cashbox. |
| Q-09 | OK to name the 5 cashboxes in the test copy as proposed in 00? (Real names stay your decision.) | Yes for the copy. |
| Q-10 | OK to leave the junk reference data (a, fds, chwayfat) for you to deactivate in A3? | Yes. |
| Q-11 | Should Finance be able to confirm "Who pays the merchant?" (it needs Receiving access today)? | Give Finance just that action. |
| Q-12 | Do you need a list of unpaid invoices (supplier payables) with a "Pay" action? | Yes if freight and customs are paid after the expense is recorded. |
| Q-13 | Should paying a merchant more than we owe be blocked? | Block, with a manager override and a reason. |
| Q-14 | Do you want Check Balances to count cashboxes (counted cash against system cash)? | Yes: it is the daily cash check a manager expects. |
