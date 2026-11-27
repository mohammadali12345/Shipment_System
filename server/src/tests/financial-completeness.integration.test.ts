/**
 * Financial completeness (owner decisions 27 Nov 2026): company losses as non-cash expenses (X1a), commission refunds
 * and cash overages in profit, 24-hour count approval window (K1), daily cashbox close and period lock (C1–C5), and
 * driver shortage repayment / acknowledged earnings deduction / Admin write-off / mistaken-shortage correction (S1–S5).
 * Figures are worked out by hand in the comments. Isolated test database.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { PrismaClient } from '@prisma/client'
import type { FastifyInstance } from 'fastify'
import { buildApp } from '../app.js'
import { TEST_PASSWORD } from './testPassword.js'
import { createLedgerEntry } from '../services/finance/ledger.js'
import { businessDate } from '../utils/businessDay.js'

const runIntegration = process.env.RUN_DB_INTEGRATION === '1'
const prisma = new PrismaClient()
const TAG = `FIN-${Date.now()}`
let seq = 0
const uid = (l: string) => `${TAG}-${l}-${++seq}`
const f2 = (n: number) => n.toFixed(2)

describe.skipIf(!runIntegration)('Financial completeness (isolated database)', () => {
  let app: FastifyInstance
  const tok: Record<string, string> = {}
  const call = async (role: string, method: 'GET' | 'POST', url: string, payload?: unknown) => {
    const res = await app.inject({ method, url: `/api${url}`, payload: payload as never, headers: { authorization: `Bearer ${tok[role]}` } })
    return { status: res.statusCode, body: JSON.parse(res.body || '{}') as Record<string, any>, code: (JSON.parse(res.body || '{}') as { error?: { code?: string } }).error?.code } // eslint-disable-line @typescript-eslint/no-explicit-any
  }
  const ok = async (role: string, method: 'GET' | 'POST', url: string, payload?: unknown) => {
    const r = await call(role, method, url, payload)
    if (r.status >= 300) throw new Error(`${role} ${method} ${url} -> ${r.status} ${JSON.stringify(r.body).slice(0, 300)}`)
    return r.body
  }
  let usd = ''; let ownerId = ''; let box = ''; let box2 = ''
  const bal = async (accountId: string) => f2((await prisma.ledgerEntry.findMany({ where: { accountId } })).reduce((t, e) => t + Number(e.debit) - Number(e.credit), 0))
  const newBox = async (label: string) => (await prisma.account.create({ data: { type: 'INTERNAL', currencyId: usd, label: uid(label) } })).id
  const move = (accountId: string, amount: string, occurredAt?: string) => call('admin', 'POST', '/cash/movements', { kind: 'COMPANY_INJECTION', accountId, amount, reason: 'Float for the test', occurredAt, clientMutationId: uid('mv') })
  const count = (accountId: string, countedAmount: string, explanation?: string) => ok('finance', 'POST', '/cash/counts', { accountId, countedAmount, explanation, clientMutationId: uid('cnt') })

  beforeAll(async () => {
    app = await buildApp()
    for (const role of ['owner', 'admin', 'finance', 'lebanon', 'turkey']) {
      const res = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: `${role}@dev.shiperp.local`, password: TEST_PASSWORD } })
      tok[role] = (JSON.parse(res.body) as { token: string }).token
    }
    usd = (await prisma.currency.findUniqueOrThrow({ where: { code: 'USD' } })).id
    ownerId = (await prisma.user.findFirstOrThrow({ where: { email: 'owner@dev.shiperp.local' } })).id
    box = await newBox('box-count')
    box2 = await newBox('box-close')
  }, 120_000)
  afterAll(async () => { await app?.close(); await prisma.$disconnect() })

  it('a cash shortage approved at a count is a company loss (non-cash expense, not reversible on its own); an overage is other income', async () => {
    await ok('admin', 'POST', '/cash/movements', { kind: 'COMPANY_INJECTION', accountId: box, amount: '100.00', reason: 'Float for the test', clientMutationId: uid('mv') })
    // Counted 93 of 100 → 7.00 missing.
    const c = await count(box, '93.00', 'Seven dollars missing after the day')
    expect(c.status).toBe('PENDING_APPROVAL')
    await ok('admin', 'POST', `/cash/counts/${c.id}/decision`, { decision: 'APPROVE', note: 'Accepted' })
    expect(await bal(box)).toBe('93.00')
    const loss = await prisma.expense.findFirstOrThrow({ where: { sourceType: 'CashCount', sourceId: c.id } })
    expect([loss.category, f2(Number(loss.amount)), loss.nonCash]).toEqual(['CASH_DIFFERENCE', '7.00', true])
    expect(await prisma.ledgerEntry.count({ where: { referenceType: 'EXPENSE', referenceId: loss.id } })).toBe(0) // no second cash movement
    expect((await call('admin', 'POST', '/reversals', { kind: 'EXPENSE', id: loss.id, reason: 'Trying to undo the loss' })).code).toBe('LINKED_LOSS')
    // Overage: counted 95 of 93 → 2.00 extra = other income.
    const c2 = await count(box, '95.00', 'Two dollars extra found')
    await ok('admin', 'POST', `/cash/counts/${c2.id}/decision`, { decision: 'APPROVE' })
    const today = businessDate(new Date())
    const report = (await ok('owner', 'GET', `/reports/company-profit?dateFrom=${today}&dateTo=${today}`)).data.find((r: { currency: string }) => r.currency === 'USD')
    expect(Number(report.otherIncome)).toBeGreaterThanOrEqual(2)
    expect(Number(report.expenses)).toBeGreaterThanOrEqual(7)
  }, 60_000)

  it('a count difference older than 24 hours cannot be approved; it expires and must be counted again', async () => {
    const c = await count(box, '90.00', 'Three dollars missing')
    await prisma.cashCount.update({ where: { id: c.id }, data: { countedAt: new Date(Date.now() - 25 * 3600 * 1000) } })
    expect((await call('admin', 'POST', `/cash/counts/${c.id}/decision`, { decision: 'APPROVE' })).code).toBe('COUNT_EXPIRED')
    expect((await prisma.cashCount.findUniqueOrThrow({ where: { id: c.id } })).status).toBe('EXPIRED')
    expect(await bal(box)).toBe('95.00') // nothing posted
  }, 60_000)

  it('day close: needs a matched count, locks the day, late cash goes to the open day, Admin-only reopen, in order', async () => {
    const today = businessDate(new Date())
    expect((await move(box2, '50.00')).status).toBe(200)
    expect((await call('finance', 'POST', `/cash/days/${box2}/close`, { day: today })).code).toBe('COUNT_REQUIRED')
    await count(box2, '50.00')
    await move(box2, '5.00') // cash moved after the count
    expect((await call('finance', 'POST', `/cash/days/${box2}/close`, { day: today })).code).toBe('CASH_MOVED_AFTER_COUNT')
    const matched = await count(box2, '55.00')
    expect(matched.status).toBe('MATCHED')
    const closed = await ok('finance', 'POST', `/cash/days/${box2}/close`, { day: today })
    expect(f2(Number(closed.closingBalance))).toBe('55.00')
    expect((await call('finance', 'POST', `/cash/days/${box2}/close`, { day: today })).code).toBe('ALREADY_CLOSED')
    // Today is closed: no cashbox entry can be posted now, and a reversal cannot post either.
    expect((await move(box2, '1.00')).code).toBe('CASHBOX_DAY_CLOSED')
    // Reopen: Admin only, with a reason.
    expect((await call('owner', 'POST', `/cash/days/${box2}/reopen`, { day: today, reason: 'Forgot a payment' })).status).toBe(403)
    expect((await call('admin', 'POST', `/cash/days/${box2}/reopen`, { day: today, reason: 'no' })).code).toBe('REASON_REQUIRED')
    expect((await ok('admin', 'POST', `/cash/days/${box2}/reopen`, { day: today, reason: 'Forgot a payment' })).reopened).toEqual([today])
    expect((await move(box2, '1.00')).status).toBe(200)
    const history = await prisma.cashboxDayClose.findMany({ where: { accountId: box2 } })
    expect(history.length).toBe(1) // the close is kept, marked reopened
    expect(history[0].reopenReason).toBe('Forgot a payment')

    // Late entry (C4a): simulate yesterday closed; cash dated yesterday is posted now, marked as a late entry.
    const box3 = await newBox('box-late')
    const y = new Date(Date.now() - 86400000)
    await prisma.cashboxDayClose.create({ data: { accountId: box3, businessDate: new Date(`${businessDate(y)}T00:00:00Z`), openingBalance: '0', moneyIn: '0', moneyOut: '0', closingBalance: '0', countId: matched.id, closedById: ownerId } })
    const late = await move(box3, '12.00', y.toISOString())
    expect(late.status).toBe(200)
    const entry = await prisma.ledgerEntry.findFirstOrThrow({ where: { accountId: box3 } })
    expect(businessDate(entry.occurredAt)).toBe(today)
    expect(entry.description).toContain(`late entry for ${businessDate(y)}`)

    // In order (C2a): day D-3 closed, cash on D-2 not closed → today cannot be closed yet.
    const box4 = await newBox('box-order')
    const d3 = new Date(Date.now() - 3 * 86400000), d2 = new Date(Date.now() - 2 * 86400000)
    await prisma.cashboxDayClose.create({ data: { accountId: box4, businessDate: new Date(`${businessDate(d3)}T00:00:00Z`), openingBalance: '0', moneyIn: '0', moneyOut: '0', closingBalance: '0', countId: matched.id, closedById: ownerId } })
    await move(box4, '20.00', d2.toISOString())
    await count(box4, '20.00')
    expect((await call('finance', 'POST', `/cash/days/${box4}/close`, { day: today })).code).toBe('EARLIER_DAY_OPEN')
    const status = await ok('finance', 'GET', `/cash/days/${box4}`)
    expect(status.openDaysWithActivity).toBeGreaterThanOrEqual(1)
  }, 90_000)

  it('driver shortage: cash repayment, acknowledged earnings deduction, Admin write-off (loss), reversal, mistaken-shortage correction', async () => {
    const driver = await prisma.driver.create({ data: { code: uid('D').slice(-20), name: uid('driver'), phone: '+96171000099', defaultDeliveryEarning: '2.00' } })
    const cashbox = await newBox('box-driver')
    await ok('admin', 'POST', '/cash/movements', { kind: 'COMPANY_INJECTION', accountId: cashbox, amount: '10.00', reason: 'Float for the test', clientMutationId: uid('mv') })
    // The driver holds 50.00 of customer cash and is owed 20.00 of earnings (posted directly for the test).
    const main = await prisma.account.create({ data: { type: 'DRIVER', driverId: driver.id, currencyId: usd, purpose: 'MAIN' } })
    const earn = await prisma.account.create({ data: { type: 'DRIVER', driverId: driver.id, currencyId: usd, purpose: 'DRIVER_EARNINGS' } })
    await prisma.$transaction(async (tx) => {
      await createLedgerEntry(tx, { accountId: main.id, type: 'COLLECTION', referenceType: 'MANUAL', description: 'Test cash held', debit: '50.00', credit: 0, currencyId: usd, occurredAt: new Date(), createdById: ownerId })
      await createLedgerEntry(tx, { accountId: earn.id, type: 'DRIVER_EARNING', referenceType: 'MANUAL', description: 'Test earnings', debit: 0, credit: '20.00', currencyId: usd, occurredAt: new Date(), createdById: ownerId })
    })
    // Hand-over: 30 received, 20 confirmed missing.
    const ho = await ok('finance', 'POST', '/handovers', { driverId: driver.id, cashboxAccountId: cashbox, amountReceived: '30.00', shortage: '20.00', shortageReason: 'Two envelopes missing', clientMutationId: uid('ho') })
    const shortAcc = (await prisma.account.findFirstOrThrow({ where: { driverId: driver.id, purpose: 'DRIVER_SHORTAGE' } })).id
    expect(await bal(shortAcc)).toBe('20.00')
    const act = (role: string, body: Record<string, unknown>) => call(role, 'POST', `/drivers/${driver.id}/shortage-actions`, { clientMutationId: uid('sa'), ...body })

    // Repayment 5 in cash (Finance): cashbox 10 + 30 + 5 = 45; shortage 15.
    expect((await act('finance', { kind: 'REPAYMENT', amount: '5.00', reason: 'Paid back', cashboxAccountId: cashbox })).status).toBe(200)
    expect([await bal(cashbox), await bal(shortAcc)]).toEqual(['45.00', '15.00'])
    expect((await act('finance', { kind: 'REPAYMENT', amount: '15.01', reason: 'Too much', cashboxAccountId: cashbox })).code).toBe('EXCEEDS_SHORTAGE')
    // Deduction 10 from earnings: Admin/Owner only, driver acknowledgement required. Earnings owed 20 → 10; shortage 5.
    expect((await act('finance', { kind: 'EARNINGS_DEDUCTION', amount: '10.00', reason: 'Agreed', driverAcknowledged: true, acknowledgedName: 'Driver' })).status).toBe(403)
    expect((await act('owner', { kind: 'EARNINGS_DEDUCTION', amount: '10.00', reason: 'Agreed' })).code).toBe('ACKNOWLEDGEMENT_REQUIRED')
    expect((await act('owner', { kind: 'EARNINGS_DEDUCTION', amount: '10.00', reason: 'Agreed with the driver', driverAcknowledged: true, acknowledgedName: driver.name })).status).toBe(200)
    expect([await bal(earn.id), await bal(shortAcc)]).toEqual(['-10.00', '5.00'])
    // Write-off 5: Admin only; a non-cash company loss.
    expect((await act('owner', { kind: 'WRITE_OFF', amount: '5.00', reason: 'Driver left the company' })).status).toBe(403)
    const wo = await act('admin', { kind: 'WRITE_OFF', amount: '5.00', reason: 'Driver left the company' })
    expect(wo.status).toBe(200)
    expect(await bal(shortAcc)).toBe('0.00')
    const loss = await prisma.expense.findFirstOrThrow({ where: { sourceType: 'DriverShortageAction', sourceId: wo.body.id } })
    expect([loss.category, f2(Number(loss.amount)), loss.reversedAt]).toEqual(['DRIVER_SHORTAGE_WRITE_OFF', '5.00', null])
    // The write-off was a mistake: reverse it (Admin, reason) → the shortage is owed again and the loss voided.
    await ok('admin', 'POST', '/reversals', { kind: 'DRIVER_SHORTAGE_ACTION', id: wo.body.id, reason: 'Driver came back and will repay' })
    expect(await bal(shortAcc)).toBe('5.00')
    expect((await prisma.expense.findUniqueOrThrow({ where: { id: loss.id } })).reversedAt).not.toBeNull()
    expect((await call('admin', 'POST', '/reversals', { kind: 'DRIVER_SHORTAGE_ACTION', id: wo.body.id, reason: 'Again' })).status).toBe(409)
    // S5a: correcting that hand-over's shortage now is refused — 15.00 of it was already repaid or deducted, so the
    // shortage would go below zero (the later actions must be reversed first).
    expect((await call('admin', 'POST', '/reversals', { kind: 'HANDOVER_SHORTAGE', id: ho.id, reason: 'The envelopes were found in the office' })).code).toBe('REVERSAL_BLOCKED')
    // A fresh mistaken shortage: driver holds 20 again → hand-over of 12 with 8 "missing" → the 8 is found → corrected on
    // its own: 8 back to cash held (20 − 12 = 8), shortage 5 + 8 − 8 = 5; the received 12 stands.
    await prisma.$transaction(async (tx) => { await createLedgerEntry(tx, { accountId: main.id, type: 'COLLECTION', referenceType: 'MANUAL', description: 'Test cash held', debit: '20.00', credit: 0, currencyId: usd, occurredAt: new Date(), createdById: ownerId }) })
    const ho2 = await ok('finance', 'POST', '/handovers', { driverId: driver.id, cashboxAccountId: cashbox, amountReceived: '12.00', shortage: '8.00', shortageReason: 'Envelope missing', clientMutationId: uid('ho2') })
    expect([await bal(main.id), await bal(shortAcc)]).toEqual(['0.00', '13.00'])
    expect((await call('finance', 'POST', '/reversals', { kind: 'HANDOVER_SHORTAGE', id: ho2.id, reason: 'The envelope was found' })).status).toBe(403)
    await ok('admin', 'POST', '/reversals', { kind: 'HANDOVER_SHORTAGE', id: ho2.id, reason: 'The envelope was found in the office' })
    expect([await bal(main.id), await bal(shortAcc)]).toEqual(['8.00', '5.00'])
    expect((await call('admin', 'POST', '/reversals', { kind: 'HANDOVER_SHORTAGE', id: ho2.id, reason: 'Again please' })).status).toBe(409)
    // The rest of that hand-over (the 12 received) can still be reversed on its own afterwards.
    expect((await call('admin', 'POST', '/reversals', { kind: 'HANDOVER', id: ho2.id, reason: 'Recorded on the wrong cashbox' })).status).toBe(200)
    expect(await bal(main.id)).toBe('20.00')
  }, 90_000)
})
