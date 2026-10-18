# 01 · Test data (you type all of this by hand)

Dates are DD/MM/YYYY. Today in this test is **15/10/2026**. All shipping and goods amounts are **USD** (the forms have no currency choice, see 05-findings F-01). TRY and LBP appear only in expenses.

Pricing already in Settings: **Air 7.50 USD/kg, Sea 5.50 USD/kg**.

## Cashboxes (named once by me, after approval)

| Short name | Name | Currency |
|---|---|---|
| LCU | Lebanon Cash USD | USD |
| TCU | Turkey Cash USD | USD |
| SAFE | Lebanon Safe USD | USD |
| TCT | Turkey Cash TRY | TRY |
| LCL | Lebanon Cash LBP | LBP |

## Merchants (Turkey)

| Code (auto) | Business name | Phone | Address | Type | Notes |
|---|---|---|---|---|---|
| M-001 | Yilmaz Tekstil Ltd. | +90 212 555 0141 | Tahtakale Cad. 18, Eminönü, Istanbul | Merchant | Winter clothing wholesaler |
| M-002 | Anadolu Elektronik A.S. | +90 212 555 0188 | Davutpaşa Cad. 42, Zeytinburnu, Istanbul | Supplier | Phone accessories |
| M-003 | Kaya Ayakkabi San. | +90 224 555 0167 | Setbaşı Sk. 7, Osmangazi, Bursa | Trader | Work boots |

## Customers (Lebanon)

| Code (auto) | Name | Phone | Area | Address | Rule (set by Owner in A6) |
|---|---|---|---|---|---|
| C-001 | Rami Haddad | 03 456 789 | Beirut | Hamra St., Bldg 12, 3rd floor | Normal: pays when the goods are delivered. No limit. Default rates. |
| C-002 | Mariam Khoury | 70 321 654 | Jounieh | Maameltein Highway, Khoury Center | **Must pay before the goods are released.** Air rate **6.00**/kg. |
| C-003 | Hassan Jaber | 76 889 120 | Tripoli | Al Mina Rd., near the port | **Trusted: can pay later.** Most he may owe us **300.00**. Sea rate **5.00**/kg. |

## Employees

| Code | Name | Phone | Role | Department |
|---|---|---|---|---|
| EMP-001 | Ahmad Salloum | 71 234 567 | Warehouse Staff | Operations |
| EMP-002 | Layla Nasser | 03 765 432 | Accountant | Finance |
| EMP-003 | Omar Dib | 81 456 123 | Office Assistant | Admin |

## Drivers

| Code | Name | Phone | Default delivery earning | Areas covered | Login |
|---|---|---|---|---|---|
| DRV-001 | Dev Driver (already exists) | existing | **edit to 5.00** | keep as is | Yes (driver app) |
| DRV-002 | Khaled Mansour | 70 123 456 | 4.00 | Beirut, Dahieh, Baabda | No |
| DRV-003 | Joseph Karam | 03 998 877 | 6.00 | Jounieh, Tripoli | No |

Khaled and Joseph have no login (the app cannot link a new driver to a login from the screen, F-08). The office records their jobs for them.

## Goods received in Turkey (Receiving)

| # | Business date | Customer | Merchant | Goods type | Description | Parcels | Pieces | Weight kg | Bag no. | Airport ref | External doc | Goods value (USD) |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| R1 | 08/10/2026 | C-001 Rami Haddad | M-001 Yilmaz | Clothes | Men's winter jackets | 4 | 80 | 20.000 | BAG-1001 | IST-REF-2101 | YT-INV-5521 | 1,200.00 |
| R2 | 09/10/2026 | C-002 Mariam Khoury | M-002 Anadolu | Electronics | Bluetooth speakers and phone cases | 2 | 36 | 8.500 | BAG-1002 | IST-REF-2102 | AE-INV-0873 | 2,400.00 |
| R3 | 10/10/2026 | C-003 Hassan Jaber | M-003 Kaya | Shoes | Leather work boots | 10 | 240 | 120.000 | BAG-1003 | MRS-REF-3307 | KA-INV-1190 | 3,000.00 |

R3 also fills the three old goods-payment fields (arrangement **Part payment**, amount paid **500.00**) to prove they post no money.

## Who deals with the merchant for the goods

Standard commission is **1%**, charged on the amount **we fund** only. It is our income from the moment the funding is confirmed.

| Receiving | Choice | We fund | Customer pays merchant directly | Commission | Cash paid to merchant at confirmation | Meaning |
|---|---|---|---|---|---|---|
| R1 | The customer deals with the merchant | 0 | 1,200.00 | none | none | company posts nothing |
| R2 | We pay the merchant (all or part) | 2,400.00 (all) | 0.00 | 24.00 | 0.00 (paid later) | customer owes us 2,424.00; we owe M-002 2,400.00 |
| R3 | We pay the merchant (all or part) | 2,000.00 | 1,000.00 | 20.00 | 500.00 from TCU (Owner) | customer owes us 2,020.00; we owe M-003 2,000.00, minus 500.00 paid = 1,500.00 |

## Shipments

| # | Source | Customer | Method | Weight | Rate | Shipping charge | Why this case |
|---|---|---|---|---|---|---|---|
| S1 | from R1 | C-001 | Air | 20.000 kg | 7.50 default | **150.00** | normal, default rate |
| S2 | from R2 | C-002 | Air | 8.500 kg | 6.00 customer rate | **51.00** | customer rate, must pay first |
| S3 | from R3 | C-003 | Sea | 120.000 kg | 5.00 customer rate | **600.00** | over the 300.00 credit limit, manager approval |
| S4 | direct (no receiving) | C-001 | Air | 5.000 kg | 7.50 default | **37.50** | shipment created without receiving. Customer Rami, merchant M-001, goods type General, 1 parcel, 10 pieces, goods value 300.00, description "Spare parts" |

## Loads

| # | Method | Airport / Port | Departure | Expected arrival | Reference | Shipments |
|---|---|---|---|---|---|---|
| L1 | Air | Istanbul Airport | 10/10/2026 | 12/10/2026 | AWB-235-11112222 | S1, S2 |
| L2 | Sea | Mersin Port | 05/10/2026 | 20/10/2026 | BL-MRS-7788 | S3 |
| L3 | Air | Istanbul Airport | 14/10/2026 | 16/10/2026 | AWB-235-33334444 | S4 |

Expected numbers: L1 AIR-0001, L2 SEA-0001, L3 AIR-0002.

## Deliveries (created automatically when each load's arrival is processed)

| Shipment | Customer | Amount due | Rule | Driver | What happens |
|---|---|---|---|---|---|
| S1 | C-001 | 150.00 | pays on delivery | DRV-001 Dev Driver (driver app) | collects 150.00, delivered, holds the cash |
| S2 | C-002 | 51.00 | pay before release | DRV-003 Joseph | blocked, office takes 30.00, owner approves exception, driver takes 21.00 |
| S3 | C-003 | 600.00 | pay later | DRV-003 Joseph then DRV-002 Khaled | first attempt fails, reassigned, Khaled takes 250.00, delivered with 350.00 left, office takes 350.00 later |
| S4 | C-001 | 37.50 | pays on delivery | DRV-002 Khaled | collects 37.50, delivered |

## Customer and merchant payments

| # | Who | Direction | Purpose | Method | Amount | Cashbox |
|---|---|---|---|---|---|---|
| P1 | C-001 Rami | pays us, before arrival | Shipping | Cash | 100.00 | LCU |
| P2 | C-002 Mariam | pays us | Goods | Cash | 800.00 | LCU |
| P3 | C-003 Hassan | pays us | Goods | Cash | 1,000.00 | LCU |
| P4 | M-002 Anadolu | we pay | goods | Cash | 700.00 | TCU |

## Driver cash, hand overs, advances

| # | Driver | Event | Amount |
|---|---|---|---|
| H1 | Dev Driver | full hand over (default) | 150.00 into LCU |
| H2 | Khaled | part hand over (holding 287.50) | 200.00 into LCU, 87.50 stays held |
| H3 | Khaled | second hand over | 80.00 into LCU + 7.50 recorded missing (reason) |
| H4 | Joseph | owner hand over with earnings kept back | 15.00 into LCU + 6.00 earnings kept back (reason) |
| H5 | Dev Driver | pay earnings | 5.00 from LCU |
| H6 | Khaled | give advance, then he pays back part | 40.00 out of LCU, then 15.00 into LCU |

## Employee advances

| # | Employee | Event | Amount | Cashbox |
|---|---|---|---|---|
| EA1 | Ahmad Salloum | advance | 100.00 | TCU out |
| EA2 | Ahmad Salloum | pays back | 60.00 | TCU in |
| EA3 | Layla Nasser | advance | 120.00 | LCU out |

## Cash moves between cashboxes

| # | From | To | Amount |
|---|---|---|---|
| T1 | LCU | TCU | 1,500.00 |
| T2 | LCU | SAFE | 800.00 |

## Expenses

| # | Entered by | Category | Currency | Amount | Linked load | Paid from cashbox | Description | Date |
|---|---|---|---|---|---|---|---|---|
| X1 | Turkey | International Freight | USD | 420.00 | L1 | no (unpaid carrier invoice) | Air freight Istanbul to Beirut | 10/10/2026 |
| X2 | Turkey | Customs | TRY | 3,500.00 | L1 | no | Customs and clearing fees | 10/10/2026 |
| X3 | Turkey | Turkey Trucking | TRY | 1,200.00 | none | TCT | Truck from Bursa to Istanbul airport | 10/10/2026 |
| X4 | Lebanon | Handling | USD | 25.00 | L1 | LCU | Unloading at Beirut airport | 15/10/2026 |
| X5 | Lebanon | Miscellaneous | LBP | 900,000.00 | none | LCL | Generator fuel for the Lebanon office | 15/10/2026 |
| X6 | Finance | Warehouse | USD | 100.00 | none | TCU | Warehouse rent, October share | 15/10/2026 |

Also created automatically at "Mark Delivered": driver cost 5.00 (S1), 4.00 (S4), 6.00 (S2), 4.00 (S3), all USD, office Lebanon.

## Balance counts (Check Balances)

Check Balances can only count **driver and employee** accounts that still have a balance (it cannot count a cashbox, finding F-20).

| # | Account | System balance | Amount counted | Expected status |
|---|---|---|---|---|
| K1 | Layla Nasser (advance) | 120.00 | 120.00 | Matched, difference 0.00 |
| K2 | Ahmad Salloum (advance) | 40.00 | 35.00 | Difference, −5.00 |

## Invoices (Part K)

| # | Customer | Shipments | Expected invoice total | Remaining to collect |
|---|---|---|---|---|
| K1 | C-002 Mariam | S2 | 2,475.00 (51.00 shipping + 2,424.00 goods) | 1,624.00 |
| K3 | C-003 Hassan | S3 | 2,620.00 (600.00 shipping + 2,020.00 goods) | 1,020.00 |
| K4 | C-001 Rami | S1, S4 | 187.50 (shipping only, goods paid directly) | 0.00 |

## Expense category test (A9)

Add the category **Port fees**, check it appears in Record Expense, switch it off, check it disappears. No expense is saved with it.

## Role to use for each job

| Job | Role |
|---|---|
| Add merchants, customers, receive goods, confirm goods (no cash), create shipments and loads, Turkey expenses | **Turkey** |
| Change customer rules, credit limit, rates; approve exceptions; confirm goods with cash paid to the merchant; keep earnings back at hand over | **Owner** |
| Add employees; customer/merchant payments; transfers; advances; pay earnings; Finance expenses; Check Balances | **Finance** (Owner can do all of it too) |
| Add drivers; process arrival; assign drivers; collect payments; hand overs; Lebanon expenses | **Lebanon** |
| Collect payment on the phone | **Driver** (Dev Driver login) |
| Start Unloading, Mark Ready for Delivery | **Lebanon** (Owner and Admin can too) |
| Create, download and print invoices; expense categories; standard commission | **Owner** or **Admin** |
| Users and permissions | **Admin** only |
