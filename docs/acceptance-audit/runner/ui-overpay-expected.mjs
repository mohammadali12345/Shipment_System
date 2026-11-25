// Expected postings for the browser duplicate-collection check on C-028 (SHP-00032), computed by hand:
// 60.00 collected into the Lebanon cashbox for 50.00 due, extra confirmed as advance → 50.00 COLLECTION + 10.00 ADVANCE.
import { assertIsolated, db, expectPost, saveState, state } from './lib.mjs'
await assertIsolated()
const acc = state.customers.c6.accounts.USD
expectPost(acc, 'COLLECTION', 0, '50.00', 'UI: door collection of the 50.00 due', 'SHIPPING')
expectPost(acc, 'ADVANCE', 0, '10.00', 'UI: extra 10.00 confirmed as advance')
expectPost(state.cb.lebanon, 'COLLECTION', '60.00', 0, 'UI: Lebanon cashbox receives 60.00')
saveState()
await db.$disconnect()
