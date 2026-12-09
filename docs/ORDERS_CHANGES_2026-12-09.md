# Owner requests — 9 December 2026

## What changed

| Request | Done |
|---|---|
| Customer order: description optional | The field is optional on the form and the server. An order without a description shows "Order for *customer*". |
| Customer order: currency always dollar | The currency choice is gone. The server stores every new order in USD. |
| Customer order: remove notes | The Notes field is gone from the New Order form. Notes already saved on older orders still show. |
| Delete a customer order | A **Delete order** button on the order page. It works only while nothing has happened on the order: no goods received, no shipment, no deposit or other money. Otherwise the server refuses and asks to cancel the order instead. Its empty merchant orders are removed with it. |
| An order without a merchant works normally until Receiving Goods | Choosing the customer in Receiving Goods now lists all their open orders, with or without merchant orders. **Use this order** links the goods to the customer order itself. Linking through a merchant order still works as before. The order page shows **Goods received for this order**. The order workspace shows those goods as "No merchant order", and the order moves to *In progress* (*Partially shipped* once a shipment leaves). |
| Parcel numbers 1, 2, 3 … per customer | Each customer's parcels are numbered in order. A receiving of 3 parcels takes #1–#3 and the next one starts at #4. The form shows "Numbered #4–#5 for this customer" as you type the parcel count, and the goods list shows each entry's numbers. |
| Create Shipment: choose several of the customer's orders | The customer's goods waiting to ship are listed with check boxes and **Select all**. One shipment is made for each chosen entry, each with its own weight, parcels and value, and all can be put on a load at once. |
| Loads: error on **Mark Arrived** | **Cause** (from the live logs, 9 Dec 15:10): the check-in ran in one database transaction limited to 30 seconds. The hosted database is far from the server, so every query is a slow round trip. A load with several shipments ran out of time and the whole check-in was cancelled. Nothing was saved, so no data was damaged.<br>**Fix:** the payment-status refresh now runs after the check-in is saved (it is only a recalculation from the ledger). The check-in may take up to 3 minutes. A customer's account is looked up once per load, not once per shipment. |

## Database change

Two additive migrations. The first, `20261209100000_receiving_customer_order`:

- It adds a nullable `customer_order_id` to `receivings`, with an index and a foreign key.
- It fills that column for existing receivings from their merchant order.
- No rows are removed or otherwise changed.

The second, `20261209100100_receiving_order_follows_merchant_order`, adds a database trigger: a receiving linked to a merchant order always gets that merchant order's customer order, whatever writes the row.

From now on this column is the one place that says which order a receiving counts for. Order payments, customer credit, the order workspace and the "nothing received" queue all read it. For existing data the result is the same as before, because the column is filled from the merchant order.

## Verified

- New integration tests (`orders-without-merchant-2026-12.integration.test.ts`) cover:
  - order defaults;
  - receiving goods without a merchant order;
  - refusals: another customer's order, a closed order;
  - delete rules;
  - parcel numbering;
  - a 12-shipment load arriving in one go, run twice;
  - data checks.
- Full server suite: 665 passed, 3 skipped. Client: 17 passed. The production build succeeds.
- `seed-invariants` now checks the whole ledger in one query. It had timed out on the large shared test database.
- Screens were checked on the local acceptance system (`docs/acceptance-audit/runner/capture-orders-2026-12-09.mjs`, screenshots in `evidence/screens/orders-2026-12-09/`):
  - the form;
  - Use this order;
  - the order page;
  - Create 2 Shipments, which created 2;
  - delete refused with goods, and allowed when empty.

## Note

Parcel numbers on receivings recorded before this release keep their old single number. Only new receivings use ranges.
