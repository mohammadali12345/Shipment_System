# Shipment Management System

## Client User Guide

**SHIP ERP — Premium Shipping Operations**

This guide explains how your Shipment Management System works for everyday business use. It covers the full Turkey → Lebanon operation: customers, receiving, shipments, air and sea loads, arrival, drivers, deliveries, collections, accounts, expenses, settlements, employees, merchants, reports, documents, settings, and offline continuity.

It is written for owners, managers, and staff — not for software developers.

---

## Table of contents

1. [How the system works](#1-how-the-system-works)
2. [Dashboard](#2-dashboard)
3. [System Flow](#3-system-flow)
4. [Customers](#4-customers)
5. [Turkey Receiving](#5-turkey-receiving)
6. [Shipments](#6-shipments)
7. [Air / Sea Loads](#7-air--sea-loads)
8. [Lebanon Arrival](#8-lebanon-arrival)
9. [Drivers](#9-drivers)
10. [Deliveries & Collections](#10-deliveries--collections)
11. [Accounts & Ledger](#11-accounts--ledger)
12. [Transfers](#12-transfers)
13. [Expenses](#13-expenses)
14. [Settlements](#14-settlements)
15. [Employees / Advances](#15-employees--advances)
16. [Merchants & Suppliers](#16-merchants--suppliers)
17. [Reports](#17-reports)
18. [Documents / Print / Export](#18-documents--print--export)
19. [Settings](#19-settings)
20. [Offline & Sync](#20-offline--sync)
21. [Users & Roles](#21-users--roles)
22. [Daily workflow examples](#22-daily-workflow-examples)
23. [Important rules](#23-important-rules)
24. [Quick reference](#24-quick-reference)

---

## 1. How the system works

### End-to-end workflow

```
Customer
  → Turkey Receiving
  → Shipment
  → Air / Sea Load
  → On the Way
  → Lebanon Arrival
  → Driver Assignment
  → Delivery
  → Collection
  → Accounts / Ledger
  → Expenses
  → Profit
  → Reports
```

### Stage summary

| Stage | What happens | Who usually handles it | What the system records / calculates |
| --- | --- | --- | --- |
| **Customer** | Register the person or company who will receive goods | Turkey Ops / Admin | Customer code, contact, delivery area, linked account |
| **Turkey Receiving** | Record goods that arrived in Turkey | Turkey Ops | Receiving number, weight, parcels, merchant, goods type, goods payment status |
| **Shipment** | Create the shippable unit (Air or Sea) | Turkey Ops | Shipment number, method, weight/parcels, link to customer & receiving |
| **Air / Sea Load** | Group shipments for transport | Turkey Ops | Load number, capacity, status, linked shipments |
| **On the Way** | Load is in transit | Turkey / Lebanon Ops | Load and shipment status progression |
| **Lebanon Arrival** | Process arrived load for local delivery | Lebanon Ops | Arrival readiness, customer/area view for dispatch |
| **Driver Assignment** | Assign a delivery to a driver | Lebanon Ops | Delivery status → Assigned |
| **Delivery** | Driver takes goods to the customer | Lebanon Ops / Driver | Ready → Assigned → Out for Delivery → Delivered / Failed |
| **Collection** | Record money collected for **shipping** | Lebanon Ops / Driver / Finance | Actual amount collected; payment status Paid / Partial / Unpaid |
| **Accounts / Ledger** | Track balances and history | Finance / Owner | Charges, payments, collections, transfers, advances — permanent history |
| **Expenses** | Record operating and load costs | Finance / Admin | Expense categories; load profit impact |
| **Profit** | Compare load revenue vs expenses | Finance / Owner | Load profitability and dashboard finance figures |
| **Reports** | Review operations and money | Owner / Finance | Operational and financial summaries |

### Critical business separations

Keep these distinctions clear at all times:

| Concept | Meaning |
| --- | --- |
| **Goods payment** | Money related to the **value of the goods** (tracked on receiving). Separate from shipping. |
| **Shipping payment / collection** | Money the customer owes or pays for **shipping**. Recorded on delivery/collection and the customer ledger. |
| **Driver collection** | Shipping money a driver collects from customers. |
| **Driver delivery cost** | Expense paid **to** the driver for doing deliveries — not the same as collection. |
| **Air vs Sea** | Separate load methods; each load follows Preparing → Loading → On the Way → Arrived → Closed. |
| **Currencies** | Each account is one currency. Balances are **never** combined across currencies. |

---

## 2. Dashboard

**Purpose:** One-screen overview of operations and money so owners and admins can start the day with clarity.

**What you typically see**

- **Quick Actions:** Receive Goods, New Shipment, Create Load, Record Expense, Record Collection
- **Operations & Delivery:** counts such as On the Way, Arrived, Waiting for Delivery, Delivered (clicking load-related cards can filter the loads list below)
- **Finance:** Revenue, Expenses, Net Profit, Outstanding (shown separately per currency)
- **Active Shipping Loads**, recent collections, and outstanding accounts summaries

**Daily use**

1. Confirm connectivity (header shows API Connected / Pending Sync / Offline).
2. Scan operations cards for bottlenecks (loads stuck On the Way, deliveries waiting).
3. Check Outstanding and recent collections.
4. Jump to the right module with Quick Actions.

---

## 3. System Flow

**Purpose:** An interactive map of the entire company workflow. Ideal for training and for answering “what happens next?”

**What you can do**

- Switch views: **Full System**, **Operations**, **Delivery**, **Finance**
- Click stages to open a **details panel** (description, who handles it, inputs, system actions, outputs, related modules, financial notes)
- Use **Play Workflow** to walk the main sequence; **Restart** to begin again
- See role hints (Owner, Admin, Turkey Ops, Lebanon Ops, Finance, Driver)

Use System Flow when onboarding staff or when clarifying how money relates to operations.

---

## 4. Customers

**Path:** Customers

**What you can do**

- Add a customer (name, phone, area, and related delivery details)
- Search and filter the list
- See status (Active / Inactive)
- Open a **customer profile** for activity, balances, and related work
- Print a **customer statement**
- Start related actions such as a new shipment from the profile where available
- Import customers (CSV) and export the list (Excel)

**Customer code** is generated by the system so the same person is reused later in receiving, shipments, arrival, delivery, and accounts — avoiding repeated typing and reducing mistakes.

---

## 5. Turkey Receiving

**Path:** Turkey Receiving

When goods arrive in Turkey, staff records a receiving entry **before** creating a shipment.

**Typical fields**

- Customer
- Merchant / supplier
- Goods type
- Description
- Parcels and pieces
- Weight (kg)
- Goods / invoice value (with goods payment confirmation where used)
- Package bag number / airport reference (when applicable)
- Received date
- Notes

**What the system does**

- Generates a receiving number
- Tracks receiving status (for example: Received → Waiting for Shipment → Shipment Created → Assigned to Load)
- Tracks **goods payment status separately** from shipping collection
- Can queue a receiving while offline (when Offline & Sync is enabled) until the connection returns

**Import note:** Customer CSV import is available on **Customers**. On Turkey Receiving, Import CSV is present but currently disabled pending workbook readiness. Settings → Import / Export shows recent import jobs and the same guidance. Day-to-day receiving is done on this screen.

---

## 6. Shipments

**Path:** Shipments (and Create Shipment)

### Receiving vs Shipment (important)

| | **Receiving** | **Shipment** |
| --- | --- | --- |
| **Meaning** | Goods have been taken in at Turkey | Goods are prepared as a **shippable unit** |
| **Focus** | Intake details, merchant, goods value | Air/Sea method, weight/parcels for transport |
| **Next step** | Create shipment | Assign to an Air or Sea load |

**What you can do**

- Create a shipment linked to customer / receiving
- Choose **Air** or **Sea**
- Confirm weight and parcels
- Track shipment status (for example Waiting for Load, Loading, On the Way, Arrived, Delivered)
- Assign shipments to a load
- Export the shipments list

Shipping charges are posted when the load is processed at **Lebanon Arrival** (customer shipping receivable) — they are **not** the same as goods payment on receiving.

---

## 7. Air / Sea Loads

**Path:** Air / Sea Loads

A **load** groups multiple shipments of the same method (Air or Sea) for transport, expenses, and profit.

### Lifecycle

```
Preparing → Loading → On the Way → Arrived → Closed
```

**What you can do**

- Create Air or Sea loads
- Add / manage shipments on the load
- Advance status through the lifecycle
- Record load-related expenses (via Expenses, linked to the load)
- Review revenue and profit for the load
- Process arrival when the load reaches Lebanon
- Print the **load manifest**

**Editing restrictions**

- **Preparing / Loading:** load details can be updated; shipments can still be managed for open loads.
- **On the Way / Arrived:** mainly notes; wider edits are limited.
- **After arrival is processed:** load details are locked.
- **Closed:** the load cannot be edited or moved to another status. Finish shipments, expenses, and arrival work before closing.

Shipments are not added to loads that are already **Arrived** or **Closed**.

---

## 8. Lebanon Arrival

**Path:** Lebanon Arrival

Lebanon staff use this screen when a load arrives and must be prepared for local delivery.

**What you typically see**

- Customer and customer code
- Parcels and weight
- Address / area
- Shipment and load context
- Progress toward ready-for-delivery

**Useful action:** Print a **driver delivery sheet** when a driver filter is selected.

---

## 9. Drivers

**Path:** Drivers

**What you can do**

- Keep driver records (contact, status: Active / Unavailable / Off Duty)
- Associate drivers with delivery areas
- Open a **driver profile** for assigned deliveries and related financial context
- Print a **driver delivery sheet**

Multiple drivers may cover the same area. Assignment uses delivery-area information to help dispatch choose the right person.

---

## 10. Deliveries & Collections

**Path:** Deliveries & Collections

### Delivery flow

```
Arrival / Ready
  → Driver Assignment (Assigned)
  → Out for Delivery
  → Delivered
     or Failed (can be retried where supported)
```

### Collection flow

After (or as part of) delivery work, record **actual money collected** for shipping:

- Amount due (shipping receivable)
- Amount collected
- Resulting status: **Paid**, **Partial**, or **Unpaid**

**Important:** Assigning a driver or marking a delivery as delivered does **not** automatically mean payment was received. Always record the real collection amount.

You can also print collection receipts and export collections.

---

## 11. Accounts & Ledger

**Path:** Accounts & Ledger

This is the financial book for the business.

### Account types you will see

- Customers
- Merchants / suppliers
- Drivers
- Employees
- (and related internal accounts as configured)

### What you can do

- Review balances (always **per currency**)
- Open an account’s transaction history (ledger)
- **Add a charge** to an account
- Record a **payment** against an account
- Start a **transfer** between accounts
- Print or export an **account statement**

### How to think about money movements

| Action | Simple meaning |
| --- | --- |
| Shipping charge | Customer owes shipping |
| Goods charge | Goods-related charge (kept separate from shipping) |
| Collection | Cash/transfer collected against shipping |
| Payment | Payment recorded on an account |
| Transfer | Move money from one account to another (same currency) |
| Expense | Business cost (often linked to a load) |
| Driver cost | Cost of delivery labor (not customer collection) |
| Advance / repayment | Employee advance and later repayment |
| Settlement | Formal settlement of an account balance |

**History is preserved.** Corrections are recorded as new entries — the system does not silently rewrite past financial history.

---

## 12. Transfers

**Path:** Accounts & Ledger → Transfer

**You enter**

- Source account
- Destination account
- Amount
- Currency (must match both sides)
- Date
- Reference / notes

The system posts the transfer on **both** accounts automatically. Different currencies cannot be mixed in one transfer.

---

## 13. Expenses

**Path:** Expenses

Record real operating and load costs. Categories available in the system include:

- International Freight
- Turkey Trucking
- Customs
- Airway Bill
- Driver Cost
- Packaging
- Handling
- Tape
- Warehouse
- Maintenance
- Miscellaneous / Other

**Why it matters:** Expenses linked to a load reduce that load’s profit. Accurate categories and load links keep Load Profitability reports trustworthy.

---

## 14. Settlements

**Path:** Settlements

Use settlements when you need to formally settle an account balance (for example driver or employee-related balances shown on this screen).

You compare the **system balance** with the **amount submitted**, note any difference, and record the settlement in the account’s currency history.

Settlements respect existing account and currency records — they do not invent a new currency or erase prior ledger lines.

---

## 15. Employees / Advances

**Path:** Employees / Advances

**What you can do**

- Maintain employee records
- Record a **salary advance** (loan) against the employee account
- Record a **repayment**
- Review advance history and outstanding advance

Use this when staff receive money ahead of salary and must repay over time. Settling or closing balances follows the same currency-safe account rules as the rest of finance.

---

## 16. Merchants & Suppliers

**Path:** Merchants & Suppliers

Merchants (suppliers) are selected when recording Turkey receiving so staff do not retype supplier details each time.

**What you can do**

- Add and search merchants
- Reuse them on receiving records
- Review related account / payable information where available

---

## 17. Reports

**Path:** Reports

Reports are grouped under **Operations**, **Finance**, and **Delivery**. The reports currently available in the application are:

| Report | What it tells you | When it is useful |
| --- | --- | --- |
| **Load Profitability** | Revenue, expenses, and profit per load | After loads have revenue and costs recorded |
| **Customer Balances** | Outstanding customer balances | Daily / weekly credit control |
| **Driver Collections** | Collections held / recorded by drivers | Reconciling driver cash |
| **Expenses Summary** | Load and operating expenses | Cost review and audits |
| **Air vs Sea** | Volume and revenue comparison by method | Planning transport mix |
| **Monthly Shipping Summary** | Shipments and revenue by month | Management overview |
| **Outstanding Accounts** | Accounts with open balances | Collection follow-up |
| **Merchant Activity** | Merchant shipments and payables | Supplier relationship review |

From a report you can **Export** (Excel) and, where supported, **Print** (PDF) — for example collection and financial report PDFs for selected report types.

---

## 18. Documents / Print / Export

### Documents (PDF — for printing and sharing)

| Document | Where |
| --- | --- |
| Customer statement | Customer profile |
| Account statement | Accounts & Ledger |
| Collection receipt | Deliveries & Collections |
| Packing list | Turkey Receiving (row actions) |
| Load manifest | Load detail |
| Driver delivery sheet | Drivers, Lebanon Arrival, Deliveries |
| Collection report | Reports (print for driver collections) |
| Expense / load-profit report PDF | Reports (print for supported finance reports) |

### Data exports (Excel / CSV — for working with data)

| Export | Where |
| --- | --- |
| Customers | Customers |
| Receivings | Turkey Receiving |
| Shipments | Shipments |
| Collections | Deliveries & Collections |
| Account ledger / statement | Accounts & Ledger |
| Report data | Reports → Export |

**Rule of thumb**

- **PDF** = print, share, file with a customer or driver  
- **Excel / CSV** = analyse, filter, or archive data outside the system  

Imports, exports, and PDF generation require an online connection.

---

## 19. Settings

**Path:** Settings

Important sections for business use:

| Section | Purpose |
| --- | --- |
| **General** | Company information, offices, default currency, timezone |
| **Pricing** | Default air/sea rates for new shipments; optional manual override flag |
| **Areas & Drivers** | Service areas used for delivery assignment |
| **Goods Types** | Classifications used on receiving |
| **Airports / Ports** | Reference list for air/sea locations |
| **Currencies** | Supported currencies (financial records keep their original currency) |
| **Numbering** | Document number prefixes (managed by the system; read-only here) |
| **Import / Export** | Guidance and recent import jobs; customer/merchant imports from their pages |
| **Offline & Sync** | Enable offline queue/cache; see network status; Sync now |

Owner/Admin should control Settings carefully. Changing rates affects **new** work; historical charges are not rewritten from Pricing defaults.

---

## 20. Offline & Sync

The system provides **offline continuity**, not a second offline database. The central system remains the source of truth when online.

### When the internet is temporarily unavailable

- Lists you already opened may still be viewable from cache (operational data only)
- Supported actions that can be **queued**: creating a **customer**, creating a **receiving** (when Offline & Sync is enabled)
- The header may show **Pending Sync** with a count of unsent work
- When the connection returns, the system synchronizes the queue

### Always online (not queued)

Financial and document actions require a live connection, including for example:

- Collections and payments  
- Expenses  
- Transfers  
- Settlements  
- Ledger writes  
- Imports, exports, and PDF documents  
- Authoritative balances and financial reports  

### Sync Center

Open Sync Center from the connectivity indicator (Owner / Admin).

| Status | Meaning |
| --- | --- |
| Pending | Waiting to send |
| Syncing | Sending now |
| Failed / Conflict | Needs attention — use Retry or Discard carefully |
| Clear queue | Nothing waiting |

**Do not assume** queued work exists on the central server until sync completes successfully. If you see Pending Sync, finish sync before relying on that data elsewhere.

---

## 21. Users & Roles

| Role | Responsibility |
| --- | --- |
| **Owner** | Full access to all modules and settings |
| **Admin** | Full operational and financial access (same day-to-day scope as Owner for operations and finance) |
| **Turkey Operations** | Customers, receiving, shipments, loads, merchants |
| **Lebanon Operations** | Arrival, drivers, deliveries, collections (plus read of customers/shipments/loads) |
| **Finance** | Accounts, expenses, settlements, reports, related customer/merchant read |
| **Driver** | Deliveries & Collections only (assigned deliveries and collections) |

Staff only see the menus their role allows. For example, Turkey staff do not see Finance menus; drivers do not see Dashboard or System Flow.

---

## 22. Daily workflow examples

### Example 1 — Turkey employee

1. **Customers** — confirm or add the customer  
2. **Turkey Receiving** — Receive Goods (weight, parcels, merchant, goods type)  
3. **Shipments** — create shipment (Air or Sea) from the receiving  
4. **Air / Sea Loads** — add the shipment to the correct load and advance status when ready  

### Example 2 — Lebanon employee

1. **Lebanon Arrival** — process the arrived load  
2. **Deliveries & Collections** — assign a driver (use area info)  
3. Mark **Out for Delivery** / **Delivered** (or Failed) as reality changes  
4. **Record collection** for the actual amount received  
5. Print delivery sheet or collection receipt if needed  

### Example 3 — Owner / Finance

1. Review **Dashboard** outstanding and recent collections  
2. Confirm collections on **Deliveries & Collections**  
3. Check **Accounts & Ledger** balances (per currency)  
4. Record **Expenses** against the right loads  
5. Review **Load Profitability** and other **Reports**  
6. Use **Settlements** / **Employees / Advances** when closing staff or driver balances  

---

## 23. Important rules

1. Select the **correct customer / code** before receiving or shipping.  
2. Verify **weight and parcel count** at receiving and again when creating the shipment.  
3. Keep **goods payment** separate from **shipping payment**.  
4. Record **actual collections only** — never assume delivery equals paid.  
5. Keep **driver collection** separate from **driver delivery cost**.  
6. **Never combine currencies** on accounts, transfers, or reports.  
7. Record expenses against the **correct load / category**.  
8. Do not edit closed loads — close only when work is finished.  
9. Check **Pending Sync** before assuming offline work is complete on the server.  
10. Do not create duplicate customers or receivings if a record already exists.  
11. Use **statements and reports** to verify balances.  
12. Financial and PDF/export actions require being **online**.

---

## 24. Quick reference

| Task | Go to |
| --- | --- |
| Add customer | Customers |
| Receive goods in Turkey | Turkey Receiving |
| Create shipment | Shipments |
| Create Air / Sea load | Air / Sea Loads |
| Process arrival | Lebanon Arrival |
| Manage drivers | Drivers |
| Assign driver / update delivery | Deliveries & Collections |
| Record collection | Deliveries & Collections |
| Check customer balance | Accounts & Ledger / Customer profile |
| Transfer money | Accounts & Ledger → Transfer |
| Record expense | Expenses |
| Settle an account | Settlements |
| Employee advance / repayment | Employees / Advances |
| Manage merchants | Merchants & Suppliers |
| Check load profit | Reports → Load Profitability |
| Export statement | Accounts & Ledger / Customers |
| Understand full workflow | System Flow |
| Offline queue & sync | Settings → Offline & Sync / Sync Center |

---

*End of Client User Guide — SHIP ERP Shipment Management System*
