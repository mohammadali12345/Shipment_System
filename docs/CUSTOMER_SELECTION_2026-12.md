# SKY CARGO — Customer selection and Add Goods context (6 December 2026)

Local work on branch `feature/p0-workflow-fixes`. Nothing pushed, deployed or migrated. No database change.

## What changed

- **One customer picker everywhere** (`src/components/customers/CustomerCombobox.tsx`):
  - Used in Receive Goods (single customer and each shared-carton line), Create Shipment and New Customer Order.
  - Each suggestion shows the name, the unique code, the phone and the area, plus open orders and goods waiting.
  - The matched text is highlighted.
  - Keyboard: ↑ ↓ Home End to move, Enter to choose, Esc to close, Tab to leave.
  - States: loading skeleton, empty result with a hint, and an error with *Try again*.
  - The chosen customer appears as a card with a *Change* button.
- **Ranked lookup** `GET /api/customers/lookup?q=` (`customers:read`). It searches the name, the code, the phone and the second phone.
  - Phones match on digits only, so "70 123 456" and "70123456" find the same customer.
  - Several words match in any order, so "zaher haddad" also finds "Haddad Zaher".
  - Results are ranked from best to weakest match: exact code, code start, exact name, name start, word start, phrase in order, words in any order, phone.
  - Inactive customers are hidden unless `activeOnly=false`.
- **Customer context in Receive Goods** `GET /api/customers/:id/receiving-context` (`customers:read` + `receiving:read`, so Turkey and Owner/Admin):
  - **Orders**: every order with its merchant orders.
    - Each merchant order shows its stage (Pending, Partially received, Received or Shipped), the merchant, the references, and what has already been received (entries, pieces, weight, entries without weight).
    - *Use this order* links the new receiving to that merchant order and fills in the merchant, without leaving the form.
    - Linking an order that is already received or shipped, or that is closed, needs a second click ("Link anyway"). This prevents counting goods twice.
  - **Goods**: each receiving with its stage (Weight missing, Waiting for shipment, In shipment or Shipped), bag and document references, and its shipments.
    - On a shared carton only this customer's own lines are shown.
    - *Record weight* confirms a missing weight inline. It uses the existing confirm-weight route and is offered only on the customer's own, unshared carton.
  - **Shipments**: the customer's shipments with status and load.
  - Summary chips act as filters. There is also a search box, a stage filter, and *Show more* for customers with many records.
- **No money** in either answer. The context has no goods values, estimates, rates or balances. Turkey still sees only the payment status strip (owner decision 1).

## Tests

- Server `src/tests/customer-selection.integration.test.ts`: similar names, ranking, code, phone digits, second phone, inactive, orders and stages, shared-carton privacy, no money, and role limits (Lebanon 403 on context, driver 403, 404 and 400).
- Client `src/components/customers/CustomerCombobox.test.tsx`: highlighting (letters and phone digits), initials and the kept selection.
- Acceptance:
  - `docs/acceptance-audit/runner/09-customer-selection.mjs` builds the scenario on the local acceptance database: three similar names, 9 orders with 18 merchant orders, goods in each stage, and a shared carton.
  - `capture-customer-selection.mjs` runs 28 browser checks plus screenshots at desktop 1366 and tablet 768. The screenshots are in `docs/acceptance-audit/evidence/screens/customer-selection/`.
