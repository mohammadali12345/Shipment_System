> **Updated 17/10/2026 to match the application as it is now. Read this first.**
> 1. **Admin** is a separate login. Only the Admin manages users and permissions (Settings → Users & Access). Owner and Admin can both create, view, download and print customer invoices.
> 2. **Goods and commission.** "Who pays the merchant?" now offers **We pay the merchant (all or part)**. You enter the amount **we fund**; the rest the customer pays the merchant directly and is never posted. A **commission** (standard 1%, set by the Admin in Settings → Pricing) is charged on the funded amount only. It is our income from the moment the funding is confirmed ("Commission Earned"), separate from shipping cash received. All expected numbers below already include it.
> 3. **Load stages.** After Arrived there are two new steps: **Unloading** and **Ready for Delivery** (steps E2a, E2b). A driver cannot be assigned until the load is Ready for Delivery.
> 4. **Expense categories** are now a list the Admin/Owner manages in Settings (step A9).
> 5. **Invoices** (Part K): People → Customer → Invoices.
> 6. Also new: a Created date column (DD/MM/YYYY) in lists, descriptions are optional on most forms, the Admin can choose a customer number, light/dark theme, and the Admin sets who may archive or delete records.
> 7. **Your own records.** You already entered test records in the real application. Where this guide says C-001, SHP-00001 and so on, use the next free numbers and follow the same logic. The expected balances only match if you enter exactly the data in `01-test-data.md` on an empty system; otherwise compare against the rules in `05` (or ask me to work out the expected figures for your data).

# 02 · Step-by-step guide

Follow the steps **in order**. Numbers in step results are USD unless written otherwise. Data is in `01-test-data.md`. Expected balances after each part are in `03-financial-verification.md`. Mark Pass or Fail in `04-checklist.md`.

How to read a step:
**Role** = who signs in · **Open** = where to click · **Enter** = what to type · **Do** = the button · **Expect** = what you should see · **Bug if** = what means something is wrong.

Menus at the time of writing: Owner and Admin: Home, Shipping, Deliveries, People, Money, Reports, Settings (Admin also has Users & Access inside Settings) · Finance: Home, Money, People, Reports, Tools · Turkey: Home, Shipping, People, Expenses, Tools · Lebanon: Home, Shipping, Deliveries, Money, Customers, How It Works · Driver: phone app only.
Tabs: **Shipping** = Receiving, Shipments, Loads, Arrival · **Deliveries** = Deliveries, Drivers · **People** = Customers, Merchants, Employees · **Money** = Overview, Who Owes Money, Hand Over, Expenses, History (with Payment History, Cash, Check Balances).

---
## PART A · Check-in and set-up

**A1 · All five roles · sign in**
- Role: Owner, Admin, Finance, Turkey, Lebanon, Driver (each in a private window).
- Open: the login page of the app (`http://127.0.0.1:5173`).
- Do: sign in with the usual email and password for each role.
- Expect: each lands on Home (Driver lands on "My deliveries"). Menus match the list above. Home shows zeros ("0", "None") on an empty system. Money → Overview shows nothing owed and 5 cashboxes at 0.00. Only Admin sees Settings → Users & Access.
- Bug if: any login fails, a menu entry is missing or extra, any page shows old customers, or a number is not zero.

**A2 · Owner · check Settings**
- Open: Settings → Pricing, Currencies, Areas & Drivers, Goods Types, Expense Categories, Airports / Ports, Numbering.
- Expect: Air rate 7.50 and Sea rate 5.50 ($/kg); currencies USD, TRY, LBP; areas include Beirut, Dahieh, Jounieh, Tripoli, Baabda; goods types include Clothes, Electronics, Shoes, General; Airport Istanbul, Mersin Port; Pricing also shows **Goods Funding Commission 1** (percent); Numbering shows next customer number 1, shipment 1, load 1 and so on (and Invoice).
- Bug if: a rate is different, or a next number is not 1 (driver next number should be 2).

**A3 · Owner · hide old junk (optional)**
- Open: Settings → Goods Types: Deactivate `a` and `fds`. Areas & Drivers: Deactivate `chwayfat`.
- Expect: they disappear from the dropdowns in later forms. Bug if: still selectable in new forms.

**A4 · Turkey · add the 3 merchants**
- Open: People → Merchants → **Add Merchant**.
- Enter: from the Merchants table (business name, phone, address, type, notes).
- Do: **Add Merchant** (once per merchant).
- Expect: codes M-001, M-002, M-003 in order; the list shows 3; each opens a profile with balance 0.00.
- Bug if: a code is skipped, the type is wrong, or a duplicate is allowed without warning (try adding M-001 again with the same phone: expect a warning or refusal, note what happens).

**A5 · Turkey · add the 3 customers**
- Open: People → Customers → **New Customer**.
- Enter: name, phone, area, address (from the Customers table). Do not touch the rules yet.
- Do: **Save Customer**.
- Expect: codes C-001, C-002, C-003 (only an Admin sees an optional "Customer number" box; leave it empty). A Created date (DD/MM/YYYY) shows in the list. Status Active. On each form, "How does this customer pay for shipping?" and "Most this customer may owe us" are greyed with "Only a manager can change this." (Turkey cannot change rules.)
- Bug if: Turkey can change rules, or the code is wrong.

**A6 · Owner · set the rules**
- Open: People → Customers → C-002 → Edit.
- Enter: rule **Must pay before the goods are released**; Air rate / kg **6.00**. Save Changes.
- Open: C-003 → Edit. Rule **Trusted — can pay later**; Most this customer may owe us **300.00**; Sea rate / kg **5.00**. Save Changes.
- Expect: values saved and shown on the profile. C-001 stays on defaults.
- Bug if: a value does not save or changes after reopening.

**A7 · Finance · add the 3 employees**
- Open: People → Employees → **Add Employee**.
- Enter: full name, phone, role, department (Employees table). Do: **Add Employee**.
- Expect: EMP-001..003, each with advance balance 0.00.
- Bug if: Turkey or Lebanon can add employees (they must not see Employees).

**A8 · Lebanon · add 2 drivers, edit the existing one**
- Open: Deliveries → Drivers → **Add Driver**.
- Enter: Khaled Mansour, 70 123 456, default delivery earning 4.00, areas Beirut, Dahieh, Baabda. Then Joseph Karam, 03 998 877, 6.00, Jounieh, Tripoli. Do: **Add Driver**.
- Then open Dev Driver (DRV-001) → Edit → default delivery earning **5.00** → Save.
- Expect: DRV-002 Khaled, DRV-003 Joseph, DRV-001 earning 5.00. Each driver shows holding 0.00.
- Bug if: codes wrong, areas not saved, or earning not saved.

**A9 · Owner · expense categories (new)**
- Open: Settings → Expense Categories.
- Expect: the 12 original categories, each marked **Built in** and Active.
- Do: add **Port fees**. Open Money → Expenses → Record Expense (do not save): Port fees is in the Category list. Back in Settings press **Deactivate** on Port fees: it is no longer offered in Record Expense. Then press **Activate** again or leave it off.
- Bug if: a built-in category is missing, a switched-off category is still offered, or an existing expense changes.

---
## PART B · Turkey: goods and shipments

**B1 · Turkey · receive R1**
- Open: Shipping → Receiving → **Receive Goods**.
- Enter: Customer C-001 (search by name or phone), Merchant M-001, Goods Type Clothes, description, parcels 4, pieces 80, weight 20.000, bag BAG-1001, airport ref IST-REF-2101, external doc YT-INV-5521, Goods / Invoice Value 1200.00, received date 08/10/2026. Leave the three old goods-payment fields as they are (blank / empty / No).
- Do: **Save Receiving**.
- Expect: toast "Receiving record saved." RCV-0001 in the list, status Received / waiting for shipment. Customer and merchant balances still 0.00.
- Bug if: any money appears, or the receiving date shows another day.

**B2 · Turkey · receive R2** — same, with R2 values (C-002, M-002, Electronics, 2 parcels, 36 pieces, 8.500 kg, 2400.00, 09/10/2026).
- Expect: RCV-0002, no money anywhere.

**B3 · Turkey · receive R3 (old fields filled)**
- Same with R3 values (C-003, M-003, Shoes, 10, 240, 120.000, 3000.00, 10/10/2026). This time set Goods payment arrangement **Part payment** and Amount paid (goods) **500.00**.
- Expect: RCV-0003 saved. **No money posts**: Money → History → Payment History shows no entry for Hassan Jaber, M-003 balance 0.00, all cashboxes 0.00.
- Bug if: any balance or cashbox changes. (That would be the old "legacy" fields posting money.)

**B4 · Turkey · R1: the customer deals with the merchant**
- Role: Turkey. Open: Shipping → Receiving → row of RCV-0001 → **View**.
- Do: section "Who pays the merchant?" → choose **The customer deals with the merchant** → **Confirm**.
- Expect: toast "Goods payment confirmed." Nothing posted: C-001 balance 0.00, M-001 balance 0.00.
- Bug if: any amount is posted.
- Note: Finance cannot open Receiving at all (no permission), so goods confirmations are done by Turkey (no cash involved) or by Owner (when cash is paid to the merchant).

**B5 · Turkey · R2: we pay the merchant (all of it), nothing paid yet**
- Role: Turkey. Open: RCV-0002 → View → "Who pays the merchant?" → **We pay the merchant (all or part)**.
- You see: "Amount we fund" **2400.00** (the whole goods value) and "Commission" **1** (Turkey cannot change it). The summary shows: customer pays the merchant directly 0.00 · we fund 2,400.00 · commission **24.00** · customer will owe us **2,424.00** · we owe the merchant **2,400.00**. Leave "Cash we already paid the merchant" empty (Turkey does not see it) → **Confirm**.
- Expect: Mariam Khoury (C-002) balance **2,424.00 owed** (2,400.00 goods + 24.00 commission). M-002 Anadolu balance **2,400.00 we owe**. Cashboxes unchanged. The receiving then reads: "We funded USD 2400.00 of 2400.00. Commission 1% = 24.00. The customer owes us 2424.00."
- Bug if: any cashbox moves, only one of the two sides is posted, commission is charged on more than the funded amount, or Turkey can change the commission.

**B6 · Turkey · confirm R2 again**
- Open RCV-0002 → View.
- Expect: the confirm choice is no longer offered, or confirming again fails with "Goods money was already confirmed for this receiving." Balances do not change.
- Bug if: balances change (double posting).

**B7 · Turkey · create S1 from R1**
- Open: Shipping → Receiving → the **Create Shipment** button in the Shipment column of RCV-0001 (also in the ⋯ menu). After saving a receiving, the message also offers a Create Shipment button. A line of steps (Receive Goods → Create Shipment → Add to Load → Mark Arrived → Deliver) shows where you are.
- Enter: choose **Air**. Check the preview: "Shipping (7.5000 USD/kg · Default) USD 150.00".
- Do: **Create Shipment**.
- Expect: toast "Shipment SHP-00001 created." Shipment detail opens: status Waiting for Load, weight 20.000, total shipping 150.00. RCV-0001 now shows its shipment.
- Bug if: charge is not 150.00, or the rate source is not Default.

**B8 · Turkey · create S2 from R2**
- Same for RCV-0002, **Air**. Preview: "(6.0000 USD/kg · Customer rate) USD 51.00".
- Expect: SHP-00002, charge **51.00**. Bug if: 63.75 (default rate was used) or any other number.

**B9 · Turkey · create S3 from R3 (should be stopped)**
- Same for RCV-0003, **Sea**. Preview "(5.0000 USD/kg · Customer rate) USD 600.00".
- Do: **Create Shipment**.
- Expect: a window "This customer needs approval" with: "This would take the customer to 600.00, above the credit limit of 300.00. A manager must approve this." Turkey only has a **Close** button. No shipment is created.
- Bug if: the shipment is created, the numbers in the message differ, or Turkey can approve.

**B10 · Owner · create S3 with approval**
- Role: Owner. Repeat B9.
- Do: in the approval window write the reason "First big order, approved by owner" → **Approve and continue**.
- Expect: SHP-00003 created, charge **600.00**. People → Customers → C-003 shows an approval recorded in its history (reason text).
- Bug if: it fails again, or no record of the approval exists.

**B11 · Turkey · direct shipment S4 (no receiving)**
- Open: Home → quick action **New shipment** (or People → Customers → C-001 → **New Shipment**).
- Enter: customer C-001; Air; goods type General; merchant M-001; parcels 1; pieces 10; weight 5.000; goods / description "Spare parts"; goods value 300.00; business date 12/10/2026; Put on a Load: Not assigned.
- Do: **Create Shipment**.
- Expect: SHP-00004, charge **37.50**, status Waiting for Load. No receiving is attached.
- Bug if: charge is not 37.50.

---
## PART C · Loads

**C1 · Turkey · create L1, L2, L3**
- Open: Shipping → Loads → **Create Load**.
- Enter: from the Loads table (method, airport/port, departure date, expected arrival, reference).
- Do: **Create Load** three times.
- Expect: AIR-0001, SEA-0001, AIR-0002, all Preparing.
- Bug if: wrong numbering or method.

**C2 · Turkey · put shipments on loads**
- Open: Shipping → Shipments → ⋯ on SHP-00001 → **Add to Load** → choose AIR-0001. Same for SHP-00002 → AIR-0001.
- Try SHP-00003 (Sea) → AIR-0001 first.
- Expect for the wrong one: "Shipment method must match load method." (or the Air load is simply not offered). Nothing changes.
- You can also open a load and use **Add Shipments** (top right, or in the empty list): it lists the shipments waiting for that kind of load.
- Then SHP-00003 → SEA-0001; SHP-00004 → AIR-0002.
- Expect: toast "1 shipment(s) assigned to ...". Each load shows its shipments. Shipment status becomes Loading.
- Bug if: a Sea shipment can go on an Air load.

**C3 · Turkey · Turkey expenses X1, X2, X3**
- Open: Expenses (menu) → **Record Expense**.
- X1: Category International Freight, Currency USD, Amount 420.00, Linked Load AIR-0001, Description "Air freight Istanbul to Beirut", Expense date 10/10/2026. Leave "paid from cash" **unchecked**. **Record Expense**.
- X2: Customs, TRY, 3500.00, load AIR-0001, "Customs and clearing fees", 10/10/2026, unchecked.
- X3: Turkey Trucking, TRY, 1200.00, no load, "Truck from Bursa to Istanbul airport", 10/10/2026, **check** the box for paid from cash and choose **Turkey Cash TRY**.
- Expect: EXP numbers saved. Turkey Cash TRY shows **-1,200.00 TRY** (it goes below zero because the system has no way to put TRY into a cashbox: this is finding F-02, note it). USD cashboxes unchanged. Load AIR-0001 shows expenses 420.00 USD and 3,500.00 TRY, kept in separate currencies.
- Bug if: TRY and USD are added together anywhere, or the cashbox in a different currency is offered.

**C4 · Turkey · move loads along**
- Open each load → **Mark Loading** (AIR-0001 only) → **Mark On the Way** for all three loads.
- Expect: statuses Loading then On the Way. Shipments follow (On the Way). The status skips Loading for SEA-0001 and AIR-0002 (Preparing → On the Way is allowed).
- Try on AIR-0002: remove SHP-00004 from the load now.
- Expect: refused: "Shipments can only be removed while the load is Preparing or Loading."
- Bug if: removal is allowed after On the Way.

---
## PART D · Customer pays in advance

**D1 · Finance · Rami pays 100.00 before anything arrives**
- Open: People → Customers → C-001 Rami Haddad → **Customer Pays Us**.
- Enter: Amount 100.00; "What is this payment for?" **Shipping**; Payment Method Cash; Cash goes into **Lebanon Cash USD**.
- Expect: toast saved. Rami's balance shows **-100.00** (paid in advance). Lebanon Cash USD = **100.00**. Money → Overview: "Paid in Advance" 100.00, 1 customer.
- Try amount 0 or -5: refused ("Amount must be greater than zero").
- Bug if: balance shows +100.00, or the cashbox does not change.

---
## PART E · Arrival in Lebanon

**E1 · Lebanon · look at the arrival list**
- Open: Shipping → Arrival.
- Expect: tiles "Loads on the Way" **3**, "Waiting to Check In" 0, "Loads Checked In" 0. The **Loads** box has three tabs: On the Way, Waiting to Check In, Checked In. The On the Way tab lists all three loads, each with a **Mark Arrived** button.
- Bug if: a load that is On the Way is missing, or a load without shipments offers Mark Arrived (it should say "Add shipments first").

**E2 · Lebanon · mark every load as arrived**
- Do: **Mark Arrived** on each load in the On the Way tab. (Mark Arrived also checks the load in: it makes the deliveries and adds the charges.)
- Expect: toast "AIR-0001 arrived. N deliveries were created. Give them to drivers below." Each load moves to the **Checked In** tab with its shipments and deliveries counts. The "Arrived Shipments" table lists the new deliveries. Four deliveries exist, all **Ready**, **Unpaid**: SHP-00001 150.00, SHP-00002 51.00, SHP-00003 600.00, SHP-00004 37.50. Shipments are Ready for Delivery.
- Customer balances (check in Money → Who Owes Money, or the customer's profile): Rami **+87.50** (150 + 37.50 − 100 advance), Mariam **2,475.00** (2,424 goods and commission + 51), Hassan **600.00**.
- A load that is already checked in has no arrival button, so nothing can be charged twice.
- Bug if: a charge is posted twice, wrong amounts, or a delivery is missing.

**E2a · Lebanon · a driver cannot be given a delivery before the load is Ready for Delivery (new)**
- Open: Deliveries → Deliveries → ⋯ on SHP-00001 → **Assign Driver** → Dev Driver.
- Expect: refused: "Load AIR-0001 is not Ready for Delivery yet. Finish unloading and mark the load Ready for Delivery first." Nothing changes.
- Bug if: the driver is assigned while the load is still Arrived.

**E2b · Lebanon · Start Unloading, then Ready for Delivery (new)**
- Open: Shipping → Arrival → **Checked In** tab. Each load shows its stage (Arrived) and a **Start Unloading** button.
- Do: **Start Unloading** on AIR-0001, then **Mark Ready for Delivery**. On the other two loads you can also do both steps; the second button only appears after the first (steps go in order). The load page's step line shows the same stage.
- Expect: stage Unloading, then Ready for Delivery. Charges and deliveries do not change (still four Ready deliveries). Turkey does not get these buttons; Lebanon, Owner and Admin do. Do this for AIR-0001, SEA-0001 and AIR-0002 before Part F.
- Bug if: a charge changes, a step can be skipped, or Turkey can use the buttons.

**E3 · Turkey/Owner · locks after arrival**
- Open SHP-00001 → Edit.
- Expect: weight, parcels and money-related fields are locked (hint says it is linked to delivery or payments). Description and document number stay editable.
- Open AIR-0001 → Edit.
- Expect: refused: "Load cannot be edited after arrival processing."
- Try deleting SHP-00001: not allowed (it has a delivery and a charge). It offers Archive instead.
- Bug if: any of those is allowed.

---
## PART F · Deliveries

*All three loads must be Ready for Delivery first (step E2b).*

**F1 · Lebanon · Mariam (pay before release): assign a driver**
- Open: Deliveries → Deliveries → ⋯ on the row for SHP-00002 (Mariam Khoury) → **Assign Driver** → Joseph Karam → confirm.
- Expect: window "This customer needs approval": "This customer must pay before the goods are released. Record the payment first, or ask a manager to approve." Only **Close** is offered for Lebanon.
- Bug if: the driver is assigned.

**F2 · Lebanon · take part payment at the office: 30.00**
- Do: ⋯ on SHP-00002 → **Collect Payment**.
- Enter: Paying Now 30.00; Payment Method Cash; "Where did the money go?" **Office cashbox: Lebanon Cash USD** (already preselected).
- Expect: toast "Payment of USD 30.00 recorded." Row shows Collected 30.00, Left to Pay 21.00, payment status **Partial**. Lebanon Cash USD = **130.00**. Mariam's balance **2,445.00**.
- Try 25.00 now: refused (more than the 21.00 left).
- Then try **Assign Driver** again: still refused (30.00 is less than 51.00).
- Bug if: the cashbox is not 130.00, or assignment succeeds.

**F3 · Owner · approve and assign Joseph**
- Role: Owner. Same Assign Driver on SHP-00002 → Joseph.
- Do: in the approval window write "Customer will pay the rest on delivery, owner approved" → **Approve and continue**.
- Expect: delivery status **Assigned** to Joseph. The shipment becomes Assigned. Mariam's profile lists the approval.
- Bug if: still refused, or no approval record.

**F4 · Lebanon · assign Dev Driver to SHP-00001**
- Open: SHP-00001 row → **Assign Driver** → Dev Driver.
- Expect: Assigned, no approval needed (Rami pays on delivery).

**F5 · Driver · deliver SHP-00001 on the phone**
- Role: Driver (390px wide window). Open: My deliveries.
- Expect: To do (1) shows Rami Haddad, "Customer still owes **USD 150.00**", Call and Directions buttons (Directions only if an address is saved; Rami has one), progress Assigned.
- Do: **Start delivery** → **Collect payment** → enter 150.00 → Cash → confirm (the money goes to "The driver is holding it") → **Mark delivered** → confirm.
- Expect: card moves to Done: "Paid in full". Office view: delivery Delivered, Paid. Dev Driver: holding **150.00**, earnings owed **5.00** (an expense of 5.00 "Driver Cost" is created). Rami's balance **-62.50**. Money → Hand Over: "Drivers are holding" 150.00.
- Bug if: the driver sees other drivers' jobs, the earning is not 5.00, or Lebanon Cash USD changes (it must stay 130.00; driver cash is not company cash yet).

**F6 · Lebanon · deliver SHP-00004 with Khaled**
- Assign Driver → Khaled Mansour. Then ⋯ → **Mark Out for Delivery**. Then **Collect Payment** 37.50, Cash, "The driver is holding it (Khaled Mansour)". Then ⋯ → **Mark Delivered** → confirm.
- Expect: delivered, paid. Khaled holding **37.50**, earnings owed **4.00**. Rami's balance **-100.00**. Cashbox LCU still 130.00.

**F7 · Lebanon · finish SHP-00002 (Joseph)**
- ⋯ → **Mark Out for Delivery** (no new approval asked: it was approved in F3). **Collect Payment** 21.00, "The driver is holding it (Joseph Karam)". **Mark Delivered**.
- Expect: delivered, **Paid**. Joseph holding **21.00**, earnings owed **6.00**. Mariam's balance **2,424.00** (goods 2,400.00 + commission 24.00; shipping is fully paid).
- Bug if: asked for approval again, or the delivery cannot be paid.

**F8 · Lebanon · SHP-00003 fails, is reassigned and delivered**
- Assign Driver → Joseph. **Mark Out for Delivery**. ⋯ → **Mark Failed**: first try with an empty reason → refused ("Failure reason is required"). Then reason "Customer not at the address" → confirm.
- Expect: delivery **Failed**; shipment back to Ready for Delivery; no earning posted; Joseph's holding stays 21.00.
- Do: ⋯ → **Reassign Driver** → Khaled Mansour. **Mark Out for Delivery**. **Collect Payment** 250.00 (Khaled holds it). **Mark Delivered** → confirm.
- Expect: delivered although 350.00 is still unpaid (Hassan "can pay later"). Delivery payment **Partial**, Left to Pay **350.00**. Khaled holding **287.50**, earnings owed **8.00**. Hassan's balance **350.00**.
- Bug if: delivered is refused for no reason, or the failure reason is lost. (Question for the owner Q-03 is about allowing delivered with money left.)

**F9 · Lebanon · Hassan pays the 350.00 at the office**
- ⋯ on SHP-00003 → **Collect Payment** → 350.00, Cash, Office cashbox Lebanon Cash USD.
- Expect: payment status **Paid**, Left to Pay 0.00. Lebanon Cash USD = **480.00**. Hassan's balance **0.00**. Recent Payments Received lists all collections (6 rows: 150.00, 37.50, 30.00, 21.00, 250.00, 350.00).

---
## PART G · Driver cash

**G1 · Lebanon · full hand over, Dev Driver**
- Open: Money → Hand Over. Row Dev Driver, holding 150.00 → **Hand Over**.
- Enter: Money received 150.00 (already filled). Cash goes into Lebanon Cash USD.
- Do: save.
- Expect: toast "Hand over from Dev Driver saved." Holding 0.00. Lebanon Cash USD **630.00**. "Recent hand overs" lists it. The Hand Over button is now greyed for him.
- Bug if: the cashbox does not become 630.00.

**G2 · Lebanon · part hand over, Khaled**
- Khaled holds 287.50. **Hand Over** → Money received **200.00**, Lebanon Cash USD.
- Expect: Khaled still holding **87.50**. LCU **830.00**. No missing money.
- Try typing 300.00 (more than held): refused ("These amounts add up to more than the driver is holding.").

**G3 · Lebanon · second hand over with missing money**
- Khaled → **Hand Over** → received **80.00**; open "missing" section: Missing amount **7.50** with the reason box empty → try saving: refused (reason needed). Then reason "Driver says 7.50 was lost on the way, to be investigated" → save.
- Expect: Khaled holding **0.00**; missing **7.50** (own balance, still owed by him); LCU **910.00**. An alert appears on Money → Overview: "Some driver money is recorded as missing".
- Bug if: the 7.50 disappears, or it is counted as received cash.

**G4 · Owner · hand over with earnings kept back, Joseph**
- Role: Owner. Joseph holds 21.00, earnings owed 6.00. **Hand Over** → received **15.00**; open "keep back" section: Earnings kept back **6.00**, Reason "Joseph asked to take his earnings from the cash". Save.
- First, as **Lebanon**, check that the keep-back section is **not** offered.
- Expect: Joseph holding **0.00**, earnings owed **0.00**; LCU **925.00** (only 15.00 comes in). The hand over row shows the reason on hover.
- Bug if: Lebanon can keep money back, or LCU rises by 21.00.

**G5 · Finance · pay Dev Driver his earnings**
- Open: Money → Hand Over → ⋯ (More actions) on Dev Driver → **Pay Earnings**. First try 6.00: refused ("This is more than 5.00" — he is owed 5.00). Then 5.00 from Lebanon Cash USD.
- Expect: "We owe drivers" drops by 5.00. LCU **920.00**.

**G6 · Finance · advance to Khaled and part pay-back**
- ⋯ on Khaled → **Give Advance** 40.00 from Lebanon Cash USD. Then ⋯ → **Advance Paid Back**: try 50.00 → refused (more than 40.00 owed); then 15.00 into Lebanon Cash USD.
- Expect: advance owed **25.00**. LCU **880.00** after the advance, **895.00** after the pay-back.

---
## PART H · Goods money, merchants, cash moves, expenses

**H1 · Finance · Mariam pays 800.00 for goods**
- People → Customers → C-002 → **Customer Pays Us** → 800.00, purpose **Goods**, Cash, into Lebanon Cash USD.
- Expect: balance **1,624.00**. LCU **1,695.00**. Money → Overview: "This month → goods money received 800.00" and **not** counted in shipping money in.
- Bug if: this 800.00 is counted as income / profit.

**H2 · Finance · send money to Turkey: 1,500.00**
- Money → History → **Payment History** → **Transfer** (top right). From **Lebanon Cash USD** to **Turkey Cash USD**, amount 1500.00, date today.
- Expect: LCU **195.00**, TCU **1,500.00**. The destination list only offers the same currency (so USD only). Choosing the same account twice is not allowed.
- Also look at the **To account** list: it should offer cashboxes only. If customers, merchants, drivers or employees also appear in it, write that down (finding F-11).
- Bug if: TRY or LBP cashboxes are offered as the destination.

**H3 · Owner · R3 goods: we fund part (2,000.00 of 3,000.00), paid 500.00 to the merchant**
- Role: **Owner** (Turkey cannot confirm with cash paid) → open RCV-0003 → View → **We pay the merchant (all or part)**.
- Enter: Amount we fund **2000.00** (the customer paid the other 1,000.00 to the merchant himself). Commission stays **1** (Owner may change it; leave it). Cash we already paid the merchant **500.00**; Cash is paid from **Turkey Cash USD**. The summary shows: customer pays the merchant directly 1,000.00 · we fund 2,000.00 · commission 20.00 · customer will owe us 2,020.00 · we owe the merchant 2,000.00. → **Confirm**.
- Expect: Hassan's balance **2,020.00** (goods 2,000.00 + commission 20.00; shipping already 0). M-003 balance **1,500.00** (2,000.00 − 500.00 paid). TCU **1,000.00**. The 1,000.00 Hassan paid the merchant directly appears nowhere in our money.
- Before confirming, try: Amount we fund 3500.00 → refused ("We cannot fund more than the goods value."). Fund 2000.00 with cash paid 2500.00 → refused ("more than the amount we fund"). Fund 0 → refused.
- Bug if: the customer is charged 3,000.00, the commission is on 3,000.00, or the cashbox does not drop by 500.00.

**H4 · Finance · pay merchant M-002: 700.00**
- People → Merchants → M-002 → **Pay Merchant** → 700.00 Cash from Turkey Cash USD.
- Expect: M-002 balance **1,700.00**. TCU **300.00**.

**H5 · Finance · employee advances**
- People → Employees → Ahmad → **Give Advance** 100.00 from Turkey Cash USD → TCU **200.00**, Ahmad owes **100.00**.
- Ahmad → **Advance Paid Back** 60.00 into Turkey Cash USD → TCU **260.00**, owes **40.00**. Try 100.00 → refused (more than 40.00).
- Layla → **Give Advance** 120.00 from Lebanon Cash USD → LCU **75.00**, Layla owes **120.00**.
- Bug if: advances show as expenses or reduce profit.

**H6 · Finance · Hassan pays 1,000.00 for goods**
- C-003 → **Customer Pays Us** → 1000.00, **Goods**, Cash into Lebanon Cash USD.
- Expect: Hassan's balance **1,020.00**. LCU **1,075.00**.

**H7 · Finance · move 800.00 to the safe**
- Transfer from Lebanon Cash USD to Lebanon Safe USD, 800.00.
- Expect: LCU **275.00**, SAFE **800.00**.

**H8 · Lebanon and Finance expenses X4, X5, X6**
- Lebanon: Money → Expenses → **Record Expense**: X4 Handling, USD 25.00, load AIR-0001, "Unloading at Beirut airport", 15/10/2026, paid from cash → Lebanon Cash USD. X5 Miscellaneous, **LBP** 900000.00, no load, "Generator fuel for the Lebanon office", paid from cash → Lebanon Cash LBP.
- Finance: X6 Warehouse, USD 100.00, no load, "Warehouse rent, October share", paid from cash → Turkey Cash USD.
- Expect: LCU **250.00**; Lebanon Cash LBP **-900,000.00 LBP** (negative, finding F-02); TCU **160.00**. Lebanon only sees Lebanon cashboxes, Turkey only Turkey cashboxes.
- Bug if: Lebanon user can choose a Turkey office, or the amounts land in the wrong cashbox.

**H9 · Finance · Check Balances (count against the system)**
- Open: Money → History → **Check Balances**. The list of open balances shows who still has a balance: Ahmad Salloum 40.00, Layla Nasser 120.00, and Khaled's advance 25.00 and missing 7.50.
- Do: **Record a Count** (or the count action on the person's row). For **Layla Nasser** enter Amount Counted 120.00 → save. Then for **Ahmad Salloum** enter 35.00 → save.
- Expect: Layla's check shows **Matched**, difference 0.00. Ahmad's check shows **Difference**, **−5.00**. Both appear under "Past Checks". Ahmad still owes **40.00** and every cashbox is unchanged: a count never moves money.
- Bug if: any balance or cashbox changes, or the status is wrong.
- Note: you cannot count a cashbox here (finding F-20); write down if you can.

---
## PART I · Final checks

**I1 · Owner · Money Overview**
- Compare every number with `03-financial-verification.md`, section "Final snapshot". Key ones: customers owe **2,644.00**, we owe merchants **3,200.00**, paid in advance **100.00**, drivers holding **none**, missing **7.50**, we owe drivers **8.00**, advances not paid back **185.00**, cashboxes LCU 250.00 / TCU 160.00 / SAFE 800.00 / TCT -1,200.00 TRY / LCL -900,000.00 LBP, this month money in **938.50**, goods money received **1,800.00**, costs USD **564.00** / TRY **4,700.00** / LBP **900,000.00**, commission earned USD **44.00** (24.00 + 20.00), profit USD **418.50** (shipping 938.50 + commission 44.00 − costs 564.00).
- Alerts: "1 customer is over their limit" (Hassan 1,020.00 against 300.00) and the missing driver money.

**I2 · Owner · Home**
- Turkey tiles: goods waiting 0, shipments waiting for a load 0, loads being prepared 0, loads on the way 0. Lebanon tiles: loads arrived not processed 0, deliveries without a driver 0, out for delivery now 0, failed 0, customers still to pay None, drivers holding None. 7-day chart shows money in and costs for today in USD only (a note says other currencies are not shown).

**I3 · Owner · Reports**
- Reports → Company Profit: Shipping Collected (Income) **938.50**, Goods Money (Not Income) **1,800.00**, Commission Earned (Income) **44.00**, Total Expenses **564.00**, Profit **418.50** (USD). TRY and LBP rows separate (income 0, expenses 4,700.00 and 900,000.00).
- Cash With Drivers: all zero. Who Owes What: C-002 1,624.00, C-003 1,020.00 (owed to us); M-002 1,700.00, M-003 1,500.00 (we owe). Merchant Activity, Turkey / Lebanon Expenses, Load Profitability: see section "Reports" in 03.

**I4 · Owner · statements**
- Open each customer → Payments tab: every charge and payment appears once, with the right label (Shipping vs Goods). Customer profile "Charged" and "Paid" columns match the totals in 03.
- Money → History → Payment History → Print Statement for Mariam Khoury: opens a print view with 6 lines of activity (goods charge, commission, shipping charge, two collections, goods payment).

**I5 · Owner · close finished loads (optional)**
- Open AIR-0001 → **Close Load** → confirm. Expect: Closed. A closed load cannot be edited or receive shipments.

---
## PART J · Permissions and edge cases

Do these any time after Part B. Each should be **refused or hidden**.

| # | Role | Try | Expect |
|---|---|---|---|
| J1 | Turkey | open `/money` or `/hand-over` by typing the address | no access, goes back to a page it may open |
| J2 | Lebanon | open People → Employees or Money → Overview | not in the menu / no access |
| J3 | Lebanon | look for **Customer Pays Us** on a customer | not offered (Lebanon cannot record customer payments, only collect on deliveries) |
| J4 | Finance | look for Shipping, Deliveries, Process Arrival | not in the menu |
| J5 | Driver | type `/customers`, `/money`, `/shipments` | cannot open; only My deliveries |
| J6 | Driver | open the phone app when another driver has jobs | sees only own jobs |
| J7 | Turkey | Record Expense → try to choose another office | office is fixed to Turkey |
| J8 | Lebanon | Record Expense | office is fixed to Lebanon; cashbox list shows only Lebanon boxes |
| J9 | Owner | set C-001 to **On Hold** (reason "Old invoice unpaid"); Turkey tries a new shipment for C-001 | stopped: "This customer is On Hold. A manager must approve this action."; set it back to Active afterwards |
| J10 | Owner | set C-001 **Blocked** the same way | same, "Blocked" |
| J11 | Any | enter 0, a negative amount, or text in any money box | refused with a clear message, nothing saved |
| J12 | Any | submit a form with a required box empty | the box is marked, nothing saved |
| J13 | Finance | collect payment more than left | not possible from Finance (no Collect Payment); from Lebanon refused "more than left" |
| J14 | Owner | try to delete a customer, merchant or driver that has history | blocked with a reason (archive/deactivate offered) |
| J15 | Turkey | confirm goods "We pay the merchant" with cash we already paid greater than 0 (use a spare receiving, or just look at the form) | not offered or refused (needs the Finance permission); Owner can |
| J16 | Any | check every date shown | DD/MM/YYYY |
| J17 | Any | resize the browser to 390px | pages usable, no sideways scrolling of the whole page |
| J18 | Owner | open Settings and look for Users & Access | not offered (only Admin manages users and permissions); Admin sees it |
| J19 | Turkey | open a checked-in load or the Arrival page and look for Start Unloading / Mark Ready for Delivery | not offered (Lebanon, Owner and Admin only) |

---
## PART K · Invoices (new)

Do these after Part I. Owner or Admin. Invoice numbers follow your Numbering setting (INV-0001 and so on). Do not record extra payments between K1 and K5 unless you want to see the old invoice stay the same.

**K1 · Owner · invoice for Mariam**
- Open: People → Customers → Mariam Khoury → **Invoices** tab → **New Invoice** → tick SHP-00002 → **Check Invoice**.
- Expect: SHP-00002 · Air · 2 parcels · **8.5 kg × 6.00** · Electronics, total 51.00. Goods USD 2400.00: customer paid 0.00, we paid 2400.00, commission 24.00 (1%), customer owes 2,424.00. Shipping total 51.00 · Goods total 2,424.00 · **Invoice total 2,475.00** · Payments recorded on these shipments −51.00 · Estimated from payments on the account −800.00 · **Remaining to collect 1,624.00** (equals Mariam's balance).
- Do: **Save Invoice**. Expect "Invoice INV-… saved" and one row in the list.
- Bug if: weight is not one decimal, the numbers differ, or the remaining is not Mariam's balance.

**K2 · Owner · download and print**
- On the saved invoice press **Download PDF** and **Print**.
- Expect: Download is a branded blue copy; Print is plain black and white. Both show the same figures: customer name, code, phone, invoice number and date, the shipment table (parcels, weight 8.5, rate 6.00, goods type, shipping, delivery fee, discount, total), the "Goods bought in Turkey" table, the totals, and a "Payments received" table with **Recorded 51.00** and **Estimated 800.00** kept apart.
- Bug if: any figure differs between the two copies, or Print has colours or grey text.

**K3 · Owner · invoice for Hassan**
- Hassan Jaber → Invoices → New Invoice → SHP-00003 → Check Invoice.
- Expect: **120.0 kg × 5.00** = 600.00. Goods USD 3000.00: customer paid 1,000.00, we paid 2,000.00, commission 20.00 (1%), customer owes 2,020.00. **Invoice total 2,620.00**. Recorded payments 600.00 (250.00 + 350.00), estimated 1,000.00 (his goods payment). **Remaining 1,020.00** = Hassan's balance. Save it.

**K4 · Owner · invoice for Rami (two shipments, goods paid directly)**
- Rami Haddad → Invoices → New Invoice → tick SHP-00001 and SHP-00004.
- Expect: weights **20.0** and **5.0**. For SHP-00001 the goods line says the customer paid the merchant directly (1,200.00), nothing owed to us. Invoice total **187.50**; recorded payments 187.50; estimated 0.00; **Remaining 0.00**. His account still shows −100.00 (paid in advance): the invoice never shows more paid than owed.

**K5 · Owner · the saved copy never changes**
- Open the invoice list again and download one invoice a second time. Expect identical figures. There is no Edit or Delete button on a saved invoice. Try New Invoice for SHP-00002 again: allowed, and the list shows "already on INV-…".
- Bug if: a saved invoice changes after later payments, or can be edited or deleted.

**K6 · Roles · who can see invoices**
- Admin and Owner: Invoices tab visible, can create, download, print. Turkey, Lebanon, Finance: no Invoices tab. Optional: as Admin, give one user the right "Create customer invoices" and "See, download and print saved customer invoices" in Settings → Users & Access, check it works, then take it away again.

---
## PART L · Reversals, cash limits and cash counting (new)

Do these on a TEST copy only. Admin does L1–L9 (L4 needs a second person). Everything here leaves the original record in the history; nothing is deleted.

**L1 · Admin · put money in, with a reason**
- Open: Money → History → **Cash**. Press **Put money in**. Pick a cashbox, amount **500.00**, reason "Owner added cash". Save.
- Expect: the cashbox goes up by 500.00, and the entry appears under "Money put in and taken out". It is **not** in Expenses and **not** in the profit report.
- Bug if: profit, "Shipping collected" or expenses change.

**L2 · Admin · opening balance happens once**
- Press **Opening balance** for a cashbox that has none, amount 1,000.00. Do it again for the same box.
- Expect: the second one is refused ("already has an opening balance").

**L3 · Admin · a box can never go below zero**
- Press **Take money out** for more than the box holds. Then try to pay a merchant, record an expense or move money out of the same box for more than it holds.
- Expect: every one is refused with "not enough cash in this cashbox", showing what it holds. The Owner is refused too. Nothing is posted.

**L4 · Finance + Admin · count cash**
- Finance: **Count cash** on a box. Enter a number different from the system figure and write why. Save.
- Expect: "waiting for approval". The cashbox balance does **not** change yet.
- Finance tries to review it: not allowed. Admin opens **Review**: **Reject** without a note is refused; with a note it saves and the box stays the same. Count again, then **Approve**: one adjustment line appears and the box now equals the count.
- Bug if: the balance changes before approval, or the adjustment shows up as an expense or income.

**L5 · Admin · reverse a payment received**
- Money → Deliveries → "Recent Payments Received" → **Reverse** on a payment. The reason is required.
- Expect: the payment shows **Reversed**; the customer owes the money again; the cashbox goes down by that amount; the delivery shows less collected; "Shipping collected" in reports goes down. In Payment History two new lines appear (marked Reversal) and the old ones say Reversed.
- Try **Reverse** on the same payment again: not offered. Try reversing one of the Reversal lines: not offered.

**L6 · Admin · reversal is refused when later money depends on it**
- Collect 50.00 into an empty test cashbox, then record a 45.00 expense from that cashbox. Now reverse the collection.
- Expect: refused with a message naming the cashbox. Reverse the expense first (Expenses → **Reverse**), then the collection works.

**L7 · Admin · reverse an expense, a transfer, a hand over, a goods funding**
- Expenses → **Reverse**: the expense stays in the list, marked Reversed, and is no longer in totals or reports; the cash comes back to the cashbox.
- Payment History → open the cashbox → a transfer line → **Reverse…**: cash goes back. A hand over line → **Reverse…**: the driver holds the cash again.
- For goods funding open the customer's payment history, find the "Goods paid for you" line → **Reverse…**; afterwards confirm the goods payment again with the right numbers.

**L8 · Owner, Finance, Turkey, Lebanon · who may reverse**
- None of them sees a **Reverse** button. If you call it anyway (or the Admin has not granted it) it is refused. As Admin give the Owner "Reverse payments, collections…" in Settings → Users & Access: now the Owner sees it. Take it away again afterwards.

**L9 · Admin · a customer pays too much, a merchant is overpaid**
- Customer Pays Us for more than they owe: the form asks you to tick "Keep the extra as customer credit". Without the tick it is refused. With it the customer shows credit, not debt.
- Pay Merchant for more than we owe: refused.
- Type amounts like 1.005, 1,5, 12 000, −5, 0, abc: all refused with a clear message, never rounded.

**L10 · Admin · approval limit**
- Settings → **Approval Limits**: set USD 100. As Finance record a 150 merchant payment: refused ("above the approval limit"). As Admin the same payment works (and is in the audit log). Clear the limit afterwards.

**L11 · Admin or Finance · data checks**
- Money → History → **Data checks** (or the link on the Cash page). Expect a list of checks, each "All good" or with examples. Nothing here changes any record.

---
## PART M · Delivery states, invoice void, goods value and weights (new)

Do these on a TEST copy only. Admin, Lebanon and a Driver login are needed.

**M1 · Lebanon · delay and move a delivery**
- Deliveries → open the **⋯** menu on an Assigned or Out for Delivery job → **Delay…**. Leave the reason empty and press the button: refused. Write a reason: the status becomes **Delayed** and the reason shows under it. The driver and the customer's balance do not change.
- **Reschedule…**: pick yesterday's date: refused. Pick tomorrow: status **Rescheduled** with the date under it.
- **Resume: Out for Delivery** puts it back on the road.

**M2 · Driver · only Delay**
- On the driver's phone a job has **Delay this job** (reason asked). The driver has no Reschedule, Cancel or Returned. A delayed job stays in "To do" with an orange "Delayed" label and the reason.

**M3 · Lebanon · cancel and return, money stays**
- Take a delivery where the customer already paid part. **Mark Returned…** (from Out for Delivery) or **Cancel delivery…** with a reason.
- Expect: the shipment goes back to "Ready for Delivery"; **no money line is added or removed**; the customer still owes what was charged; "Collect Payment" is gone for that delivery; the delivery no longer counts in "Still To Collect".
- **Re-open (Ready)** brings it back (the driver is cleared); give it to a driver again.
- Bug if: a charge, payment or balance changes by itself.

**M4 · Wrong moves are blocked**
- A Ready delivery has no Delay option; a Delivered delivery has no further options.

**M5 · Admin · void an invoice**
- Customer → Invoices → **Void…** on an invoice: write a reason. Choose "prepare a replacement" → the New Invoice drawer opens with the same shipments → save.
- Expect: the old invoice stays in the list marked **VOID** with the reason and "Replaced by INV-…"; the new one says "Replaces INV-…". Download the old PDF: a big **VOID** across every page and "VOID since DD/MM/YYYY · replaced by INV-…". The customer's balance did not change.
- Owner, Finance, Turkey: no **Void…** button (the Admin can grant it to the Owner in Users & Access).

**M6 · Receive Goods · goods value and weight**
- Turkey → Receive Goods: leave the goods value empty and save: refused with "Enter the goods value, or tick No goods value". Type 0: refused. Tick **No goods value**: the value field is disabled and the receiving saves. Type a value and tick the box at the same time: refused.
- Weight 0.01 is accepted; 8.0005 is refused; 0 and −1 are refused; "abc" is refused with a clear message.
- A receiving marked "No goods value" shows that in its detail and has no "Confirm who pays the merchant" button.

**M7 · Invoice shows the real weight**
- Create a shipment of 8.46 kg, invoice it: the invoice shows **8.46 kg**, not 8.5.

**M8 · Customer list export**
- Turkey: no **Export** button on the customer list. Owner and Finance: the button is there. The Admin can give or take it in Users & Access ("Download the customer list").

---
## PART N · Input rules, searchable lists and the audit log (new)

Do these on a TEST copy only.

**N1 · Any user · bad values are refused with a clear message**
- New Customer: leave the name empty, or type letters in the phone, or a 5-digit phone: refused at once ("Enter a phone number with digits only…", "A phone number has 6 to 15 digits."). A phone like `+961 70 123 456` or `03/123456` is accepted.
- Record Expense: amount `1,5` (comma as a decimal) or `1.005` or `0` or a negative number: refused with "Use a valid amount, up to 2 decimals…". `1,250.75` is accepted.
- Receive Goods: parcels `0` or `1.5`, a weight with four decimals, a received date in the future or before 2020: refused.
- Shipment: a discount bigger than the charge: refused ("the charge would be negative").
- Bug if: something is accepted and shown rounded or changed, or an error just says "Please check the form".

**N2 · Lists that can grow are searched, not scrolled**
- Record Expense → "Linked Load" and "Merchant" are search boxes: click one, you see the first 20 and "Showing the first 20 of N. Type a few letters…"; type part of a name or number and the list narrows. Pick one; "Change" (or "None"/"General operating expense") puts it back.
- Payment History → Transfer: "From account" and "To account" are search boxes; the destination only offers accounts in the same currency.
- Receiving, Arrival and Expenses filters for merchant and load work the same way. Drivers are listed completely in every driver list.
- Bug if: a record that exists cannot be found by typing its name or number.

**N3 · Admin · the audit log**
- Settings → **Audit log**. You see every change: who, when, what. Pick **Details** on a row to see what changed (before → after). Filter by kind of record, what happened, dates (DD/MM/YYYY) or a person's name.
- Sign-ins, lockouts, password and rights changes are listed (Admin only), with where they came from.
- Passwords or secrets never appear anywhere in it.

**N4 · Owner, Finance, Turkey, Lebanon · the audit log is closed**
- No "Audit log" tab. If the Admin gives the Owner the right "See the audit log": the Owner sees money and record changes, but **not** sign-ins and security events, and not where people connected from.
