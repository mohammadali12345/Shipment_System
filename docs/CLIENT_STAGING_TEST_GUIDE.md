# Testing the shipping system online (one-week trial)

This is a **test copy** of the system. Every customer, merchant, driver and amount in it is **made-up sample data** (names end with "(Demo)"). Nothing you do here touches your real business. Please do not enter real customers, real phone numbers or real money.

## 1. Getting in (two locks)

1. Open the staging address you were sent: **https://ship-erp-staging.pages.dev**.
2. **First lock, the access password.** A page called "Staging access" asks for it. Type the access password you were given by the administrator and press Continue. If the page says the server is "waking up", wait: the test server sleeps when nobody uses it and needs up to a minute to start. The page keeps trying by itself.
3. **Second lock, your own account.** Sign in with the email and password you were given for your role. The first time, the system asks you to choose a new password: choose a long one that only you know. Never share it.
4. An **orange strip at the top and a label "STAGING — test data only" at the bottom left** must always be visible. If they are not, stop and tell us: you may be on the wrong system.
5. Sign out when you finish (your name at the top right, then Sign out).

## 2. Who can do what (test accounts)

| Role | Meant for | Can do |
|---|---|---|
| **Admin** | The highest authority | Everything, including users, permissions, the audit log, reversals and approvals |
| **Owner** | Business owner | All day-to-day business and money screens and reports; **cannot** manage users or permissions |
| **Turkey office** | Staff in Turkey | Receive goods, shipments, loads, merchants |
| **Lebanon office** | Staff in Lebanon | Arrival, unloading, deliveries, drivers, hand overs |
| **Finance** | Accounts | Payments, cash, expenses, reports |
| **Driver** | A delivery driver | Only their own deliveries and collections |

Try a few things that a role should **not** be allowed to do (for example, sign in as the Driver and look for the Money page). A polite "no permission" message is the correct result.

## 3. The sample data

12 customers, 5 merchants, 4 drivers, 4 employees (all named (Demo)), 18 goods receivings, 16 shipments, 4 loads (two have arrived and are ready for delivery, one is on the way, one is being loaded), 9 deliveries, collections, payments, expenses, 3 invoices and two cashboxes (Turkey and Lebanon, in US dollars). Some goods were paid by the customer directly, some were paid by the company with a 1% commission, some partly. One expense was entered by mistake and corrected the proper way (a reversal) so you can see how corrections look.

Use the sample records to explore, and create your own to test. Everything can be reset by the administrator at the end of the week.

## 4. Try the main jobs (menu: Home, Shipping, Deliveries, People, Money, Reports, Settings)

Each step says what you should see. If it is different, that is exactly what we want to hear about (section 5).

1. **Create a customer** — People → New Customer. Fill in the name and phone. Press Save Customer. You see the customer's page with a customer number.
2. **Receive goods in Turkey** — Shipping → Receive goods. Choose the customer, the merchant, the goods type, parcels, pieces, weight, and the goods value (or tick "No goods value"). Save. The receiving appears in the list.
3. **Say who pays the merchant** — open the receiving and confirm the goods payment: either the customer pays the merchant directly (nothing is posted), or the company pays (fully or partly, with commission). Check the customer's balance afterwards.
4. **Create a shipment** — from the receiving, choose Create shipment (Air or Sea). The shipping charge is worked out from the weight and the rate.
5. **Manage a load** — Shipping → Loads: create a load, add shipments, move it through Loading → On the way.
6. **Arrival in Lebanon** — Deliveries / Lebanon arrival: process the arrived load, then Unloading, then Ready for delivery. Deliveries are created for each shipment.
7. **Assign deliveries** — Deliveries: choose deliveries, assign a driver. Try Delayed, Rescheduled, Cancelled and Returned with a reason.
8. **Driver work** — sign in as the Driver: see only your deliveries, mark one Out for delivery and Delivered, record a collection (full and partial).
9. **Hand over the cash** — as Lebanon office or Finance: Money → Hand over money for the driver's cash.
10. **Record payments** — Money: **Customer Pays Us** (for shipping or goods), **Pay Merchant**. Try paying a merchant more than is owed: the system must refuse.
11. **Cash** — Money → Cashboxes: look at the balances, try a cash count, move money between cashboxes.
12. **Expenses and employee advances** — Money: record an expense for a load; give and take back an employee advance.
13. **Invoices** — People → open a customer → Invoices: issue an invoice for delivered shipments, download the PDF, print it. Try voiding an invoice and issuing its replacement (Admin).
14. **Reports** — Reports: open each report and compare the figures with what you did.
15. **Corrections** — as Admin: reverse a payment or an expense with a reason. Nothing is ever deleted; the original stays visible.
16. **Audit log** (Admin only) — Settings → Audit log: see who did what.
17. Try on a **phone** too, and try **dark mode**.

## 5. How to report a problem

Write one entry per problem in the shared list you were given (or send it to the administrator):

```
Title:            one line: what went wrong
When:             date and time
Who:              your role (Owner, Turkey, Lebanon, Finance, Admin, Driver)
Page:             the screen name or address
What I did:       1. ... 2. ... 3. ...
What I expected:  ...
What happened:    ... (copy the red message exactly)
Money involved?   yes/no. If yes: customer or driver, amount, and the number on screen (for example COL-0012)
Screenshot:       attach one (there is no real data in it)
How bad:          Blocks my work / Wrong money or wrong number / Confusing / Cosmetic
```

Never write passwords in a report. If the money looks wrong, **do not try to fix it by entering more transactions**: report it first.

## 6. Good to know

- The test server sleeps after 15 minutes without use; the first page after a pause can take up to a minute (the access page says waking up).
- Some lists take 3 to 4 seconds to open because the test database is far away. Please report anything slower than 10 seconds.
- Offline mode is for short breaks only. If you work offline and your sign-in expires, work waiting to be sent can be lost.
- A customer created while offline cannot be chosen in "Receive goods" until it has been sent.
- Approval limits are not set yet.
- At the end of the week the administrator exports the findings and deletes the test system.
