# Shipment System — Simple Complete Explanation

**For you (the builder) — to understand what was built and how to demo it to your client.**

This is not a user manual. It is a practical map of the product as it exists today.

---

## 1. What did we build?

**What is Shipment_System?**

It is a web application (SHIP ERP) for a Turkey → Lebanon shipping company. One system holds customers, warehouse receiving in Turkey, shipments, air and sea loads, arrival in Lebanon, drivers, deliveries, money collection, accounts, expenses, and reports.

**What problem does it solve?**

Before, work often lived in spreadsheets, phone messages, and separate notes. That makes it easy to lose track of weight, parcels, who owes shipping money, which load a box is on, and what was already collected. This system puts the **full journey in one place** with **automatic numbers, statuses, and balances**.

**What is no longer “manual Excel” for daily work?**

| Old way | Now in the system |
|--------|-------------------|
| Customer list in Excel | **Customers** with codes and profiles |
| Receiving notes in Turkey | **Turkey Receiving** records |
| Shipment tracking on paper | **Shipments** linked to customer and receiving |
| Grouping boxes for a flight/ship | **Air / Sea Loads** with status |
| Lebanon dispatch lists | **Lebanon Arrival** + **Deliveries** |
| Driver sheets | **Drivers** + delivery sheet PDF |
| “Who paid how much?” | **Collections** + **Accounts & Ledger** |
| Expense notebooks | **Expenses** (often on a load) |
| End-of-month guessing | **Reports** and **Load Profitability** |

You can tell the client: *“Turkey enters goods once; Lebanon sees the same data; finance sees the same balances; nothing is retyped three times.”*

---

## 2. Complete business flow (one shipment, start to finish)

Below is **one typical path**. Real life can vary (e.g. sea vs air), but the logic is the same.

### Step 1 — Customer

| | |
|---|---|
| **Employee does** | Creates or finds the customer (name, phone, area, address). |
| **They enter** | Contact and delivery area details. |
| **System does** | Generates a **customer code**; links a **customer account** (per currency) for later balances. |
| **Next** | Turkey Receiving. |

### Step 2 — Goods received in Turkey (Receiving)

| | |
|---|---|
| **Employee does** | Clicks **Receive Goods** on Turkey Receiving. |
| **They enter** | Customer, merchant, goods type, parcels, weight, description, goods value, optional bag/airport reference, date, notes; optional “goods payment confirmed”. |
| **System does** | **Receiving number**; status starts as Received; tracks **goods payment** separately from shipping. |
| **Next** | Create a **Shipment** from that receiving. |

**Important:** Receiving = “we have the goods in Turkey.” It is **not** the same as shipping billing.

### Step 3 — Shipment

| | |
|---|---|
| **Employee does** | Creates shipment (from receiving or Create Shipment). |
| **They enter** | Air or Sea, weight/parcels, links to customer/receiving. |
| **System does** | **Shipment number**; status moves toward waiting for a load; shipping charge is calculated using **pricing rules** (backend), shown as preview on create screen. |
| **Next** | Add shipment to an **Air or Sea Load**. |

### Step 4 — Air / Sea Load

| | |
|---|---|
| **Employee does** | Creates load (Air or Sea), adds shipments, advances status. |
| **They enter** | Load reference, dates, capacity notes as needed. |
| **System does** | **Load number**; keeps all shipments on one transport unit; updates shipment statuses with the load. |
| **Next** | **On The Way** → **Arrived** in Lebanon. |

### Step 5 — Load travels

| | |
|---|---|
| **Employee does** | Updates load status to On The Way, then Arrived (Turkey or Lebanon staff with access). |
| **They enter** | Status changes (and notes when load is in transit). |
| **System does** | Progresses load and linked shipments; **no collection** happens here. |
| **Next** | **Process arrival** (see Loads + Lebanon Arrival). |

### Step 6 — Lebanon arrival (critical)

| | |
|---|---|
| **Employee does** | On **Lebanon Arrival** or **Load detail**, runs **Process Arrival** (or sets load to Arrived on load detail, which triggers the same processing). |
| **They enter** | Confirms the load is ready to become deliveries. |
| **System does** | Creates **delivery** records (status **Ready**); sets shipment to **Ready for Delivery**; posts **shipping charge** to the customer ledger (`SHIPPING_CHARGE`) when amount > 0; marks load **arrival processed** (then load is locked for many edits). |
| **Next** | Assign driver → deliver → collect. |

### Step 7 — Driver assignment

| | |
|---|---|
| **Employee does** | On **Deliveries & Collections**, assigns a driver (area helps choose). |
| **They enter** | Driver, delivery status → **Assigned**. |
| **System does** | Links driver to delivery; status updates. |
| **Next** | Out for delivery → delivered. |

### Step 8 — Delivery

| | |
|---|---|
| **Employee / driver does** | Updates status: Out for Delivery → **Delivered** or **Failed** (failed can retry). |
| **They enter** | Status only (not payment yet). |
| **System does** | Tracks delivery state; **does not** assume money was collected. |
| **Next** | **Record collection** (actual cash/transfer). |

### Step 9 — Collection (shipping payment)

| | |
|---|---|
| **Employee does** | Records how much was **actually** collected for shipping. |
| **They enter** | Amount, currency (must match account), reference/notes. |
| **System does** | **Collection** ledger entry; updates payment status **Paid / Partial / Unpaid**; can print **collection receipt**. |
| **Next** | Visible on **Accounts & Ledger** and Dashboard. |

### Step 10 — Accounts / Ledger

| | |
|---|---|
| **Finance does** | Reviews customer balance, history, statements. |
| **They enter** | Optional **payment**, **charge**, or **transfer** (online only). |
| **System does** | Running balance per account; **history is append-only** (corrections = new entries, not silent edits). |
| **Next** | Expenses and profit on the load. |

### Step 11 — Expenses

| | |
|---|---|
| **Finance does** | Records freight, customs, driver cost, etc., often **linked to a load**. |
| **They enter** | Category, amount, currency, load (if applicable). |
| **System does** | Stores expense; affects **load profit** calculations. |
| **Next** | Reports. |

### Step 12 — Profit & reports

| | |
|---|---|
| **Owner / finance does** | Opens **Load Profitability** and Dashboard finance cards. |
| **System does** | Load profit = load-related **revenue − expenses** (from real data, not fake charts). |
| **Next** | Decisions: follow up outstanding balances, close load, etc. |

---

## 3. Every page (sidebar)

**Note:** **Transfers** are not a separate menu item — they live under **Accounts & Ledger → Transfer**.

---

### Dashboard

| | |
|---|---|
| **Purpose** | Morning overview: operations + money. |
| **User can** | Use quick links (Receive Goods, New Shipment, Create Load, Record Expense, Record Collection); click KPI cards; scan active loads, recent collections, outstanding accounts. |
| **Shows** | Counts (On the Way, Arrived, Waiting for Delivery, Delivered); Revenue, Expenses, Net Profit, Outstanding **by currency**; short lists. |
| **Automatic** | KPIs from live API data; clicking some cards filters loads on the page. |
| **Connected** | Hub to every module. **Drivers do not see Dashboard.** |

---

### System Flow

| | |
|---|---|
| **Purpose** | Training map of the whole company process. |
| **User can** | Click stages, read details, switch Full / Operations / Delivery / Finance views, **Play Workflow**. |
| **Shows** | Stages, roles, inputs/outputs, financial notes (does **not** change real data). |
| **Automatic** | Playback animation only. |
| **Connected** | Explains why Customers → Receiving → … → Reports exist. |

---

### Customers

| | |
|---|---|
| **Purpose** | Master list of people/companies who receive goods. |
| **User can** | Add, search, filter, export list (Excel), import CSV, open **Customer detail**. |
| **Shows** | Code, contact, area, status, summary KPIs. |
| **Automatic** | Customer code; reuse everywhere later. |
| **Connected** | Before Receiving; balances in Accounts. |

**Customer detail:** Profile, balances, activity, **Print Statement**, start **New Shipment** where available.

---

### Turkey Receiving

| | |
|---|---|
| **Purpose** | Record goods physically in Turkey **before** shipment. |
| **User can** | Receive Goods, export receivings, print packing list per row, print page. |
| **Shows** | Receiving list with status (Received → … → Assigned to Load). |
| **Automatic** | Receiving number; goods payment status; can **queue offline** if Settings allow. |
| **Connected** | → Shipments. Import CSV button exists but is **disabled** (customers import on Customers page). |

---

### Shipments

| | |
|---|---|
| **Purpose** | The **shippable unit** (Air/Sea) tied to customer/receiving. |
| **User can** | List, filter, export, create shipment, assign to load. |
| **Shows** | Shipment number, method, status, weight, load link. |
| **Automatic** | Shipment number; status progression with load. |
| **Connected** | Between Receiving and Loads. |

---

### Air / Sea Loads

| | |
|---|---|
| **Purpose** | Group many shipments on one plane or ship. |
| **User can** | Create load, filter Air/Sea, add shipments, change status, open **Load detail**, print manifest. |
| **Shows** | Load number, method, status, KPIs. |
| **Automatic** | Load number; shipment status sync; profit/revenue on detail. |
| **Connected** | Transport bridge Turkey → Lebanon. |

**Load detail:** Shipments on load, expenses, status actions, **Process Arrival** / close load, manifest PDF. Closed loads cannot be edited.

---

### Lebanon Arrival

| | |
|---|---|
| **Purpose** | Lebanon view of arrived work: who, where, how many parcels. |
| **User can** | Filter by load/area/driver; **Process Arrival**; print **driver delivery sheet** (when driver selected). |
| **Shows** | Customer, code, weight, parcels, area, shipment context. |
| **Automatic** | Same arrival processing as load detail (deliveries + shipping charges). |
| **Connected** | Between Loads and Deliveries. |

---

### Drivers

| | |
|---|---|
| **Purpose** | Delivery workforce master data. |
| **User can** | Add/edit drivers, areas, status; open **Driver profile**; print delivery sheet. |
| **Shows** | Active / Unavailable / Off Duty; assignments summary. |
| **Automatic** | Links to deliveries and (where applicable) driver account. |
| **Connected** | → Deliveries & Collections. |

**Driver profile:** Deliveries and related financial context for that driver.

---

### Deliveries & Collections

| | |
|---|---|
| **Purpose** | Last mile: assign driver, track delivery, record **real** money collected. |
| **User can** | Update delivery status; record collection; print receipt; export collections; print delivery sheet. |
| **Shows** | Delivery status + payment status (Unpaid / Partial / Paid). |
| **Automatic** | Ledger on collection; amount due from shipment at arrival. |
| **Connected** | After Arrival; money → Accounts. **Drivers only see this page** in the menu. |

---

### Accounts & Ledger

| | |
|---|---|
| **Purpose** | All balances and transaction history. |
| **User can** | Filter accounts; view ledger; **Add charge**, **Record payment**, **Transfer**, print/export statement. |
| **Shows** | Customer, merchant, driver, employee, internal accounts — **each currency separate**. |
| **Automatic** | Balance from ledger entries (charges, collections, transfers, etc.). |
| **Connected** | Center of finance; fed by arrival, collections, expenses, settlements. |

---

### Transfers (inside Accounts)

| | |
|---|---|
| **Purpose** | Move money between two accounts **same currency**. |
| **User can** | Pick from/to accounts, amount, date, reference. |
| **Automatic** | Two-sided ledger entries. |
| **Connected** | Internal cash movement, not customer shipping. |

---

### Expenses

| | |
|---|---|
| **Purpose** | Record costs (freight, customs, driver cost, tape, etc.). |
| **User can** | Add expense, filter, link to load when relevant. |
| **Shows** | Category, amount, load link. |
| **Automatic** | Feeds expense reports and load profit. |
| **Connected** | Reduces load profit when load-linked. |

---

### Settlements

| | |
|---|---|
| **Purpose** | Formal “close out” of a **driver or employee** account balance. |
| **User can** | **Settle Account** — compare system balance vs amount submitted; history table. |
| **Shows** | Open driver/employee balances; settlement history (matched / difference). |
| **Automatic** | Settlement ledger entries; does not merge currencies. |
| **Connected** | After driver collections or employee advances. |

---

### Employees / Advances

| | |
|---|---|
| **Purpose** | Staff records and salary advances. |
| **User can** | Add employee; record **advance** and **repayment**; view history. |
| **Shows** | Outstanding advance on employee account. |
| **Automatic** | Advance/repayment ledger types. |
| **Connected** | Settlements when closing balances. **Finance** (and Owner/Admin) use this. |

---

### Merchants & Suppliers

| | |
|---|---|
| **Purpose** | Suppliers used on Turkey receiving. |
| **User can** | Add merchant, search, record payment on merchant account from page actions. |
| **Shows** | Merchant list and payables context. |
| **Automatic** | Reuse on receiving forms. **No import button** on this page today. |
| **Connected** | Turkey Receiving only (not Lebanon delivery). |

---

### Reports

| | |
|---|---|
| **Purpose** | Owner/finance analytics — **8 real reports** (tabs show larger counts, but only 8 exist). |
| **User can** | Pick report, export Excel, print PDF for some reports. |
| **Shows** | Tables from live API. |
| **Automatic** | Aggregations on server. |
| **Connected** | Summarizes everything above. |

---

### Settings

| | |
|---|---|
| **Purpose** | Company setup and system behavior. |
| **User can** | Edit General, Pricing, Areas, Goods Types; view Airports/Ports, Currencies, Numbering; Import/Export jobs; **Offline & Sync** toggle and Sync now. |
| **Shows** | Read-only numbering; import job history. |
| **Automatic** | Pricing defaults apply to **new** shipments only. |
| **Connected** | Affects rates, areas, offline queue. **Owner/Admin** (not Finance role for Settings). |

---

## 4. Money flow (simple)

Think of **four separate “pipes”** — do not mix them:

| Pipe | Meaning |
|------|--------|
| **Goods value / goods payment** | Value of merchandise on receiving; statuses like Unconfirmed / Paid on **receiving** — **not** shipping. |
| **Shipping charge** | What customer owes for **transport** — posted at **arrival processing** to customer account. |
| **Shipping payment (collection)** | Cash/transfer customer actually pays — recorded on **delivery/collection**. |
| **Driver delivery cost** | **Expense** you pay the driver — category Driver Cost — **not** the same as collection. |

**Other pieces:**

- **Customer balance** — per currency ledger (charges − collections ± payments).
- **Merchant account** — what you owe or paid suppliers.
- **Driver account** — collections held / owed vs settlements.
- **Employee account** — advances and repayments.
- **Transfer** — move balance between two accounts (same currency).
- **Settlement** — official close-out vs counted cash for driver/employee.
- **Load revenue** — shipping charges tied to shipments on that load.
- **Load profit** — revenue on that load minus expenses linked to that load.

**Revenue vs expense:** Revenue here is mainly **shipping charges** on customer accounts; expenses are **costs you record** (often on the load). Net profit on Dashboard is from aggregated finance data by currency.

**Example (illustration only):** Customer shipping charge $50 after arrival → balance +$50. Customer pays $30 collection → balance $20 Partial. This is visible on Accounts and customer profile.

---

## 5. Air / Sea loads (deeper)

**What is a load?** One transport run (one flight or one sea movement). Many **shipments** (many customers’ boxes) ride together.

**Why group?** One manifest, one customs batch, one profit calculation per trip.

**Statuses:**

| Status | Meaning |
|--------|--------|
| **Preparing** | Building the load, adding shipments. |
| **Loading** | Loading phase. |
| **On The Way** | In transit to Lebanon. |
| **Arrived** | In Lebanon (may still need Process Arrival). |
| **Closed** | Finished; **cannot edit** load anymore. |

**At arrival processing:** Deliveries created, shipping charges posted, load locked.

**Load expenses:** Enter on Expenses page linked to load → reduces profit.

**Load revenue:** From shipping charges on shipments on that load.

**Load profit:** Report + load detail — revenue minus load expenses.

**Manifest:** PDF from load detail for customs/carrier.

---

## 6. Delivery (deeper)

**Lebanon staff:** Process arrival → assign driver → monitor Out for Delivery → mark Delivered/Failed.

**Driver (in system):** Sees **Deliveries & Collections**; can update delivery and record collection if permitted — **collections require online API**.

**Collection:** Always record **actual** amount. Assigning driver ≠ paid.

Flow: **Ready → Assigned → Out for Delivery → Delivered/Failed** + separate **Unpaid/Partial/Paid**.

---

## 7. Accounts (examples)

**Customer (example):** Owes $50 shipping → pays $30 → $20 remaining. You see this on Accounts, customer profile, Customer Balances report.

**Merchant (example):** You owe merchant $200 for goods → record payment $200 → balance zero.

**Driver (example):** Driver collected $500 cash for company → recorded in collections → driver account reflects holding/settlement later via Settlements.

**Employee (example):** Advance $300 → repayment $100 → $200 outstanding on employee account until settled.

All examples are **illustrations**; real amounts and currencies come from live data. **Never mix USD and LBP on one account.**

---

## 8. What the system automates (verified)

| Area | Automatic behavior |
|------|---------------------|
| **Numbers** | Customer codes, receiving/shipment/load/delivery/expense/settlement numbers (sequences). |
| **Shipping charge** | Calculated on server from pricing rules; posted at arrival processing. |
| **Deliveries at arrival** | Created for each shipment on load; amount due from shipment charge. |
| **Balances** | Ledger running balance per account/currency. |
| **Payment status** | Unpaid/Partial/Paid from collections vs amount due. |
| **Load / shipment status** | Linked updates when load status changes (rules on server). |
| **Load profit** | Derived from revenue and expenses on that load. |
| **Reuse** | Pick customer once → flows to receiving, shipment, delivery, account. |
| **Reports** | Server aggregates; export to Excel. |
| **Offline queue** | Optional: new customer and receiving saved locally, synced later with **Pending Sync**. |
| **Idempotency** | Collections/arrival can use client mutation ids to avoid duplicate posts on retry. |

**Not automated:** Deciding which driver to use (you assign manually; area filters help). Goods payment confirmation is manual on receiving form.

---

## 9. Reports (all 8)

| Report | What it shows | Why owner uses it |
|--------|---------------|-------------------|
| **Load Profitability** | Revenue, expenses, profit per load | See which trips made money |
| **Customer Balances** | Who owes shipping money | Collections follow-up |
| **Driver Collections** | Collections by driver | Cash reconciliation |
| **Expenses Summary** | All expenses | Cost control |
| **Air vs Sea** | Volume/revenue by method | Planning |
| **Monthly Shipping Summary** | Shipments/revenue by month | Trends |
| **Outstanding Accounts** | All open balances | Finance overview |
| **Merchant Activity** | Merchant volume/payables | Supplier side |

---

## 10. Documents / printing / exports

**Print / PDF (online):**

| Document | Use |
|----------|-----|
| Customer statement | Give customer their history |
| Account statement | Any account |
| Collection receipt | Proof of payment |
| Packing list | Turkey receiving |
| Load manifest | Customs / carrier |
| Driver delivery sheet | Driver run sheet |
| Collection report PDF | From Reports (driver collections) |
| Expense / load-profit PDF | From Reports for those two |

**Excel export (UI default .xlsx):** Customers, receivings, shipments, collections, account ledger, report data.

**Browser Print:** Customers and Turkey Receiving list pages (simple print).

**Needs internet:** All exports and PDFs.

---

## 11. Offline system

**Not a second database.** When offline, you may still **view cached lists** you opened before (customers, receivings, etc.).

**Can queue (if enabled in Settings):** New **customer**, new **receiving** (after customer exists or syncs).

**Must stay online:** Collections, payments, expenses, transfers, settlements, imports/exports/PDFs, true balances and finance reports.

**Pending Sync:** Header shows count of unsent queue items.

**Sync Center (Owner/Admin):** See queue, Sync now, Retry failed, Discard.

Tell client: *“Offline is for continuity in Turkey when internet drops — not for recording cash in Lebanon.”*

---

## 12. Roles (who does what)

| Role | Normally does |
|------|----------------|
| **Owner** | Everything; Settings; full finance; reports. |
| **Admin** | Same as Owner except no special “user admin” permission; has Settings. |
| **Turkey Operations** | Customers, receiving, shipments, loads, merchants. No finance menus. |
| **Lebanon Operations** | Arrival, drivers, deliveries, collections; read customers/shipments/loads. |
| **Finance** | Accounts, expenses, settlements, employees, reports; read customers/merchants. No Settings. |
| **Driver** | **Only Deliveries & Collections** — assigned work and collections. |

---

## 13. Better than Excel/manual (honest)

- **One customer record** reused everywhere (no retyping phone/area).
- **Turkey and Lebanon** see the same shipment and load status.
- **Automatic numbers** and statuses reduce “wrong load ID” errors.
- **Shipping charge** posted consistently at arrival, not forgotten on a sheet.
- **Collection** separate from “delivered” checkbox.
- **Ledger** gives history finance can trust (not overwritten cells).
- **Load profit** from real expenses on that load.
- **Reports** without building pivot tables each week.
- **PDFs** (manifest, receipt, statement) from one click.
- **Permissions** so drivers do not see whole company finance.
- **Offline queue** for Turkey intake when internet fails (optional).

Still requires **disciplined data entry** — garbage in, garbage out.

---

## 14. Client demo script (follow in order)

1. **Dashboard** — “This is your control room: loads in transit, money outstanding, quick actions.”
2. **System Flow** — “This is the whole company on one map; we can play the workflow for training.”
3. **Customers** — “Every customer gets a code used in Turkey and Lebanon.”
4. **Turkey Receiving** — “When goods hit the warehouse, we record weight and merchant here — before shipping.”
5. **Shipments** — “This turns receiving into an Air or Sea shipment ready for a load.”
6. **Air / Sea Loads** — “We group shipments for one flight or vessel and track Preparing → Closed.”
7. **Load detail → Process Arrival / status** — “When it lands, the system creates deliveries and posts shipping charges to customer accounts.”
8. **Lebanon Arrival** — “Lebanon team sees parcels by customer and area; same Process Arrival if needed.”
9. **Drivers** — “Our drivers and their areas live here.”
10. **Deliveries & Collections** — “We assign the driver, mark delivered, then record **actual** money collected.”
11. **Accounts & Ledger** — “Here is the customer balance and every charge and collection — per currency.”
12. **Expenses** — “We attach freight, customs, driver cost to loads so profit is real.”
13. **Reports → Load Profitability** — “Owner sees which load made money after expenses.”
14. **Print manifest / receipt / statement** — “Documents for driver, customer, and accountant.”
15. **Settings → Offline & Sync** — “If Turkey internet drops, receiving can queue and sync later; money always needs live connection.”

Use **Owner** login for full menu; mention **Driver** login shows only deliveries if you demo that.

---

## 15. Final cheat sheet

### Page → what it does

| Page | What it does |
|------|----------------|
| Dashboard | Overview + shortcuts |
| System Flow | Training map |
| Customers | People who receive goods |
| Turkey Receiving | Goods in Turkey |
| Shipments | Shippable units |
| Air / Sea Loads | Group transport |
| Lebanon Arrival | Lebanon intake view |
| Drivers | Driver master |
| Deliveries & Collections | Deliver + collect money |
| Accounts & Ledger | Balances + history + transfers |
| Expenses | Costs |
| Settlements | Close driver/employee balances |
| Employees / Advances | Staff loans |
| Merchants & Suppliers | Suppliers for receiving |
| Reports | Analytics |
| Settings | Company + offline |

### Action → where to go

| Action | Where |
|--------|--------|
| Add customer | Customers |
| Receive goods | Turkey Receiving |
| Create shipment | Shipments / Create Shipment |
| Create load | Air / Sea Loads |
| Add shipment to load | Load detail |
| Process arrival | Lebanon Arrival or Load detail |
| Assign driver | Deliveries & Collections |
| Record collection | Deliveries & Collections |
| Customer balance | Accounts or Customer detail |
| Transfer money | Accounts → Transfer |
| Add expense | Expenses |
| Settle driver/employee | Settlements |
| Advance to employee | Employees |
| Load profit | Reports → Load Profitability |
| Manifest | Load detail → Print |
| Offline sync | Settings / Sync Center |

---

*End of system explanation — matches current SHIP ERP build.*
