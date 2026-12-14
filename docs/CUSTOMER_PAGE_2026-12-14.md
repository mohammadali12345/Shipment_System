# Customer page — 14 December 2026

Customers can now sign in and see their own goods and money.

## For the office

- **Give a login:** open the customer → Overview → *Customer page login* → **Give a login** (Owner and Admin, right `customers:override`). A temporary password shows once; send it by WhatsApp or copy it. The customer signs in with their **customer code** (for example C-024) and chooses their own password the first time.
- **New temporary password** replaces the old one and signs the customer out. **Turn off** stops the login.
- Customer logins never appear in Administration → Users, and the Admin cannot change them there.

## What the customer sees

| Section | Content |
|---|---|
| Home | What they owe, their credit with us, what is still to pay at delivery, goods in Turkey / on the way / in Lebanon / delivered |
| Goods | Every shipment with its step (Turkey → On the way → Arrived → Depot → Out → Delivered), dates, shipping charge, amount to pay at delivery; the driver's first name, and his phone while he is on the way |
| Orders | Their customer orders and status |
| Statement | Every charge and payment with the running balance; PDF download |
| Payments | "Tell us about a payment" (amount, how, date, reference) and the answer: being checked, received, or not found with the reason |

Never shown: costs, profit, merchant money, internal notes, staff names, other customers.

## Customer payments (Finance)

A payment the customer reports moves **no** money. Finance → **Customer Payments** (and the bell) lists them. **Money received** records the real payment exactly like Record Payment (shipping or goods, cashbox for cash), and it then shows on the customer's statement. **Not received** asks for a reason that the customer sees. A notice can be recorded only once.

## Security

- New role `CUSTOMER` with one right, `portal:self`, which no staff role holds or can be given.
- A central check refuses every staff route to a customer login, even routes open to any signed-in person (a test calls every route).
- Every customer answer is read for the customer linked to the login, never from a request value.

## Database change

Migration `20261214100000_customer_portal`, additive only: role value `CUSTOMER`, nullable `users.customer_id`, table `payment_notices`.

## Checks

`customer-portal.integration.test.ts` and an updated `phase-x2-permissions` test, plus a browser walk: login made → customer signs in on a phone → sees goods and money → reports a payment → Finance confirms → statement updated; driver cash handed to the cashier.
