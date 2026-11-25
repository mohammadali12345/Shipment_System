// Expected posting for the browser credit note CN on SHP-00027 (Hiba, returned): 6.00 shipping credited, no cash.
import { assertIsolated, db, expectPost, saveState, state } from './lib.mjs'
await assertIsolated()
expectPost(state.customers.c5.accounts.USD, 'ADJUSTMENT', 0, '6.00', 'UI: credit note 6.00 on returned SHP-00027 (return fee waived)')
saveState()
await db.$disconnect()
