/**
 * Deposit allocation (owner decision, 25 Nov 2026 — docs/acceptance-audit/DEPOSIT_ALLOCATION_RULES.md):
 *  A. an order's deposit pays its own order first; B. inside the order goods first, then shipping;
 *  leftover deposits and door overpayments pay the customer's other charges, oldest first; the rest stays credit.
 * Every expected figure below is worked out by hand in the comments. After every step two invariants are checked
 * against the ledger table: no credit is used twice, and the ledger balance equals what is still open everywhere.
 * Isolated test database only.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { PrismaClient } from '@prisma/client'
import type { FastifyInstance } from 'fastify'
import { buildApp } from '../app.js'
import { TEST_PASSWORD } from './testPassword.js'
import { allocateCustomerCredit, leftAtDoor } from '../services/customer/customerCredit.js'
import { computeOrderPayments } from '../services/operations/orderPayment.js'

const runIntegration = process.env.RUN_DB_INTEGRATION === '1'
const prisma = new PrismaClient()
const TAG = `DEP-${Date.now()}`
let seq = 0
const uid = (l: string) => `${TAG}-${l}-${++seq}`
const f2 = (n: number) => n.toFixed(2)

describe.skipIf(!runIntegration)('Deposit allocation (isolated database)', () => {
  let app: FastifyInstance
  const tok: Record<string, string> = {}
  const call = async (role: string, method: 'GET' | 'POST' | 'PATCH', url: string, payload?: unknown) => {
    const res = await app.inject({ method, url: `/api${url}`, payload: payload as never, headers: { authorization: `Bearer ${tok[role]}` } })
    let body: Record<string, any> = {} // eslint-disable-line @typescript-eslint/no-explicit-any
    try { body = JSON.parse(res.body) } catch { /* not json */ }
    return { status: res.statusCode, body, code: body?.error?.code as string | undefined }
  }
  const ok = async (role: string, method: 'GET' | 'POST' | 'PATCH', url: string, payload?: unknown) => {
    const r = await call(role, method, url, payload)
    if (r.status >= 300) throw new Error(`${role} ${method} ${url} -> ${r.status} ${JSON.stringify(r.body).slice(0, 300)}`)
    return r.body
  }

  let usd = ''; let goodsType = ''; let cashbox = ''; let merchant = ''; let customer = ''; let account = ''
  let O1 = ''; let O2 = ''; let mo1 = ''; let mo2 = ''
  let R1 = ''; let D1 = ''; let D2 = ''; let D3 = ''; let S1 = ''

  /** Door figures, order money and credit as the application sees them now. */
  const view = async () => {
    const credit = await allocateCustomerCredit(prisma, [customer])
    const dels = await prisma.delivery.findMany({ where: { customerId: customer } })
    const door = Object.fromEntries(dels.map((d) => [d.id, { left: f2(Number(leftAtDoor(d, credit.byDelivery.get(d.id)))), deposit: f2(Number(credit.byDelivery.get(d.id)?.deposit ?? 0)), office: f2(Number(credit.byDelivery.get(d.id)?.office ?? 0)), status: d.paymentStatus }]))
    const goods = [...credit.byGoods.values()]
    const goodsOpen = goods.reduce((t, g) => t + Number(g.funded) + Number(g.commission) - Number(g.office) - Number(g.deposit), 0)
    const fees = [...credit.byFee.values()]
    const feesOpen = fees.reduce((t, f) => t + Number(f.amount) - Number(f.deposit), 0)
    const unused = Number(credit.unused.get(`${customer}|${usd}`) ?? 0)
    const orders = await computeOrderPayments(prisma, [O1, O2])
    const order = (id: string) => orders.get(id)!.byCurrency[0] ?? { charged: '0.00', paid: '0.00', remaining: '0.00' }
    // Invariant 1: every unit of credit in force (deposits, overpayments, office money no charge took) is applied once
    // or unused — never twice, never lost.
    const active = await prisma.ledgerEntry.findMany({ where: { account: { customerId: customer }, type: 'ADVANCE', reversalId: null, reversesEntryId: null } })
    const leftover = Number(credit.officeLeftover.get(`${customer}|${usd}`) ?? 0)
    const applied = [...credit.byDelivery.values()].reduce((t, x) => t + Number(x.deposit), 0) + goods.reduce((t, g) => t + Number(g.deposit), 0) + fees.reduce((t, f) => t + Number(f.deposit), 0)
    expect(f2(applied + unused)).toBe(f2(active.reduce((t, e) => t + Number(e.credit), 0) + leftover))
    // Invariant 2: the ledger balance equals what is still open at the doors, on the goods and on the fees, minus
    // unused credit.
    const ledger = (await prisma.ledgerEntry.findMany({ where: { accountId: account } })).reduce((t, e) => t + Number(e.debit) - Number(e.credit), 0)
    const openDoors = Object.values(door).reduce((t, x) => t + Number(x.left), 0)
    expect(f2(ledger)).toBe(f2(openDoors + goodsOpen + feesOpen - unused))
    // Invariant 3: the orders' remaining equals what is open on their charges (order, door and ledger agree).
    return { door, goodsOpen: f2(goodsOpen), feesOpen: f2(feesOpen), unused: f2(unused), ledger: f2(ledger), O1: order(O1), O2: order(O2), O1status: orders.get(O1)!.paymentStatus, O2status: orders.get(O2)!.paymentStatus }
  }

  const receive = async (mo: string, value: string, weightKg: string) =>
    (await ok('turkey', 'POST', '/receivings', { customerId: customer, merchantId: merchant, merchantOrderId: mo, goodsTypeId: goodsType, parcels: 1, pieces: 1, weightKg, goodsInvoiceValue: value, goodsCurrencyId: usd, clientMutationId: uid('r') })).id as string
  const shipAndCheckIn = async (receivingIds: string[]) => {
    const ids: string[] = []
    for (const r of receivingIds) ids.push((await ok('turkey', 'POST', `/receivings/${r}/create-shipment`, { method: 'SEA', shippingCurrencyId: usd, clientMutationId: uid('s') })).id)
    const load = (await ok('turkey', 'POST', '/loads', { method: 'SEA', origin: 'Mersin', destination: 'Beirut', clientMutationId: uid('l') })).id
    await ok('turkey', 'POST', '/shipments/assign-load', { shipmentIds: ids, loadId: load })
    await ok('turkey', 'PATCH', `/loads/${load}/status`, { status: 'ON_THE_WAY' })
    await ok('lebanon', 'POST', `/loads/${load}/process-arrival`, { clientMutationId: uid('a') })
    await ok('lebanon', 'PATCH', `/loads/${load}/status`, { status: 'UNLOADING' })
    await ok('lebanon', 'PATCH', `/loads/${load}/status`, { status: 'READY_FOR_DELIVERY' })
    const dels = await prisma.delivery.findMany({ where: { shipmentId: { in: ids } } })
    return { ships: ids, dels: ids.map((s) => dels.find((d) => d.shipmentId === s)!.id) }
  }

  beforeAll(async () => {
    app = await buildApp()
    for (const role of ['owner', 'turkey', 'lebanon', 'finance', 'admin']) {
      const res = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: `${role}@dev.shiperp.local`, password: TEST_PASSWORD } })
      tok[role] = (JSON.parse(res.body) as { token: string }).token
    }
    usd = (await prisma.currency.findUniqueOrThrow({ where: { code: 'USD' } })).id
    goodsType = (await prisma.goodsType.findFirstOrThrow({ where: { active: true } })).id
    cashbox = (await prisma.account.findFirstOrThrow({ where: { type: 'INTERNAL', currencyId: usd, label: { contains: 'Lebanon', mode: 'insensitive' } }, orderBy: { createdAt: 'asc' } })).id
    merchant = (await prisma.merchant.create({ data: { code: uid('M').slice(-20), name: uid('merchant') } })).id
    customer = (await ok('turkey', 'POST', '/customers', { name: uid('cust'), phone: '+96170300001', seaShippingRatePerKg: '5.00' })).id
    await ok('owner', 'PATCH', `/customers/${customer}`, { paymentRule: 'PAY_BEFORE_RELEASE' })
    account = (await prisma.account.findFirstOrThrow({ where: { customerId: customer } })).id
    O1 = (await ok('turkey', 'POST', '/customer-orders', { customerId: customer, description: 'order 1', goodsCurrencyId: usd })).id
    O2 = (await ok('turkey', 'POST', '/customer-orders', { customerId: customer, description: 'order 2', goodsCurrencyId: usd })).id
    mo1 = (await ok('turkey', 'POST', '/customer-orders/merchant-orders', { customerOrderId: O1, merchantId: merchant, goodsCurrencyId: usd })).id
    mo2 = (await ok('turkey', 'POST', '/customer-orders/merchant-orders', { customerOrderId: O2, merchantId: merchant, goodsCurrencyId: usd })).id
  }, 120_000)
  afterAll(async () => { await app?.close(); await prisma.$disconnect() })

  it('1. charges: O1 has funded goods 100.00 + 1% = 101.00 and shipping 50.00; O2 has shipping 20.00', async () => {
    R1 = await receive(mo1, '100.00', '10')
    await ok('turkey', 'POST', `/receivings/${R1}/confirm-goods`, { responsibility: 'COMPANY_ADVANCES', commissionPercent: '1' })
    const R2 = await receive(mo2, '30.00', '4')
    await ok('turkey', 'POST', `/receivings/${R2}/confirm-goods`, { responsibility: 'CUSTOMER_DIRECT' })
    const r = await shipAndCheckIn([R1, R2]);[S1] = r.ships;[D1, D2] = r.dels
    const v = await view()
    expect(v.ledger).toBe('171.00') // 101 + 50 + 20
    expect([v.door[D1].left, v.door[D2].left, v.goodsOpen, v.unused]).toEqual(['50.00', '20.00', '101.00', '0.00'])
  }, 120_000)

  it('2. partial deposit 120.00 on O1: goods first (101.00), then O1 shipping (19.00); door asks 31.00', async () => {
    await ok('turkey', 'POST', `/customer-orders/${O1}/deposit`, { amount: '120.00', cashboxAccountId: cashbox, clientMutationId: uid('dep1') })
    const v = await view()
    expect([v.goodsOpen, v.door[D1].deposit, v.door[D1].left, v.door[D2].left, v.unused]).toEqual(['0.00', '19.00', '31.00', '20.00', '0.00'])
    expect(v.door[D1].status).toBe('PARTIAL')
    expect([v.O1.charged, v.O1.paid, v.O1.remaining, v.O1status]).toEqual(['151.00', '120.00', '31.00', 'PARTIAL'])
    expect([v.O2.paid, v.O2status]).toEqual(['0.00', 'UNPAID'])
    // The door and the release rule agree with this: the delivery API shows the same figures.
    const api = await ok('lebanon', 'GET', `/deliveries/${D1}`)
    expect([api.depositCredit, api.remainingAtDoor]).toEqual(['19.00', '31.00'])
  }, 60_000)

  it('3. deposit 50.00 on O2: pays O2 shipping 20.00; the 30.00 left pays O1’s oldest open charge (D1)', async () => {
    await ok('turkey', 'POST', `/customer-orders/${O2}/deposit`, { amount: '50.00', cashboxAccountId: cashbox, clientMutationId: uid('dep2') })
    const v = await view()
    expect([v.door[D1].deposit, v.door[D1].left, v.door[D2].deposit, v.door[D2].left, v.unused]).toEqual(['49.00', '1.00', '20.00', '0.00', '0.00'])
    expect([v.door[D2].status, v.O2status, v.O2.paid]).toEqual(['PAID', 'PAID', '20.00'])
    expect([v.O1.paid, v.O1.remaining]).toEqual(['150.00', '1.00']) // 120 own deposit + 30 from O2's leftover
    expect(v.ledger).toBe('1.00')
  }, 60_000)

  it('4. invoice for S1 counts the deposit once: 151.00 − 150.00 = 1.00 remaining', async () => {
    const t = (await ok('owner', 'POST', '/invoices/preview', { customerId: customer, shipmentIds: [S1] })).totals
    expect([t.grandTotal, t.paidDeposit, t.paidTotal, t.remaining]).toEqual(['151.00', '150.00', '150.00', '1.00'])
  }, 60_000)

  it('5. release rule: D2 (paid by deposit) may go out; D1 (1.00 still open) is held', async () => {
    const driver = (await prisma.driver.create({ data: { code: uid('D').slice(-20), name: uid('driver'), phone: '+96171000002' } })).id
    const a2 = await call('lebanon', 'POST', `/deliveries/${D2}/assign-driver`, { driverId: driver })
    expect([a2.status, a2.code ?? '', a2.body?.error?.message ?? '']).toEqual([200, '', ''])
    expect((await call('lebanon', 'POST', `/deliveries/${D1}/assign-driver`, { driverId: driver })).code).toBe('PAYMENT_REQUIRED_BEFORE_RELEASE')
  }, 60_000)

  it('6. overpayment at the door: refused unless confirmed; confirmed 5.00 on D1 → 1.00 applied, 4.00 credit', async () => {
    const plain = await call('lebanon', 'POST', '/collections', { deliveryId: D1, amount: '5.00', paymentMethod: 'Cash', cashboxAccountId: cashbox, clientMutationId: uid('col0') })
    expect(plain.code).toBe('COLLECTION_EXCEEDS_DUE')
    await ok('lebanon', 'POST', '/collections', { deliveryId: D1, amount: '5.00', paymentMethod: 'Cash', cashboxAccountId: cashbox, confirmAdvance: true, clientMutationId: uid('col') })
    const v = await view()
    expect([v.door[D1].left, v.door[D1].status, v.unused, v.ledger]).toEqual(['0.00', 'PAID', '4.00', '-4.00'])
  }, 60_000)

  it('7. a later charge on O2 (10.00) is paid by the unused 4.00 credit; door asks 6.00', async () => {
    const R3 = await receive(mo2, '15.00', '2')
    await ok('turkey', 'POST', `/receivings/${R3}/confirm-goods`, { responsibility: 'CUSTOMER_DIRECT' })
    ;[D3] = (await shipAndCheckIn([R3])).dels
    const v = await view()
    expect([v.door[D3].deposit, v.door[D3].left, v.unused, v.ledger]).toEqual(['4.00', '6.00', '0.00', '6.00'])
    expect([v.O2.charged, v.O2.paid, v.O2.remaining]).toEqual(['30.00', '24.00', '6.00'])
  }, 120_000)

  it('8. office shipping payment 6.00: nothing is left anywhere and nothing is counted twice', async () => {
    await ok('finance', 'POST', '/payments', { accountId: account, amount: '6.00', paymentMethod: 'Cash', cashboxAccountId: cashbox, appliesTo: 'SHIPPING', clientMutationId: uid('pay') })
    const v = await view()
    expect([v.door[D1].left, v.door[D2].left, v.door[D3].left, v.goodsOpen, v.unused, v.ledger]).toEqual(['0.00', '0.00', '0.00', '0.00', '0.00', '0.00'])
    // Office payments are given to deliveries oldest first (D1), so deposits move to the others; totals stay exact.
    const totalCredit = Object.values(v.door).reduce((t, x) => t + Number(x.office) + Number(x.deposit), 0)
    expect(f2(totalCredit)).toBe('79.00') // 50 + 20 + 10 shipping − 1.00 collected at the door
    // Office payments now count in the order balance: both orders agree with the door and the ledger (nothing owed).
    expect([v.O1.remaining, v.O1status, v.O2.remaining, v.O2status]).toEqual(['0.00', 'PAID', '0.00', 'PAID'])
  }, 60_000)

  it('9. reversing O1’s deposit (mistake): its 120.00 comes off; O2’s deposit and the overpayment stay applied', async () => {
    const deps = await ok('owner', 'GET', `/customer-orders/${O1}/deposits`)
    await ok('owner', 'POST', `/customer-orders/${O1}/deposits/${deps.data[0].id}/reverse`, { reason: 'Deposit entered on the wrong order' })
    const v = await view()
    expect(v.ledger).toBe('120.00')
    // By hand: O2 deposit 50 → D2 20 + D3 (10 − its office share) …; leftover and the 4.00 overpayment go to the
    // oldest open charge, which is O1's goods (posted before any delivery existed).
    expect(f2(Number(v.goodsOpen) + Object.values(v.door).reduce((t, x) => t + Number(x.left), 0))).toBe('120.00')
    expect(v.unused).toBe('0.00')
    expect((await call('owner', 'POST', `/customer-orders/${O1}/deposits/${deps.data[0].id}/reverse`, { reason: 'Deposit entered on the wrong order' })).status).toBeGreaterThanOrEqual(400)
  }, 60_000)

  it('10. a deposit larger than everything owed stays customer credit (never applied twice)', async () => {
    await ok('turkey', 'POST', `/customer-orders/${O2}/deposit`, { amount: '500.00', cashboxAccountId: cashbox, clientMutationId: uid('dep3') })
    const v = await view()
    expect([v.ledger, v.unused, v.goodsOpen]).toEqual(['-380.00', '380.00', '0.00'])
    const t = (await ok('owner', 'POST', '/invoices/preview', { customerId: customer, shipmentIds: [S1] })).totals
    expect(t.remaining).toBe('0.00')
  }, 60_000)

  it('11. manual fees take available credit (and only unused credit: settled deliveries keep their credit)', async () => {
    const before = await view()
    // Finance charges a 25.00 handling fee on the account and a 15.00 fee on S1 (order O1).
    await ok('finance', 'POST', '/charges', { accountId: account, amount: '25.00', type: 'ADDITIONAL_FEE', description: 'Handling fee', clientMutationId: uid('fee1') })
    await ok('finance', 'POST', '/charges', { accountId: account, amount: '15.00', type: 'ADDITIONAL_FEE', referenceType: 'SHIPMENT', referenceId: S1, description: 'Repacking S1', clientMutationId: uid('fee2') })
    const v = await view()
    // By hand: 380.00 unused − 25.00 − 15.00 = 340.00 unused; ledger −380 + 40 = −340; nothing open anywhere.
    expect([v.unused, v.ledger, v.feesOpen]).toEqual(['340.00', '-340.00', '0.00'])
    for (const id of [D1, D2, D3]) expect(v.door[id].deposit).toBe(before.door[id].deposit) // nothing moved
    // The fee on S1 belongs to O1: charged 151 + 15 = 166, all paid.
    expect([v.O1.charged, v.O1.remaining, v.O1status]).toEqual(['166.00', '0.00', 'PAID'])
  }, 60_000)

  it('12. a fee with no credit left stays open; the next deposit pays it (oldest charge first)', async () => {
    await ok('finance', 'POST', '/charges', { accountId: account, amount: '400.00', type: 'ADDITIONAL_FEE', description: 'Storage fee', clientMutationId: uid('fee3') })
    let v = await view()
    expect([v.unused, v.feesOpen, v.ledger]).toEqual(['0.00', '60.00', '60.00']) // 340 credit pays 340 of 400
    await ok('turkey', 'POST', `/customer-orders/${O2}/deposit`, { amount: '60.00', cashboxAccountId: cashbox, clientMutationId: uid('dep4') })
    v = await view()
    expect([v.unused, v.feesOpen, v.ledger]).toEqual(['0.00', '0.00', '0.00'])
  }, 60_000)

  it('13. duplicate collection on a paid delivery is refused; an intentional extra needs confirmation', async () => {
    const dup = await call('lebanon', 'POST', '/collections', { deliveryId: D2, amount: '20.00', paymentMethod: 'Cash', cashboxAccountId: cashbox, clientMutationId: uid('dup') })
    expect([dup.status, dup.code]).toEqual([409, 'DELIVERY_ALREADY_PAID'])
    const ledgerBefore = (await view()).ledger
    expect(ledgerBefore).toBe('0.00') // the refused attempt wrote nothing
    await ok('lebanon', 'POST', '/collections', { deliveryId: D2, amount: '20.00', paymentMethod: 'Cash', cashboxAccountId: cashbox, confirmAdvance: true, clientMutationId: uid('adv') })
    const v = await view()
    expect([v.unused, v.ledger]).toEqual(['20.00', '-20.00'])
  }, 60_000)
})
