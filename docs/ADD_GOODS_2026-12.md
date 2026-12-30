# Add Goods and customer search (10 December 2026)

## Add Goods
- Since 30 December 2026 goods start with the customer order. Four steps in one wide drawer: Customer order, Goods, Weight, Review. A summary with the payment status stays visible.
- "New order" makes the order together with the goods (`createMissingOrders`); there are no goods without an order any more. The next carton uses the same order.
- Several kinds in one carton (10 jackets, 5 trousers) are counted one by one and weighed together: one weight, saved as "10 Jackets, 5 Trousers", 15 pieces.
- The first step shows the live balance and every order of the customer with its total, paid and left.
- What was typed is kept when the drawer is closed or a record is opened over it.
- The order step lists the customer's orders, received goods and shipments, with filters. Each record opens.

## Orders on shared cartons
- `receiving_lines` has `merchant_order_id` and `customer_order_id` (migration `20261210120000_receiving_line_orders`, both nullable; old records do not change).
- A carton is linked either as a whole (`receivings`) or per line, never both (`ORDER_MISMATCH`).
- One customer has one customer order per carton (`ONE_ORDER_PER_CARTON`), because goods money is one sum per customer per carton.
- `goodsOrder.ts` checks that the order is open and belongs to that customer and merchant.
- Order status, order payment, the order page, the workspace, the delete check and the shipment link all read the line first.

## Recording goods twice
- The form keeps one `clientMutationId` while its content is unchanged, also when the save moves to the offline queue. The server records one id once.
- With `duplicateCheck`, goods matching a recent record are refused with `POSSIBLE_DUPLICATE` until the user confirms another delivery. The offline queue does not ask this question.

## Payment status for Turkey
- `/customer-money/:id` returns the balance, what was paid for goods and shipping, what is still owed and the money left, to Finance and to the Turkey, depot and Lebanon staff (since 22 Dec 2026; before that Turkey saw the status only). Goods values not yet confirmed stay hidden from depot and Lebanon staff. The form refreshes it every 10 seconds.

## Customer search
- Name, code, phone and place; Arabic letter variants and digits are treated alike (`searchText.ts`, `customerSearch.ts`).
- Limits: Arabic typing does not find a name stored only in English letters. Search boxes on the order, shipment, receiving, delivery and finance lists still use the older plain match.
