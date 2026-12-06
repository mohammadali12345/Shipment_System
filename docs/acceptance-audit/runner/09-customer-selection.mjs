// Phase 09 — customer selection (6 Dec 2026): similar names, a customer with many orders and goods in every stage,
// a shared carton, and the lookup / receiving-context API checks (no money, role limits). Local acceptance DB only.
import { assertIsolated, call, check, login, ok, saveResults, saveState, setSection, state, uid } from './lib.mjs'

await assertIsolated()
for (const k of Object.keys(state.users)) await login(k, state.users[k].email)
const USD = state.cur.USD
const GT = state.goodsTypes[0].id
const M = state.merchants
state.sel = state.sel ?? {}
setSection('S-customer-selection')

// Three customers whose names look alike, told apart by code and phone.
for (const [key, name, phone] of [['zh', 'ACC Zaher Haddad', '+96170111222'], ['zhs', 'ACC Zaher Haddad Sons', '+96171333444'], ['hz', 'ACC Haddad Zaher', '+96176555666']]) {
  if (state.sel[key]) continue
  const c = await ok('turkey1', 'POST', '/customers', { name, phone })
  state.sel[key] = { id: c.id, code: c.code, name }
}
saveState()

// One customer with many orders: 9 orders, 2 merchant orders each, goods in every stage.
const big = state.sel.zh
if (!state.sel.orders) {
  state.sel.orders = []
  for (let i = 1; i <= 9; i++) {
    const o = await ok('turkey1', 'POST', '/customer-orders', { customerId: big.id, description: `ACC order ${i} for Zaher`, goodsCurrencyId: USD })
    const mos = []
    for (const m of ['m1', 'm2']) {
      const mo = await ok('turkey1', 'POST', '/customer-orders/merchant-orders', { customerOrderId: o.id, merchantId: M[m].id, goodsCurrencyId: USD, description: `ACC ${m === 'm1' ? 'shoes' : 'bags'} batch ${i}` })
      mos.push({ id: mo.id, number: mo.merchantOrderNumber, merchant: m })
    }
    state.sel.orders.push({ id: o.id, number: o.orderNumber, mos })
  }
  saveState()
}
const rcv = (mo, extra) => ok('turkey1', 'POST', '/receivings', {
  customerId: big.id, merchantId: M[mo.merchant].id, merchantOrderId: mo.id, goodsTypeId: GT, goodsCurrencyId: USD, parcels: 1, pieces: 2,
  goodsInvoiceValue: '75.00', clientMutationId: uid('sel-rcv'), ...extra,
})
if (!state.sel.rcv) {
  const O = state.sel.orders
  state.sel.rcv = {
    weighed: (await rcv(O[0].mos[0], { weightKg: '4.2', description: 'ACC shoes weighed', packageBagNumber: 'BAG-ZH-01' })).id,
    noWeight: (await rcv(O[1].mos[0], { description: 'ACC shoes no weight yet', externalDocumentNumber: 'INV-7781' })).id,
    second: (await rcv(O[1].mos[1], { weightKg: '2.5', description: 'ACC bags weighed' })).id,
  }
  // A shared carton: Zaher's line and a line for the similar-named customer.
  const shared = await ok('turkey1', 'POST', '/receivings', {
    customerId: big.id, merchantId: M.m1.id, goodsTypeId: GT, goodsCurrencyId: USD, parcels: 1, pieces: 3, weightKg: '5', goodsInvoiceValue: '0',
    description: 'ACC shared carton Zaher + Sons', clientMutationId: uid('sel-shared'),
    lines: [
      { customerId: big.id, goodsTypeId: GT, pieces: 1, weightKg: '2', goodsInvoiceValue: '20.00', goodsCurrencyId: USD, description: 'ACC Zaher belt' },
      { customerId: state.sel.zhs.id, goodsTypeId: GT, pieces: 2, weightKg: '3', goodsInvoiceValue: '30.00', goodsCurrencyId: USD, description: 'ACC Sons wallets' },
    ],
  })
  state.sel.rcv.shared = shared.id
  saveState()
}

// ---- API checks ----
const look = await ok('turkey1', 'GET', `/customers/lookup?q=${encodeURIComponent('Zaher Haddad')}`)
check('S-lookup', 'Exact name ranks first among similar names', big.id, look.data[0]?.id)
check('S-lookup', 'Similar names all listed', true, ['zh', 'zhs', 'hz'].every((k) => look.data.some((r) => r.id === state.sel[k].id)), { kind: 'true' })
const byPhone = await ok('turkey1', 'GET', `/customers/lookup?q=${encodeURIComponent('71 333 444')}`)
check('S-lookup', 'Phone typed with spaces finds the customer', state.sel.zhs.id, byPhone.data[0]?.id)
const byCode = await ok('turkey1', 'GET', `/customers/lookup?q=${encodeURIComponent(state.sel.hz.code)}`)
check('S-lookup', 'Code finds the customer first', state.sel.hz.id, byCode.data[0]?.id)
const empty = await ok('turkey1', 'GET', '/customers/lookup?q=zzzz-nobody')
check('S-lookup', 'No match returns an empty list', 0, empty.data.length)

const ctx = await call('turkey1', 'GET', `/customers/${big.id}/receiving-context`)
check('S-context', 'Turkey reads the receiving context', 200, ctx.status)
check('S-context', 'All 9 orders listed', 9, ctx.body.orders.length)
const raw = JSON.stringify(ctx.body)
check('S-context', 'No money in the context', false, /goodsInvoiceValue|amount|balance|75\.00/i.test(raw), { kind: 'equal' })
const shared = ctx.body.goods.find((g) => g.id === state.sel.rcv.shared)
check('S-context', 'Shared carton shows only Zaher’s line', true, shared?.shared === true && shared.pieces === 1 && !raw.includes('Sons wallets'), { kind: 'true' })
const leb = await call('lebanon1', 'GET', `/customers/${big.id}/receiving-context`)
check('security', 'Lebanon cannot read the receiving context', 403, leb.status)

saveResults('09-customer-selection')
console.log('customer selection scenario ready:', { big: big.code, sons: state.sel.zhs.code, haddadZaher: state.sel.hz.code })
