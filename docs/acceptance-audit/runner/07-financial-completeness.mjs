// Phase 07 — financial completeness (owner decisions 27 Nov 2026): cash-count losses and overages, the 24-hour
// approval window, daily cashbox close / lock / reopen, driver shortage repayment / deduction / write-off / reversal,
// profit report (commission refunds, other income, company losses), Finance read access. Every expected posting is
// declared by hand (expectPost) before the action.
import { D, assertIsolated, call, check, db, expectPost, ledgerBalance, login, ok, saveResults, saveState, setSection, state, uid } from './lib.mjs'

await assertIsolated()
for (const k of Object.keys(state.users)) await login(k, state.users[k].email)
for (const k of Object.keys(state.drivers)) await login(k, state.drivers[k].email)
const LB = state.cb.lebanon; const TK = state.cb.turkey; const DR = state.drivers
const bal = async (id) => (await ledgerBalance(id)).net.toFixed(2)
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Beirut', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())

setSection('7-cash-counts')
// Lebanon cashbox: counted 3.00 less than the system → approved → cashbox −3.00 and a 3.00 company-loss expense.
const lb0 = D(await bal(LB))
const short = await ok('finance', 'POST', '/cash/counts', { accountId: LB, countedAmount: lb0.minus(3).toFixed(2), explanation: 'Three dollars missing at closing', clientMutationId: uid('cnt1') })
check('7-count', 'A count with a difference waits for approval', 'PENDING_APPROVAL', short.status)
const finApprove = await call('finance', 'POST', `/cash/counts/${short.id}/decision`, { decision: 'APPROVE' })
check('7-count', 'Finance cannot approve a count (Admin only, four-eyes)', 403, finApprove.status)
expectPost(LB, 'ADJUSTMENT', 0, '3.00', 'Approved cash shortage at the Lebanon count')
await ok('admin', 'POST', `/cash/counts/${short.id}/decision`, { decision: 'APPROVE', note: 'Accepted after review' })
const loss = await db.expense.findFirst({ where: { sourceType: 'CashCount', sourceId: short.id } })
check('7-count', 'The shortage is recorded as a company-loss expense (no second cash movement)', 'CASH_DIFFERENCE 3.00 nonCash', `${loss?.category} ${D(loss?.amount ?? 0).toFixed(2)} ${loss?.nonCash ? 'nonCash' : 'cash'}`)
check('7-count', 'The loss expense posts nothing to the ledger', 0, await db.ledgerEntry.count({ where: { referenceType: 'EXPENSE', referenceId: loss?.id } }))
const lossRev = await call('admin', 'POST', '/reversals', { kind: 'EXPENSE', id: loss?.id, reason: 'Undo only the loss' })
check('7-count', 'A loss expense cannot be reversed on its own', '422 LINKED_LOSS', `${lossRev.status} ${lossRev.code ?? ''}`)
// Turkey cashbox: 1.50 extra found → other income.
const tk0 = D(await bal(TK))
const over = await ok('finance', 'POST', '/cash/counts', { accountId: TK, countedAmount: tk0.plus('1.50').toFixed(2), explanation: 'Extra coins found in the drawer', clientMutationId: uid('cnt2') })
expectPost(TK, 'ADJUSTMENT', '1.50', 0, 'Approved cash overage at the Turkey count')
await ok('admin', 'POST', `/cash/counts/${over.id}/decision`, { decision: 'APPROVE' })
// Stale: a difference pending for more than 24 hours cannot be approved.
const stale = await ok('finance', 'POST', '/cash/counts', { accountId: TK, countedAmount: tk0.plus('1.50').minus('0.25').toFixed(2), explanation: 'Quarter missing', clientMutationId: uid('cnt3') })
await db.cashCount.update({ where: { id: stale.id }, data: { countedAt: new Date(Date.now() - 25 * 3600 * 1000) } })
const staleRes = await call('admin', 'POST', `/cash/counts/${stale.id}/decision`, { decision: 'APPROVE' })
check('7-count', 'A count older than 24 hours cannot be approved (expired; count again)', '422 COUNT_EXPIRED EXPIRED', `${staleRes.status} ${staleRes.code ?? ''} ${(await db.cashCount.findUnique({ where: { id: stale.id } })).status}`)
// A matched recount closes the Turkey cash position again.
await ok('finance', 'POST', '/cash/counts', { accountId: TK, countedAmount: tk0.plus('1.50').toFixed(2), clientMutationId: uid('cnt4') })

setSection('7-day-close')
const lbNow = await bal(LB)
const matched = await ok('finance', 'POST', '/cash/counts', { accountId: LB, countedAmount: lbNow, clientMutationId: uid('cnt5') })
check('7-close', 'Recount of the Lebanon box matches', 'MATCHED', matched.status)
const turkeyClose = await call('turkey1', 'POST', `/cash/days/${LB}/close`, { day: today })
check('7-close', 'Turkey staff cannot close a cashbox day', 403, turkeyClose.status)
const closed = await ok('finance', 'POST', `/cash/days/${LB}/close`, { day: today })
check('7-close', 'Lebanon day closed at the counted balance', lbNow, D(closed.closingBalance).toFixed(2), { kind: 'money' })
const blocked = await call('admin', 'POST', '/cash/movements', { kind: 'COMPANY_INJECTION', accountId: LB, amount: '1.00', reason: 'After the close', clientMutationId: uid('mv') })
check('7-close', 'No cash can be posted into a closed day', '409 CASHBOX_DAY_CLOSED', `${blocked.status} ${blocked.code ?? ''}`)
const ownerReopen = await call('owner', 'POST', `/cash/days/${LB}/reopen`, { day: today, reason: 'Driver repayment arrived late' })
check('7-close', 'Only the Admin reopens a day', 403, ownerReopen.status)
const reopened = await ok('admin', 'POST', `/cash/days/${LB}/reopen`, { day: today, reason: 'Driver repayment arrived late' })
check('7-close', 'Admin reopens with a reason; the close stays in history', `${today} 1`, `${reopened.reopened.join(',')} ${await db.cashboxDayClose.count({ where: { accountId: LB } })}`)

setSection('7-driver-shortage')
// d1 owes 5.00 of shortage since phase 04.
const s1 = (await db.account.findFirst({ where: { driverId: DR.d1.id, purpose: 'DRIVER_SHORTAGE' } })).id
check('7-shortage', 'd1 owes 5.00 of shortage', '5.00', await bal(s1), { kind: 'money' })
const act = (role, body) => call(role, 'POST', `/drivers/${DR.d1.id}/shortage-actions`, { clientMutationId: uid('sa'), ...body })
expectPost(LB, 'REPAYMENT', '2.00', 0, 'd1 repays 2.00 of shortage in cash')
expectPost(s1, 'REPAYMENT', 0, '2.00', 'd1 shortage repaid 2.00')
const rep = await act('lebanon1', { kind: 'REPAYMENT', amount: '2.00', reason: 'Paid back at the office', cashboxAccountId: LB })
check('7-shortage', 'Hand-over staff record a cash repayment', 200, rep.status)
const ded = await act('owner', { kind: 'EARNINGS_DEDUCTION', amount: '1.00', reason: 'Agreed with the driver', driverAcknowledged: true, acknowledgedName: 'Driver d1' })
check('7-shortage', 'No deduction when no earnings are owed to the driver', '422 EXCEEDS_EARNINGS', `${ded.status} ${ded.code ?? ''}`)
const woOwner = await act('owner', { kind: 'WRITE_OFF', amount: '1.00', reason: 'Small amount, not worth chasing' })
check('7-shortage', 'Only the Admin writes a shortage off', 403, woOwner.status)
expectPost(s1, 'ADJUSTMENT', 0, '1.00', 'd1 shortage written off 1.00')
const wo = await act('admin', { kind: 'WRITE_OFF', amount: '1.00', reason: 'Small amount, not worth chasing' })
const woLoss = await db.expense.findFirst({ where: { sourceType: 'DriverShortageAction', sourceId: wo.body.id } })
check('7-shortage', 'Write-off is a company-loss expense', 'DRIVER_SHORTAGE_WRITE_OFF 1.00', `${woLoss?.category} ${D(woLoss?.amount ?? 0).toFixed(2)}`)
expectPost(s1, 'ADJUSTMENT', '1.00', 0, 'Reversal of the d1 write-off')
await ok('admin', 'POST', '/reversals', { kind: 'DRIVER_SHORTAGE_ACTION', id: wo.body.id, reason: 'Driver agreed to repay after all' })
check('7-shortage', 'Reversed write-off: shortage owed again, loss voided', `3.00 voided`, `${await bal(s1)} ${(await db.expense.findUnique({ where: { id: woLoss.id } })).reversedAt ? 'voided' : 'active'}`)
const excess = await act('lebanon1', { kind: 'REPAYMENT', amount: '3.01', reason: 'Too much', cashboxAccountId: LB })
check('7-shortage', 'A repayment above the shortage is refused', '422 EXCEEDS_SHORTAGE', `${excess.status} ${excess.code ?? ''}`)

setSection('7-profit')
// Independent: commission refunded = settlements in force today; other income = approved overages today.
const settlements = await db.goodsReturnSettlement.findMany({ where: { reversedAt: null } })
const refundedComm = settlements.reduce((t, s) => t.plus(s.commissionAmount), D(0))
const report = (await ok('owner', 'GET', `/reports/company-profit?dateFrom=${today}&dateTo=${today}`)).data.find((r) => r.currency === 'USD')
check('7-profit', 'Profit report: commission refunded = goods-refund settlements in force', refundedComm.toFixed(2), D(report.commissionRefunded).toFixed(2), { kind: 'money' })
check('7-profit', 'Profit report: other income = cash found at approved counts (1.50)', '1.50', D(report.otherIncome).toFixed(2), { kind: 'money' })
const expRows = await db.expense.findMany({ where: { reversedAt: null } })
const expTotal = expRows.filter((e) => e.expenseDate.toISOString().slice(0, 10) === today).reduce((t, e) => t.plus(e.amount), D(0))
check('7-profit', 'Profit report: expenses include company losses (all expenses of today in force)', expTotal.toFixed(2), D(report.expenses).toFixed(2), { kind: 'money' })
const profit = D(report.shippingCollected).plus(report.commissionEarned).plus(report.otherIncome).minus(report.expenses)
check('7-profit', 'Profit = shipping collected + net commission + other income − expenses', profit.toFixed(2), D(report.profit).toFixed(2), { kind: 'money' })

setSection('7-finance-access')
const finDel = await call('finance', 'GET', '/deliveries?queue=delivered-unpaid')
check('7-access', 'Finance reads the delivery list behind its queue', 200, finDel.status)
const finDrv = await call('finance', 'GET', `/drivers/${DR.d1.id}`)
check('7-access', 'Finance opens a driver page', 200, finDrv.status)

saveState()
saveResults('results-07-financial-completeness.json')
await db.$disconnect()
