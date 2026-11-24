// Creates a second goods entry for the UI customer (C-030) so the bulk commission fix can be checked on screen.
import { assertIsolated, db, login, ok, state } from './lib.mjs'
await assertIsolated()
await login('turkey1', state.users.turkey1.email)
const c = await db.customer.findFirst({ where: { code: 'C-030' } })
const r = await ok('turkey1', 'POST', '/receivings', { customerId: c.id, merchantId: state.merchants.m3.id, goodsTypeId: state.goodsTypes[0].id, goodsCurrencyId: state.cur.USD, parcels: 1, pieces: 1, weightKg: '2.6', goodsInvoiceValue: '40.00', description: 'ACC UI second parcel', clientMutationId: `acc-ui-r2-${Date.now()}` })
console.log(r.receivingNumber, r.id)
await db.$disconnect()
