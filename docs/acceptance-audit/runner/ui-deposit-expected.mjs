// Expected postings for the browser deposit cycle on C-028 (order CO-0006), computed by hand:
// deposit 30.00 (Turkey cashbox) → customer ADVANCE credit 30.00; door collection 20.00 (Lebanon cashbox) for the shipping.
import { assertIsolated, db, expectPost, saveState, state } from './lib.mjs'
await assertIsolated()
const acc = state.customers.c6.accounts.USD
expectPost(acc, 'ADVANCE', 0, '30.00', 'UI: deposit 30.00 on CO-0006'); expectPost(state.cb.turkey, 'COLLECTION', '30.00', 0, 'UI: Turkey cashbox receives deposit')
expectPost(acc, 'COLLECTION', 0, '20.00', 'UI: door collection of the 20.00 left', 'SHIPPING'); expectPost(state.cb.lebanon, 'COLLECTION', '20.00', 0, 'UI: Lebanon cashbox receives 20.00')
saveState()
const dl = await db.delivery.findUnique({ where: { id: state.shp.s6.deliveryId } })
console.log('delivery', dl.deliveryNumber, String(dl.amountCollected), dl.paymentStatus)
await db.$disconnect()
