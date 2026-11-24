// Expected postings for the browser-driven cycle (customer C-030 created in the UI), computed by hand:
// RCV-0041 95.50 funded (+1% = 0.96 as the screen promised), RCV-0042 40.00 funded (+0.40), SHP-00033 7.4 kg × 5.25 = 38.85,
// office payment 10.00 (shipping, Lebanon cashbox), door collection 28.85 held by driver d1, d1 earning 3.00 on delivery.
import { assertIsolated, db, expectPost, saveState, state } from './lib.mjs'
await assertIsolated()
const c = await db.customer.findFirst({ where: { code: 'C-030' } })
const acc = (await db.account.findFirst({ where: { customerId: c.id } })).id
state.customers.ui = { id: c.id, code: c.code, name: c.name, accounts: { USD: acc } }
const m3 = (await db.account.findFirst({ where: { merchantId: state.merchants.m3.id } })).id
const d1 = (await db.account.findFirst({ where: { driverId: state.drivers.d1.id, purpose: 'MAIN' } })).id
const e1 = (await db.account.findFirst({ where: { driverId: state.drivers.d1.id, purpose: 'DRIVER_EARNINGS' } })).id
expectPost(acc, 'GOODS_CHARGE', '95.50', 0, 'UI: RCV-0041 funded', 'GOODS'); expectPost(m3, 'GOODS_CHARGE', '95.50', 0, 'UI: owe m3 for RCV-0041')
expectPost(acc, 'COMMISSION', '0.96', 0, 'UI: 1% commission promised by the bulk screen on RCV-0041 (D8)', 'GOODS')
expectPost(acc, 'GOODS_CHARGE', '40.00', 0, 'UI: RCV-0042 funded', 'GOODS'); expectPost(m3, 'GOODS_CHARGE', '40.00', 0, 'UI: owe m3 for RCV-0042')
expectPost(acc, 'COMMISSION', '0.40', 0, 'UI: 1% commission on RCV-0042 (after D8 fix)', 'GOODS')
expectPost(acc, 'SHIPPING_CHARGE', '38.85', 0, 'UI: SHP-00033 7.4 kg × 5.25')
expectPost(acc, 'PAYMENT', 0, '10.00', 'UI: office shipping payment', 'SHIPPING'); expectPost(state.cb.lebanon, 'PAYMENT', '10.00', 0, 'UI: Lebanon cashbox receives 10.00')
expectPost(acc, 'COLLECTION', 0, '28.85', 'UI: door collection', 'SHIPPING'); expectPost(d1, 'COLLECTION', '28.85', 0, 'UI: d1 holds 28.85')
expectPost(e1, 'DRIVER_EARNING', 0, '3.00', 'UI: d1 earning for SHP-00033')
const del = await db.delivery.findFirst({ where: { shipment: { shipmentNumber: 'SHP-00033' } } })
state.shp.ui = { id: del.shipmentId, customer: 'ui', expectCharge: '38.85', deliveryId: del.id }
saveState()
await db.$disconnect()
