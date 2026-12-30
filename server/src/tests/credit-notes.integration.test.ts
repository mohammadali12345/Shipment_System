/**
 * Shipping credit notes (owner decisions, 25 Nov 2026 — docs/acceptance-audit/CREDIT_NOTE_PROPOSAL.md).
 * Every expected figure is worked out by hand in the comments. After every step two invariants are checked against the
 * ledger table: (1) credit in force = credit applied + unused (nothing applied twice), (2) the customer's ledger balance
 * = what is still open on deliveries (open and cancelled/returned) and goods − unused credit. Isolated test database.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { PrismaClient } from '@prisma/client'
import type { FastifyInstance } from 'fastify'
import { buildApp } from '../app.js'
import { TEST_PASSWORD } from './testPassword.js'
import { allocateCustomerCredit, leftAtDoor } from '../services/customer/customerCredit.js'

const runIntegration = process.env.RUN_DB_INTEGRATION === '1'
const prisma = new PrismaClient()
const TAG = `CN-${Date.now()}`
let seq = 0
const uid = (l: string) => `${TAG}-${l}-${++seq}`
const f2 = (n: number) => n.toFixed(2)

describe.skipIf(!runIntegration)('Shipping credit notes (isolated database)', () => {
  let app: FastifyInstance
  const tok: Record<string, string> = {}
  const call = async (role: string, method: 'GET' | 'POST' | 'PATCH', url: string, payload?: unknown) => {
    const res = await app.inject({ method, url: `/api${url}`, payload: payload as never, headers: { authorization: `Bearer ${tok[role]}` } })
    let body: Record<string, any> = {} // eslint-disable-line @typescript-eslint/no-explicit-any
    try { body = JSON.parse(res.body) } catch { /* pdf or empty */ }
    return { status: res.statusCode, body, code: body?.error?.code as string | undefined, raw: res.rawPayload }
  }
  const ok = async (role: string, method: 'GET' | 'POST' | 'PATCH', url: string, payload?: unknown) => {
    const r = await call(role, method, url, payload)
    if (r.status >= 300) throw new Error(`${role} ${method} ${url} -> ${r.status} ${JSON.stringify(r.body).slice(0, 300)}`)
    return r.body
  }

  let usd = ''; let goodsType = ''; let cashbox = ''; let merchant = ''; let customer = ''; let account = ''; let driver = ''
  const S: Record<string, { ship: string; del: string }> = {}

  const view = async () => {
    const credit = await allocateCustomerCredit(prisma, [customer])
    const dels = await prisma.delivery.findMany({ where: { customerId: customer } })
    let openSum = 0
    const door: Record<string, { left: string; credited: string; status: string; payment: string }> = {}
    for (const dl of dels) {
      const c = credit.byDelivery.get(dl.id)
      const closed = ['CANCELLED', 'RETURNED'].includes(dl.deliveryStatus)
      const left = closed
        ? Math.max(0, Number(dl.amountDue) - Number(dl.amountCollected) - Number(c?.credited ?? 0) - Number(credit.closedSettled.get(dl.id) ?? 0))
        : Number(leftAtDoor(dl, c))
      openSum += left
      const key = Object.keys(S).find((k) => S[k].del === dl.id) ?? dl.id
      door[key] = { left: f2(left), credited: f2(Number(c?.credited ?? 0)), status: dl.deliveryStatus, payment: dl.paymentStatus }
    }
    const unused = Number(credit.unused.get(`${customer}|${usd}`) ?? 0)
    const ledger = (await prisma.ledgerEntry.findMany({ where: { accountId: account } })).reduce((t, e) => t + Number(e.debit) - Number(e.credit), 0)
    // Invariant 2
    expect(f2(ledger)).toBe(f2(openSum - unused))
    // Invariant 1
    const advances = (await prisma.ledgerEntry.findMany({ where: { accountId: account, type: 'ADVANCE', reversalId: null, reversesEntryId: null } })).reduce((t, e) => t + Number(e.credit), 0)
    const inForce = advances + Number(credit.officeLeftover.get(`${customer}|${usd}`) ?? 0) + Number(credit.creditNoteExcess.get(`${customer}|${usd}`) ?? 0)
    const applied = [...credit.byDelivery.values()].reduce((t, x) => t + Number(x.deposit), 0) + [...credit.closedSettled.values()].reduce((t, x) => t + Number(x), 0)
    expect(f2(applied + unused)).toBe(f2(inForce))
    return { door, unused: f2(unused), ledger: f2(ledger) }
  }
  /** D4–D7 share a check-in time; the oldest is the lowest delivery number. */
  const oldestOpen = async () => {
    const rows = await prisma.delivery.findMany({ where: { id: { in: ['D4', 'D5', 'D6', 'D7'].map((k) => S[k].del) } }, orderBy: [{ createdAt: 'asc' }, { deliveryNumber: 'asc' }] })
    return Object.keys(S).find((k) => S[k].del === rows[0].id)!
  }
  const cash = async () => (await prisma.ledgerEntry.findMany({ where: { accountId: cashbox } })).reduce((t, e) => t + Number(e.debit) - Number(e.credit), 0)
  const status = (k: string, st: string, extra: Record<string, unknown> = {}) => ok('lebanon', 'PATCH', `/deliveries/${S[k].del}/status`, { status: st, ...extra })
  const cn = (role: string, k: string, amount: string, reason = 'Parcel cancelled before dispatch', extra: Record<string, unknown> = {}) =>
    call(role, 'POST', `/shipments/${S[k].ship}/credit-notes`, { amount, reason, ...extra })

  beforeAll(async () => {
    app = await buildApp()
    for (const role of ['owner', 'admin', 'turkey', 'lebanon', 'finance']) {
      const res = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: `${role}@dev.shiperp.local`, password: TEST_PASSWORD } })
      tok[role] = (JSON.parse(res.body) as { token: string }).token
    }
    usd = (await prisma.currency.findUniqueOrThrow({ where: { code: 'USD' } })).id
    goodsType = (await prisma.goodsType.findFirstOrThrow({ where: { active: true } })).id
    cashbox = (await prisma.account.findFirstOrThrow({ where: { type: 'INTERNAL', currencyId: usd, label: { contains: 'Lebanon', mode: 'insensitive' } }, orderBy: { createdAt: 'asc' } })).id
    merchant = (await prisma.merchant.create({ data: { code: uid('M').slice(-20), name: uid('merchant') } })).id
    driver = (await prisma.driver.create({ data: { code: uid('D').slice(-20), name: uid('driver'), phone: '+96171000003', defaultDeliveryEarning: '3.00' } })).id
    customer = (await ok('turkey', 'POST', '/customers', { name: uid('cust'), phone: '+96170400001', seaShippingRatePerKg: '5.00' })).id
    account = (await prisma.account.findFirstOrThrow({ where: { customerId: customer } })).id
    // Seven parcels, one load: by hand 10 kg × 5.00 = 50.00, except D2 8 kg = 40.00.
    const weights: Record<string, string> = { D1: '10', D2: '8', D3: '10', D4: '10', D5: '10', D6: '10', D7: '10' }
    const ships: string[] = []
    for (const k of Object.keys(weights)) {
      const r = (await ok('turkey', 'POST', '/receivings', { customerId: customer, merchantId: merchant, goodsTypeId: goodsType, parcels: 1, pieces: 1, weightKg: weights[k], goodsInvoiceValue: '10.00', goodsCurrencyId: usd, clientMutationId: uid('r') })).id
      await ok('turkey', 'POST', `/receivings/${r}/confirm-goods`, { responsibility: 'CUSTOMER_DIRECT' })
      const s = (await ok('turkey', 'POST', `/receivings/${r}/create-shipment`, { method: 'SEA', shippingCurrencyId: usd, clientMutationId: uid('s') })).id
      ships.push(s); S[k] = { ship: s, del: '' }
    }
    const load = (await ok('turkey', 'POST', '/loads', { method: 'SEA', origin: 'Mersin', destination: 'Beirut', clientMutationId: uid('l') })).id
    await prisma.load.update({ where: { id: load }, data: { depotHandoverRequired: false } }) // a pre-4-Dec-2026 load: no mandatory depot handover (rule tested in operations-workflow)
    await ok('turkey', 'POST', '/shipments/assign-load', { shipmentIds: ships, loadId: load })
    await ok('turkey', 'PATCH', `/loads/${load}/status`, { status: 'ON_THE_WAY' })
    await ok('lebanon', 'POST', `/loads/${load}/process-arrival`, { clientMutationId: uid('a') })
    await ok('lebanon', 'PATCH', `/loads/${load}/status`, { status: 'UNLOADING' })
    await ok('lebanon', 'PATCH', `/loads/${load}/status`, { status: 'READY_FOR_DELIVERY' })
    for (const k of Object.keys(S)) S[k].del = (await prisma.delivery.findFirstOrThrow({ where: { shipmentId: S[k].ship } })).id
  }, 180_000)
  afterAll(async () => { await app?.close(); await prisma.$disconnect() })

  it('0. starting point: 6 × 50.00 + 40.00 = 340.00 owed', async () => {
    expect((await view()).ledger).toBe('340.00')
  }, 60_000)

  it('1. unpaid cancelled parcel: only Admin/Owner, with a reason, never above the charge, full credit once', async () => {
    await status('D1', 'CANCELLED', { reason: 'Customer cancelled' })
    expect((await cn('finance', 'D1', '50.00')).status).toBe(403)
    expect((await cn('turkey', 'D1', '50.00')).status).toBe(403)
    expect((await cn('owner', 'D1', '50.00', 'no')).code).toBe('REASON_REQUIRED')
    expect((await cn('owner', 'D1', '50.01')).code).toBe('CREDIT_EXCEEDS_CHARGE')
    const cashBefore = await cash()
    const key = uid('cn1')
    const first = await call('owner', 'POST', `/shipments/${S.D1.ship}/credit-notes`, { amount: '50.00', reason: 'Parcel cancelled before dispatch', clientMutationId: key })
    expect(first.status).toBe(200)
    expect(first.body.number).toMatch(/^CN-\d+/)
    const replay = await call('owner', 'POST', `/shipments/${S.D1.ship}/credit-notes`, { amount: '50.00', reason: 'Parcel cancelled before dispatch', clientMutationId: key })
    expect(replay.body.id).toBe(first.body.id) // idempotent
    expect((await cn('admin', 'D1', '0.01')).code).toBe('CREDIT_EXCEEDS_CHARGE') // already fully credited
    expect(f2(await cash())).toBe(f2(cashBefore)) // no cashbox movement
    const v = await view()
    expect([v.ledger, v.door.D1.left, v.door.D1.credited]).toEqual(['290.00', '0.00', '50.00'])
    const audit = await prisma.auditLog.findFirst({ where: { entityType: 'CreditNote', entityId: first.body.id } })
    expect((audit?.afterJson as { reason: string; category: string }).category).toBe('CANCELLED')
  }, 60_000)

  it('2. returned parcel, partial credit (keeping a 15.00 return fee), then the rest; limit enforced', async () => {
    const driverId = driver
    await ok('lebanon', 'POST', `/deliveries/${S.D2.del}/assign-driver`, { driverId })
    await status('D2', 'OUT_FOR_DELIVERY')
    await status('D2', 'RETURNED', { reason: 'Refused by the customer' })
    expect((await cn('owner', 'D2', '25.00', 'Returned, return fee 15.00 kept')).status).toBe(200)
    expect((await cn('owner', 'D2', '15.01', 'More than is left')).code).toBe('CREDIT_EXCEEDS_CHARGE') // 40 − 25 = 15 left
    const v = await view()
    expect([v.ledger, v.door.D2.left]).toEqual(['265.00', '15.00'])
  }, 60_000)

  it('3. partly paid at the door, then returned: credit settles what is owed; the extra becomes customer credit', async () => {
    await ok('lebanon', 'POST', `/deliveries/${S.D3.del}/assign-driver`, { driverId: driver })
    await status('D3', 'OUT_FOR_DELIVERY')
    await ok('lebanon', 'POST', '/collections', { deliveryId: S.D3.del, amount: '20.00', paymentMethod: 'Cash', cashboxAccountId: cashbox, clientMutationId: uid('col3') })
    await status('D3', 'RETURNED', { reason: 'Wrong item, returned' })
    // By hand: charged 50, paid 20 → owed 30. A full credit of 50 settles 30 and gives 20 back as customer credit.
    expect((await cn('owner', 'D3', '50.00', 'Wrong item sent by the merchant')).status).toBe(200)
    const v = await view()
    expect([v.door.D3.left, v.door.D3.credited]).toEqual(['0.00', '30.00'])
    // The 20.00 extra is customer credit. Credit never pays a cancelled / returned charge (rule R2), so D2's 15.00 return
    // fee stays owed and the credit goes to the oldest open delivery. D4–D7 were made in one check-in, so the oldest is
    // the one with the lowest delivery number: 50 − 20 = 30 left there, the others untouched (200 − 20 = 180 open).
    const firstOpen = await oldestOpen()
    expect([v.door.D2.left, v.door[firstOpen].left]).toEqual(['15.00', '30.00'])
    expect(f2(['D4', 'D5', 'D6', 'D7'].reduce((t, k) => t + Number(v.door[k].left), 0))).toBe('180.00')
    expect(v.ledger).toBe('195.00') // 265 − 20 collected − 50 credited
  }, 60_000)

  it('4. fully paid at the office, then cancelled: credit note returns the money as customer credit (no cash refund)', async () => {
    await ok('finance', 'POST', '/payments', { accountId: account, amount: '45.00', paymentMethod: 'Cash', cashboxAccountId: cashbox, appliesTo: 'SHIPPING', clientMutationId: uid('pay4') })
    let v = await view()
    // Office payments go first, oldest delivery first; the 20.00 credit then covers the oldest charge left: 180 − 45 = 135.
    expect(f2(['D4', 'D5', 'D6', 'D7'].reduce((t, k) => t + Number(v.door[k].left), 0))).toBe('135.00')
    await status('D4', 'CANCELLED', { reason: 'Customer no longer wants it' })
    const cashBefore = await cash()
    expect((await cn('admin', 'D4', '50.00', 'Cancelled after payment')).status).toBe(200)
    expect(f2(await cash())).toBe(f2(cashBefore)) // nothing paid out
    v = await view()
    expect(v.ledger).toBe('100.00') // 195 − 45 office − 50 credited
    // The 50 that had paid D4 (5 credit + 45 office) now pays the next open charges (D5, D6, D7 remain).
    expect(Number(v.unused)).toBe(0)
  }, 60_000)

  it('5. exceptional credit on a delivered, fully paid parcel: needs the exception flag; extra becomes credit', async () => {
    await ok('lebanon', 'POST', `/deliveries/${S.D5.del}/assign-driver`, { driverId: driver }).catch(() => undefined)
    await status('D5', 'OUT_FOR_DELIVERY')
    const left5 = (await view()).door.D5.left
    if (Number(left5) > 0) await ok('lebanon', 'POST', '/collections', { deliveryId: S.D5.del, amount: left5, paymentMethod: 'Cash', cashboxAccountId: cashbox, clientMutationId: uid('col5') })
    await status('D5', 'DELIVERED')
    expect((await cn('owner', 'D5', '10.00', 'Late delivery, goodwill')).code).toBe('CREDIT_NOTE_EXCEPTION_REQUIRED')
    expect((await cn('owner', 'D5', '10.00', 'Late delivery, goodwill', { exceptional: true })).status).toBe(200)
    const v = await view()
    expect(v.door.D5.left).toBe('0.00')
  }, 60_000)

  it('6. exceptional credit on a delivered unpaid parcel lowers what is left at the door; collection cannot exceed it', async () => {
    // D4–D7 come from one check-in, so which of them is "oldest" varies between runs. The 50.00 freed in step 4 pays the
    // oldest open deliveries first, so D6 may already be fully paid. D6 and D7 are both untouched here: use the one that
    // still has money due as "D6" (step 7 only needs the other one still waiting for delivery).
    const pre = await view()
    if (Number(pre.door.D6.left) === 0 && Number(pre.door.D7.left) > 0) [S.D6, S.D7] = [S.D7, S.D6]
    await ok('lebanon', 'POST', `/deliveries/${S.D6.del}/assign-driver`, { driverId: driver }).catch(() => undefined)
    await status('D6', 'OUT_FOR_DELIVERY')
    await status('D6', 'DELIVERED')
    const before = Number((await view()).door.D6.left)
    expect((await cn('owner', 'D6', '20.00', 'Damaged box, agreed discount', { exceptional: true })).status).toBe(200)
    const after = Number((await view()).door.D6.left)
    expect(f2(before - after)).toBe('20.00')
    if (after > 0) {
      expect((await call('lebanon', 'POST', '/collections', { deliveryId: S.D6.del, amount: f2(after + 1), paymentMethod: 'Cash', cashboxAccountId: cashbox })).code).toBe('COLLECTION_EXCEEDS_DUE')
      await ok('lebanon', 'POST', '/collections', { deliveryId: S.D6.del, amount: f2(after), paymentMethod: 'Cash', cashboxAccountId: cashbox, clientMutationId: uid('col6') })
    }
    const v = await view()
    expect([v.door.D6.left, v.door.D6.payment]).toEqual(['0.00', 'PAID'])
  }, 60_000)

  it('7. a parcel still in delivery cannot be credited; two simultaneous credits never exceed the charge', async () => {
    expect((await cn('owner', 'D7', '10.00')).code).toBe('CREDIT_NOTE_NOT_ALLOWED')
    await status('D7', 'CANCELLED', { reason: 'Customer cancelled' })
    const [a, b] = await Promise.all([cn('owner', 'D7', '30.00', 'First clerk credit'), cn('admin', 'D7', '30.00', 'Second clerk credit')])
    expect([a.status, b.status].sort()).toEqual([200, 422])
    const total = (await ok('owner', 'GET', `/shipments/${S.D7.ship}/credit-notes`)).data.filter((x: { reversed: boolean }) => !x.reversed).reduce((t: number, x: { amount: string }) => t + Number(x.amount), 0)
    expect(f2(total)).toBe('30.00')
    await view()
  }, 60_000)

  it('8. reversal (mistake): Admin/Owner with reason; the charge is owed again; cannot be reversed twice', async () => {
    const list = (await ok('owner', 'GET', `/shipments/${S.D2.ship}/credit-notes`)).data
    const id = list[0].id
    const before = Number((await view()).ledger)
    expect((await call('finance', 'POST', `/shipments/${S.D2.ship}/credit-notes/${id}/reverse`, { reason: 'Entered by mistake' })).status).toBe(403)
    expect((await call('owner', 'POST', `/shipments/${S.D2.ship}/credit-notes/${id}/reverse`, { reason: 'no' })).code).toBe('REASON_REQUIRED')
    await ok('owner', 'POST', `/shipments/${S.D2.ship}/credit-notes/${id}/reverse`, { reason: 'Entered on the wrong parcel' })
    expect((await call('owner', 'POST', `/shipments/${S.D2.ship}/credit-notes/${id}/reverse`, { reason: 'Entered on the wrong parcel' })).status).toBe(409)
    const after = await view()
    expect(f2(Number(after.ledger) - before)).toBe('25.00')
    const shown = (await ok('owner', 'GET', `/shipments/${S.D2.ship}/credit-notes`)).data[0]
    expect([shown.reversed, shown.reversal.reason]).toEqual([true, 'Entered on the wrong parcel'])
    // A new, correct credit can be issued after the reversal (the limit counts only credits in force).
    expect((await cn('owner', 'D2', '25.00', 'Returned, return fee 15.00 kept')).status).toBe(200)
  }, 60_000)

  it('9. invoices: an issued invoice never changes; the credit note links to it; a new invoice shows the credit', async () => {
    const inv = await ok('owner', 'POST', '/invoices', { customerId: customer, shipmentIds: [S.D7.ship], clientMutationId: uid('inv') })
    const snapshotBefore = JSON.stringify((await prisma.invoice.findUniqueOrThrow({ where: { id: inv.id } })).snapshot)
    // A further credit on D7 (20.00 left after step 7) links to that invoice.
    const note = await cn('owner', 'D7', '20.00', 'Rest of the cancelled parcel')
    expect([note.status, note.body.invoiceNumber]).toEqual([200, inv.invoiceNumber])
    expect(JSON.stringify((await prisma.invoice.findUniqueOrThrow({ where: { id: inv.id } })).snapshot)).toBe(snapshotBefore)
    const preview = (await ok('owner', 'POST', '/invoices/preview', { customerId: customer, shipmentIds: [S.D1.ship] })).totals
    expect([preview.creditNotes, preview.remaining]).toEqual(['50.00', '0.00'])
    const pdf = await call('owner', 'GET', `/documents/credit-notes/${note.body.id}/pdf`)
    expect([pdf.status, Buffer.from(pdf.raw).subarray(0, 4).toString()]).toEqual([200, '%PDF'])
    await view()
  }, 60_000)

  it('10. drivers: no automatic compensation for returned parcels; Admin/Owner exception once, with reason', async () => {
    const earnings = async () => (await prisma.ledgerEntry.findMany({ where: { account: { driverId: driver, purpose: 'DRIVER_EARNINGS' } } })).reduce((t, e) => t + Number(e.credit) - Number(e.debit), 0)
    const before = await earnings()
    // D2 and D3 were returned: no earning was posted for them.
    expect((await prisma.delivery.findUniqueOrThrow({ where: { id: S.D3.del } })).driverEarningExpenseId).toBeNull()
    expect((await call('finance', 'POST', `/deliveries/${S.D3.del}/driver-compensation`, { amount: '2.50', reason: 'Drove to the customer twice' })).status).toBe(403)
    await ok('owner', 'POST', `/deliveries/${S.D3.del}/driver-compensation`, { amount: '2.50', reason: 'Drove to the customer twice' })
    expect((await call('admin', 'POST', `/deliveries/${S.D3.del}/driver-compensation`, { amount: '2.50', reason: 'Drove to the customer twice' })).code).toBe('ALREADY_COMPENSATED')
    expect((await call('owner', 'POST', `/deliveries/${S.D5.del}/driver-compensation`, { amount: '2.50', reason: 'Not a returned parcel' })).code).toBe('COMPENSATION_NOT_ALLOWED')
    expect(f2(await earnings() - before)).toBe('2.50')
  }, 60_000)

  it('11. statement agrees with the ledger and shows the credit notes', async () => {
    const { getCustomerStatementData } = await import('../services/export/exportService.js')
    const { sections } = await getCustomerStatementData(prisma, customer, {})
    const v = await view()
    expect(sections[0].closingBalance).toBe(v.ledger)
    expect((sections[0].entries as Array<{ type: string }>).filter((e) => e.type === 'ADJUSTMENT').length).toBeGreaterThanOrEqual(7)
  }, 60_000)
})
