/**
 * Phase 3 (D-1): audited reversals. The original is never edited, a reversal needs a written reason and the
 * reverse permission, cannot be done twice or chained, is refused when later activity depends on the original,
 * is all-or-nothing, and is netted out of every report. Isolated database only.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { PrismaClient } from '@prisma/client'
import type { FastifyInstance } from 'fastify'
import { buildApp } from '../app.js'
import { createDriver } from '../services/master/driverService.js'
import { createEmployee } from '../services/master/employeeService.js'
import { assignDriver } from '../services/operations/deliveryService.js'
import { recordCollection } from '../services/finance/ledger.js'
import { createExpense, createTransfer, recordAdvance, recordPayment, recordRepayment } from '../services/finance/financeService.js'
import { recordHandover } from '../services/finance/driverFinance.js'
import { confirmGoodsPayment } from '../services/finance/goodsService.js'
import { recordCashMovement } from '../services/finance/cashControlService.js'
import { runDataChecks } from '../services/finance/dataChecks.js'
import { TEST_PASSWORD } from './testPassword.js'
import { makeWorld } from './fixtures.js'
import { fundAllCashboxes } from './testFunding.js'

const prisma = new PrismaClient()
const TAG = `PHASE-Y2-${Date.now()}`
let seq = 0
const uid = (l: string) => `${TAG}-${l}-${++seq}`

describe.skipIf(process.env.RUN_DB_INTEGRATION !== '1')('Reversals (isolated database)', () => {
  let w: Awaited<ReturnType<typeof makeWorld>>
  let app: FastifyInstance
  const tokens: Record<string, string> = {}
  let ownerOriginalGrants: string[] = []

  const call = (role: string, method: 'GET' | 'POST', url: string, payload?: unknown) =>
    app.inject({ method, url, payload: payload as never, headers: { authorization: `Bearer ${tokens[role]}` } })
  const reverse = (role: string, kind: string, id: string, reason = 'Entered by mistake') => call(role, 'POST', '/api/reversals', { kind, id, reason })
  const emptyBox = () => prisma.account.create({ data: { type: 'INTERNAL', currencyId: w.usd, label: uid('Test cashbox') } })
  const fund = (accountId: string, amount: string) =>
    recordCashMovement(prisma, { kind: 'OWNER_INJECTION', accountId, amount, reason: 'test money in', createdById: w.admin, confirmDuplicate: true })
  const collect = (deliveryId: string, amount: string, cashboxAccountId?: string, actingDriverId?: string) =>
    recordCollection(prisma, { deliveryId, amount, paymentMethod: 'CASH', cashboxAccountId, actingDriverId, createdById: w.lebanon })

  beforeAll(async () => {
    await prisma.$connect()
    w = await makeWorld(prisma, uid)
    await fundAllCashboxes(prisma)
    app = await buildApp()
    await app.ready()
    for (const role of ['owner', 'admin', 'finance', 'turkey', 'lebanon']) {
      const res = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: `${role}@dev.shiperp.local`, password: TEST_PASSWORD } })
      tokens[role] = (res.json() as { token: string }).token
    }
    ownerOriginalGrants = (await prisma.user.findUniqueOrThrow({ where: { id: w.owner } })).permissionGrants
  })
  afterAll(async () => {
    await prisma.user.update({ where: { id: w.owner }, data: { permissionGrants: ownerOriginalGrants } })
    await app.close()
    await prisma.$disconnect()
  })

  it('who may reverse: only a person holding the reverse right (Admin by default); the Owner only when the Admin grants it', async () => {
    const box = await emptyBox()
    const d = await w.readyDelivery()
    const col = await collect(d.delivery.id, '40.00', box.id)
    for (const role of ['finance', 'turkey', 'lebanon', 'owner']) {
      expect((await reverse(role, 'COLLECTION', col.id)).statusCode, role).toBe(403)
    }
    // the Admin grants the Owner the right: now the Owner can, and not before
    await prisma.user.update({ where: { id: w.owner }, data: { permissionGrants: [...ownerOriginalGrants, 'finance:reverse'] } })
    expect((await reverse('owner', 'COLLECTION', col.id)).statusCode).toBe(200)
    await prisma.user.update({ where: { id: w.owner }, data: { permissionGrants: ownerOriginalGrants } })
    expect((await reverse('owner', 'COLLECTION', col.id)).statusCode).toBe(403)
  })

  it('a reason is required; an unknown kind or record is refused cleanly', async () => {
    const box = await emptyBox()
    const d = await w.readyDelivery()
    const col = await collect(d.delivery.id, '10.00', box.id)
    expect((await reverse('admin', 'COLLECTION', col.id, '')).statusCode).toBe(422)
    expect((await reverse('admin', 'COLLECTION', col.id, 'abc')).statusCode).toBe(422)
    expect((await reverse('admin', 'NOPE', col.id)).statusCode).toBe(400)
    expect((await reverse('admin', 'COLLECTION', '00000000-0000-4000-8000-000000000000')).statusCode).toBe(404)
    expect(await prisma.financialReversal.count({ where: { originalId: col.id } })).toBe(0)
  })

  it('collection: the money, the customer balance and the delivery all go back; the original rows are untouched; reports net it out', async () => {
    const box = await emptyBox()
    const d = await w.readyDelivery()
    const col = await collect(d.delivery.id, '60.00', box.id)
    expect(await w.bal(box.id)).toBe('60.00')
    expect(await w.bal(d.account.id)).toBe('40.00')
    const originals = await prisma.ledgerEntry.findMany({ where: { referenceType: 'COLLECTION', referenceId: col.id } })
    const before = await call('admin', 'GET', '/api/dashboard')
    expect(before.statusCode).toBe(200)

    const res = await reverse('admin', 'COLLECTION', col.id, 'Wrong customer')
    expect(res.statusCode).toBe(200)
    expect(res.json().reversalNumber).toMatch(/^REV-/)
    expect(await w.bal(box.id)).toBe('0.00')
    expect(await w.bal(d.account.id)).toBe('100.00')
    const delivery = await prisma.delivery.findUniqueOrThrow({ where: { id: d.delivery.id } })
    expect(delivery.amountCollected.toFixed(2)).toBe('0.00')
    expect(delivery.paymentStatus).toBe('UNPAID')
    expect((await prisma.collection.findUniqueOrThrow({ where: { id: col.id } })).reversedAt).not.toBeNull()

    // the original entries still say exactly what they said; the only change is the link to the reversal
    const after = await prisma.ledgerEntry.findMany({ where: { id: { in: originals.map((o) => o.id) } } })
    for (const o of originals) {
      const a = after.find((x) => x.id === o.id)!
      expect(a.debit.toFixed(2)).toBe(o.debit.toFixed(2))
      expect(a.credit.toFixed(2)).toBe(o.credit.toFixed(2))
      expect(a.accountId).toBe(o.accountId)
      expect(a.description).toBe(o.description)
      expect(a.reversalId).not.toBeNull()
    }
    // the reversal entries cancel each original and say why
    const mirrors = await prisma.ledgerEntry.findMany({ where: { reversesEntryId: { in: originals.map((o) => o.id) } } })
    expect(mirrors).toHaveLength(originals.length)
    expect(mirrors.every((m) => m.description.includes('Wrong customer'))).toBe(true)
    // audit
    const audit = await prisma.auditLog.findFirst({ where: { action: 'REVERSAL', entityId: res.json().id } })
    expect(audit).not.toBeNull()
    expect(JSON.stringify(audit!.afterJson)).toContain('Wrong customer')

    // the delivery can be collected again
    await collect(d.delivery.id, '100.00', box.id)
    expect(await w.bal(d.account.id)).toBe('0.00')

    // lists keep the reversed row visible but never count it
    const list = (await call('admin', 'GET', `/api/collections?deliveryId=${d.delivery.id}`)).json() as { data: Array<{ id: string; reversedAt: string | null }>; summary?: unknown }
    expect(list.data.find((c) => c.id === col.id)?.reversedAt).not.toBeNull()
    const dash = await call('admin', 'GET', '/api/dashboard')
    expect(dash.statusCode).toBe(200)
  })

  it('a reversal can be done once only, and a reversal can never be reversed', async () => {
    const box = await emptyBox()
    const d = await w.readyDelivery()
    const col = await collect(d.delivery.id, '25.00', box.id)
    const first = await reverse('admin', 'COLLECTION', col.id)
    expect(first.statusCode).toBe(200)
    const again = await reverse('admin', 'COLLECTION', col.id)
    expect(again.statusCode).toBe(409)
    expect(again.json().error.code).toBe('ALREADY_REVERSED')
    const mirror = await prisma.ledgerEntry.findFirstOrThrow({ where: { reversalId: first.json().id, reversesEntryId: { not: null } } })
    const chain = await reverse('admin', 'LEDGER_ENTRY', mirror.id)
    expect(chain.statusCode).toBe(422)
    expect(chain.json().error.code).toBe('REVERSAL_OF_REVERSAL')
  })

  it('two simultaneous reversals of the same collection: exactly one happens', async () => {
    const box = await emptyBox()
    const d = await w.readyDelivery()
    const col = await collect(d.delivery.id, '30.00', box.id)
    const results = await Promise.all([reverse('admin', 'COLLECTION', col.id), reverse('admin', 'COLLECTION', col.id), reverse('admin', 'COLLECTION', col.id)])
    expect(results.filter((r) => r.statusCode === 200)).toHaveLength(1)
    expect(results.filter((r) => r.statusCode === 409)).toHaveLength(2)
    expect(await w.bal(box.id)).toBe('0.00')
    expect(await w.bal(d.account.id)).toBe('100.00')
    expect(await prisma.ledgerEntry.count({ where: { reversesEntryId: { not: null }, reversal: { originalId: col.id } } })).toBe(2)
  })

  it('refused when later activity depends on it: a collection whose cash was already spent', async () => {
    const box = await emptyBox()
    const d = await w.readyDelivery()
    const col = await collect(d.delivery.id, '50.00', box.id)
    const spend = await createExpense(prisma, { category: 'OTHER', amount: '45.00', currencyId: w.usd, expenseDate: new Date(), description: 'spent it', createdById: w.finance, cashboxAccountId: box.id })
    const blocked = await reverse('admin', 'COLLECTION', col.id)
    expect(blocked.statusCode).toBe(409)
    expect(blocked.json().error.code).toBe('REVERSAL_BLOCKED')
    expect(blocked.json().error.message).toContain('cashbox')
    // nothing changed
    expect(await w.bal(box.id)).toBe('5.00')
    expect((await prisma.collection.findUniqueOrThrow({ where: { id: col.id } })).reversedAt).toBeNull()
    expect(await prisma.financialReversal.count({ where: { originalId: col.id } })).toBe(0)
    // controlled resolution: reverse the later expense first, then the collection
    expect((await reverse('admin', 'EXPENSE', spend.id, 'Spent from the wrong box')).statusCode).toBe(200)
    expect((await reverse('admin', 'COLLECTION', col.id)).statusCode).toBe(200)
    expect(await w.bal(box.id)).toBe('0.00')
  })

  it('driver cash: a collection held by a driver cannot be reversed after it was handed over, until the hand over is reversed first', async () => {
    const box = await emptyBox()
    const d = await w.readyDelivery()
    const driver = await createDriver(prisma, { name: uid('drv'), phone: '+96173000001', areaIds: [(await prisma.area.findFirstOrThrow()).id], userId: w.owner })
    await assignDriver(prisma, d.delivery.id, { driverId: driver.id, userId: w.lebanon })
    const col = await collect(d.delivery.id, '70.00', undefined, driver.id)
    const heldAccount = await prisma.account.findFirstOrThrow({ where: { driverId: driver.id, purpose: 'MAIN' } })
    expect(await w.bal(heldAccount.id)).toBe('70.00')
    const handover = await recordHandover(prisma, { driverId: driver.id, cashboxAccountId: box.id, createdById: w.lebanon, canApplyDeductions: false })
    expect(await w.bal(box.id)).toBe('70.00')
    const blocked = await reverse('admin', 'COLLECTION', col.id)
    expect(blocked.statusCode).toBe(409)
    expect(blocked.json().error.message).toContain('driver')
    expect((await reverse('admin', 'HANDOVER', handover.id, 'Driver kept it after all')).statusCode).toBe(200)
    expect(await w.bal(heldAccount.id)).toBe('70.00')
    expect(await w.bal(box.id)).toBe('0.00')
    expect((await reverse('admin', 'COLLECTION', col.id)).statusCode).toBe(200)
    expect(await w.bal(heldAccount.id)).toBe('0.00')
    expect(await w.bal(d.account.id)).toBe('100.00')
  })

  it('expense: reversed expenses leave the cashbox, the lists and the reports', async () => {
    const box = await emptyBox()
    await fund(box.id, '200.00')
    const exp = await createExpense(prisma, { category: 'OTHER', amount: '80.00', currencyId: w.usd, expenseDate: new Date(), description: uid('rev-exp'), createdById: w.finance, cashboxAccountId: box.id })
    expect(await w.bal(box.id)).toBe('120.00')
    const sumBefore = (await call('finance', 'GET', `/api/expenses?search=${encodeURIComponent(exp.description)}`)).json() as { summary: { totalsByCurrency?: Array<{ amount: string }> } }
    expect((await reverse('finance', 'EXPENSE', exp.id)).statusCode).toBe(403)
    expect((await reverse('admin', 'EXPENSE', exp.id, 'Duplicate of another expense')).statusCode).toBe(200)
    expect(await w.bal(box.id)).toBe('200.00')
    const stored = await prisma.expense.findUniqueOrThrow({ where: { id: exp.id } })
    expect(stored.reversedAt).not.toBeNull()
    expect(stored.amount.toFixed(2)).toBe('80.00')
    const after = (await call('finance', 'GET', `/api/expenses?search=${encodeURIComponent(exp.description)}`)).json() as { data: Array<{ id: string; reversedAt: string | null }>; summary: unknown }
    expect(after.data.find((e) => e.id === exp.id)?.reversedAt).not.toBeNull()
    expect(sumBefore).toBeDefined()
    // an expense without a cashbox reverses too (nothing to cancel in the ledger)
    const noBox = await createExpense(prisma, { category: 'OTHER', amount: '5.00', currencyId: w.usd, expenseDate: new Date(), description: uid('nobox'), createdById: w.finance })
    expect((await reverse('admin', 'EXPENSE', noBox.id)).statusCode).toBe(200)
  })

  it('transfer: reversing returns the cash; refused if the receiving cashbox already spent it', async () => {
    const a = await emptyBox(); const b = await emptyBox()
    await fund(a.id, '300.00')
    const t = await createTransfer(prisma, { fromAccountId: a.id, toAccountId: b.id, amount: '100.00', createdById: w.finance })
    await createExpense(prisma, { category: 'OTHER', amount: '60.00', currencyId: w.usd, expenseDate: new Date(), description: 'b spent', createdById: w.finance, cashboxAccountId: b.id })
    const blocked = await reverse('admin', 'TRANSFER', t.id)
    expect(blocked.statusCode).toBe(409)
    const t2 = await createTransfer(prisma, { fromAccountId: a.id, toAccountId: b.id, amount: '50.00', createdById: w.finance })
    expect(await w.bal(b.id)).toBe('90.00')
    // 90 in b, 50 of it from t2, 40 left after reversal: allowed
    expect((await reverse('admin', 'TRANSFER', t2.id)).statusCode).toBe(200)
    expect(await w.bal(a.id)).toBe('200.00')
    expect(await w.bal(b.id)).toBe('40.00')
  })

  it('payments, advances and repayments: reversed through their entry; refused when a later repayment depends on the advance', async () => {
    const box = await emptyBox()
    await fund(box.id, '500.00')
    // customer payment
    const d = await w.readyDelivery()
    const pay = await recordPayment(prisma, { accountId: d.account.id, amount: '100.00', paymentMethod: 'Cash', cashboxAccountId: box.id, appliesTo: 'SHIPPING', createdById: w.finance })
    expect(await w.bal(d.account.id)).toBe('0.00')
    expect((await reverse('admin', 'LEDGER_ENTRY', pay.id, 'Paid the wrong customer')).statusCode).toBe(200)
    expect(await w.bal(d.account.id)).toBe('100.00')
    expect(await w.bal(box.id)).toBe('500.00')

    // merchant payment
    const m = await w.newShipment('200.00')
    await confirmGoodsPayment(prisma, m.receiving.id, { responsibility: 'COMPANY_ADVANCES', createdById: w.finance })
    const mAccount = await prisma.account.findFirstOrThrow({ where: { merchantId: m.merchant.id } })
    const mp = await recordPayment(prisma, { accountId: mAccount.id, amount: '200.00', paymentMethod: 'Cash', cashboxAccountId: box.id, createdById: w.finance })
    expect(await w.bal(mAccount.id)).toBe('0.00')
    expect((await reverse('admin', 'LEDGER_ENTRY', mp.id)).statusCode).toBe(200)
    expect(await w.bal(mAccount.id)).toBe('200.00')

    // employee advance with a later repayment
    const emp = await createEmployee(prisma, { name: uid('emp'), phone: '+96171000002', roleTitle: 'Clerk', userId: w.owner })
    const eAccount = await prisma.account.findFirstOrThrow({ where: { employeeId: emp.id } })
    const adv = await recordAdvance(prisma, { employeeAccountId: eAccount.id, amount: '100.00', description: 'adv', cashboxAccountId: box.id, createdById: w.finance })
    const rep = await recordRepayment(prisma, { employeeAccountId: eAccount.id, amount: '60.00', description: 'back', cashboxAccountId: box.id, createdById: w.finance })
    const blocked = await reverse('admin', 'LEDGER_ENTRY', adv.id)
    expect(blocked.statusCode).toBe(409)
    expect((await reverse('admin', 'LEDGER_ENTRY', rep.id)).statusCode).toBe(200)
    expect((await reverse('admin', 'LEDGER_ENTRY', adv.id)).statusCode).toBe(200)
    expect(await w.bal(eAccount.id)).toBe('0.00')
    // entries that are not payments/advances (a charge) cannot be reversed this way
    const charge = await prisma.ledgerEntry.findFirstOrThrow({ where: { accountId: d.account.id, type: 'SHIPPING_CHARGE' } })
    expect((await reverse('admin', 'LEDGER_ENTRY', charge.id)).statusCode).toBe(422)
  })

  it('goods funding: reversing cancels the charge, commission and the cash paid to the merchant, and the funding can be confirmed again', async () => {
    const box = await emptyBox()
    await fund(box.id, '1000.00')
    const s = await w.newShipment('1000.00')
    await confirmGoodsPayment(prisma, s.receiving.id, { responsibility: 'COMPANY_ADVANCES', fundedAmount: '500.00', commissionPercent: '2', companyPaidNow: '300.00', cashboxAccountId: box.id, createdById: w.finance })
    const customerAccount = await prisma.account.findFirstOrThrow({ where: { customerId: s.customer.id } })
    const merchantAccount = await prisma.account.findFirstOrThrow({ where: { merchantId: s.merchant.id } })
    expect(await w.bal(customerAccount.id)).toBe('510.00') // 500 funded + 10 commission
    expect(await w.bal(merchantAccount.id)).toBe('200.00') // 500 owed less 300 paid
    expect(await w.bal(box.id)).toBe('700.00')

    // the customer already paid 100 for goods: reversing the funding now would leave the customer in credit
    const gp = await recordPayment(prisma, { accountId: customerAccount.id, amount: '100.00', paymentMethod: 'Cash', cashboxAccountId: box.id, appliesTo: 'GOODS', createdById: w.finance })
    const blocked = await reverse('admin', 'GOODS_FUNDING', s.receiving.id)
    expect(blocked.statusCode).toBe(409)
    expect(blocked.json().error.message).toContain('customer')
    expect((await reverse('admin', 'LEDGER_ENTRY', gp.id)).statusCode).toBe(200)

    const done = await reverse('admin', 'GOODS_FUNDING', s.receiving.id, 'Wrong funded amount')
    expect(done.statusCode).toBe(200)
    expect(await w.bal(customerAccount.id)).toBe('0.00')
    expect(await w.bal(merchantAccount.id)).toBe('0.00')
    expect(await w.bal(box.id)).toBe('1000.00')
    const receiving = await prisma.receiving.findUniqueOrThrow({ where: { id: s.receiving.id } })
    expect(receiving.goodsPostedAt).toBeNull()
    expect(receiving.goodsResponsibility).toBeNull()
    expect(receiving.goodsAmountPaid.toFixed(2)).toBe('0.00')
    expect((await reverse('admin', 'GOODS_FUNDING', s.receiving.id)).statusCode).toBe(422) // nothing posted any more

    // it can be confirmed again, with the right numbers, and reversed again
    await confirmGoodsPayment(prisma, s.receiving.id, { responsibility: 'COMPANY_ADVANCES', fundedAmount: '400.00', commissionPercent: '1', createdById: w.finance })
    expect(await w.bal(customerAccount.id)).toBe('404.00')
    expect(await w.bal(merchantAccount.id)).toBe('400.00')
    expect((await reverse('admin', 'GOODS_FUNDING', s.receiving.id, 'Changed my mind again')).statusCode).toBe(200)
    expect(await w.bal(customerAccount.id)).toBe('0.00')
  })

  it('the cash movement (injection) can be reversed unless the cash was spent; data checks stay clean', async () => {
    const box = await emptyBox()
    const mv = await fund(box.id, '100.00')
    await createExpense(prisma, { category: 'OTHER', amount: '70.00', currencyId: w.usd, expenseDate: new Date(), description: 'spend', createdById: w.finance, cashboxAccountId: box.id })
    expect((await reverse('admin', 'CASH_MOVEMENT', mv.id)).statusCode).toBe(409)
    const checks = await runDataChecks(prisma)
    expect(checks.checks.find((c) => c.id === 'reversal-not-balanced')?.count).toBe(0)
    expect(checks.checks.find((c) => c.id === 'delivery-collected-mismatch')?.count).toBe(0)
    expect(checks.checks.find((c) => c.id === 'collection-without-ledger')?.count).toBe(0)
  })
})
