import type { DriverShortageActionKind, Prisma, PrismaClient } from '@prisma/client'
import { writeAudit } from '../../middleware/auth.js'
import { AppError } from '../../utils/errors.js'
import { d, money } from '../../utils/decimal.js'
import { nextNumber } from '../numberSequence.js'
import { assertInternalCashboxAccount } from './cashbox.js'
import { financialTransaction, lockRows } from './concurrency.js'
import { createLedgerEntry, ensureDriverAccount } from './ledger.js'
import { createLossExpense } from './lossExpense.js'

/**
 * Driver shortages — clearing what a driver owes after a hand-over shortage (owner decisions S1–S5, 27 Nov 2026):
 *  - REPAYMENT (Finance, handovers:write): the driver pays cash into a cashbox. Cashbox REPAYMENT debit; DRIVER_SHORTAGE
 *    REPAYMENT credit.
 *  - EARNINGS_DEDUCTION (Admin/Owner approve; the driver's acknowledgement is recorded; no cap beyond what is owed both
 *    ways): DRIVER_EARNINGS ADJUSTMENT debit (the company owes the driver less); DRIVER_SHORTAGE ADJUSTMENT credit.
 *  - WRITE_OFF (Admin only, with a reason): DRIVER_SHORTAGE ADJUSTMENT credit, plus a non-cash company-loss Expense
 *    (DRIVER_SHORTAGE_WRITE_OFF, X1a).
 * Every action is its own record, idempotent, capped at what is outstanding, and reversed only through the audited
 * reversal (kind DRIVER_SHORTAGE_ACTION). Shortages, advances and earnings are never netted automatically (S6).
 */
type Tx = Prisma.TransactionClient

async function balance(tx: Tx, accountId: string) {
  const agg = await tx.ledgerEntry.aggregate({ where: { accountId }, _sum: { debit: true, credit: true } })
  return money(d(agg._sum.debit?.toString() ?? '0').minus(agg._sum.credit?.toString() ?? '0'))
}

export async function recordDriverShortageAction(
  prisma: PrismaClient,
  input: {
    driverId: string
    kind: DriverShortageActionKind
    amount: string
    reason: string
    cashboxAccountId?: string
    driverAcknowledged?: boolean
    acknowledgedName?: string
    actorId: string
    actorRole: string
    actorPermissions: readonly string[]
    clientMutationId?: string
  },
) {
  const amount = money(input.amount)
  if (amount.lte(0)) throw new AppError('INVALID_AMOUNT', 'The amount must be greater than zero.', 422)
  const reason = input.reason.trim()
  if (reason.length < 3) throw new AppError('REASON_REQUIRED', 'Write a short reason (at least 3 characters).', 422)
  if (input.kind === 'REPAYMENT' && !input.actorPermissions.includes('handovers:write')) throw new AppError('FORBIDDEN', 'Recording a shortage repayment needs hand-over rights.', 403)
  if (input.kind === 'EARNINGS_DEDUCTION') {
    if (!['ADMIN', 'OWNER'].includes(input.actorRole)) throw new AppError('FORBIDDEN', 'Only the Admin or the Owner can approve deducting a shortage from earnings.', 403)
    if (!input.driverAcknowledged || !(input.acknowledgedName ?? '').trim()) {
      throw new AppError('ACKNOWLEDGEMENT_REQUIRED', 'The driver must acknowledge the deduction: tick the confirmation and write the driver\'s name.', 422)
    }
  }
  if (input.kind === 'WRITE_OFF' && input.actorRole !== 'ADMIN') throw new AppError('FORBIDDEN', 'Only the Admin can write off a driver shortage.', 403)
  if (input.kind === 'WRITE_OFF' && reason.length < 5) throw new AppError('REASON_REQUIRED', 'Write why the shortage is written off (at least 5 characters).', 422)

  return financialTransaction(prisma, async (tx) => {
    if (input.clientMutationId) {
      const done = await tx.driverShortageAction.findUnique({ where: { clientMutationId: input.clientMutationId } })
      if (done) return done
    }
    const driver = await tx.driver.findUnique({ where: { id: input.driverId }, select: { id: true, name: true } })
    if (!driver) throw new AppError('DRIVER_NOT_FOUND', 'Driver not found.', 404)
    const existingShortage = await tx.account.findUnique({ where: { driverId_purpose: { driverId: driver.id, purpose: 'DRIVER_SHORTAGE' } } })
    if (!existingShortage) throw new AppError('NO_SHORTAGE', `${driver.name} has no shortage to clear.`, 422)
    const currencyId = existingShortage.currencyId
    const earnings = input.kind === 'EARNINGS_DEDUCTION' ? await ensureDriverAccount(tx, driver.id, currencyId, 'DRIVER_EARNINGS') : null
    if (input.kind === 'REPAYMENT') {
      if (!input.cashboxAccountId) throw new AppError('CASHBOX_REQUIRED', 'Select the cashbox the driver paid into.', 422)
      await assertInternalCashboxAccount(tx, input.cashboxAccountId, currencyId)
    }
    await lockRows(tx, 'accounts', [existingShortage.id, ...(earnings ? [earnings.id] : []), ...(input.kind === 'REPAYMENT' ? [input.cashboxAccountId!] : [])])
    const outstanding = await balance(tx, existingShortage.id)
    if (outstanding.lte(0)) throw new AppError('NO_SHORTAGE', `${driver.name} has no shortage to clear.`, 422)
    if (amount.gt(outstanding)) throw new AppError('EXCEEDS_SHORTAGE', `${driver.name} owes ${outstanding.toFixed(2)} of shortage; at most that can be cleared.`, 422)
    if (earnings) {
      const owed = money((await balance(tx, earnings.id)).negated())
      if (amount.gt(owed)) throw new AppError('EXCEEDS_EARNINGS', owed.lte(0) ? `The company owes ${driver.name} no earnings now, so nothing can be deducted.` : `The company owes ${driver.name} only ${owed.toFixed(2)} of earnings; at most that can be deducted.`, 422)
    }

    const now = new Date()
    const actionNumber = await nextNumber(tx, 'driver_shortage_action', 'DSA-', 4)
    const action = await tx.driverShortageAction.create({
      data: {
        actionNumber, driverId: driver.id, kind: input.kind, amount: amount.toString(), currencyId,
        cashboxAccountId: input.kind === 'REPAYMENT' ? input.cashboxAccountId : null, reason,
        driverAcknowledged: Boolean(input.driverAcknowledged), acknowledgedName: input.acknowledgedName?.trim() || null,
        occurredAt: now, createdById: input.actorId, clientMutationId: input.clientMutationId,
      },
    })
    const common = { referenceType: 'DRIVER_SHORTAGE' as const, referenceId: action.id, currencyId, occurredAt: now, createdById: input.actorId }
    if (input.kind === 'REPAYMENT') {
      await createLedgerEntry(tx, { ...common, accountId: input.cashboxAccountId!, type: 'REPAYMENT', description: `Cash in — ${driver.name} repaid shortage (${actionNumber}): ${reason}`, debit: amount, credit: 0 })
      await createLedgerEntry(tx, { ...common, accountId: existingShortage.id, type: 'REPAYMENT', description: `Shortage repaid in cash (${actionNumber}): ${reason}`, debit: 0, credit: amount })
    } else if (input.kind === 'EARNINGS_DEDUCTION') {
      await createLedgerEntry(tx, { ...common, accountId: earnings!.id, type: 'ADJUSTMENT', description: `Shortage deducted from earnings (${actionNumber}), acknowledged by ${input.acknowledgedName!.trim()}: ${reason}`, debit: amount, credit: 0 })
      await createLedgerEntry(tx, { ...common, accountId: existingShortage.id, type: 'ADJUSTMENT', description: `Shortage cleared from earnings (${actionNumber}): ${reason}`, debit: 0, credit: amount })
    } else {
      await createLedgerEntry(tx, { ...common, accountId: existingShortage.id, type: 'ADJUSTMENT', description: `Shortage written off by the company (${actionNumber}): ${reason}`, debit: 0, credit: amount })
      await createLossExpense(tx, { category: 'DRIVER_SHORTAGE_WRITE_OFF', amount, currencyId, description: `Driver shortage written off — ${driver.name} (${actionNumber}): ${reason}`, sourceType: 'DriverShortageAction', sourceId: action.id, createdById: input.actorId, driverId: driver.id, office: 'LEBANON' })
    }
    await writeAudit(tx, {
      userId: input.actorId, action: input.kind === 'WRITE_OFF' ? 'APPROVAL' : 'PAYMENT', entityType: 'DriverShortageAction', entityId: action.id,
      afterJson: { actionNumber, driverId: driver.id, kind: input.kind, amount: amount.toFixed(2), outstandingBefore: outstanding.toFixed(2), reason, acknowledgedName: action.acknowledgedName, actorRole: input.actorRole },
    })
    return action
  }, () => (input.clientMutationId ? prisma.driverShortageAction.findUnique({ where: { clientMutationId: input.clientMutationId } }) : Promise.resolve(null)))
}

export async function listDriverShortageActions(prisma: PrismaClient, driverId: string) {
  const rows = await prisma.driverShortageAction.findMany({ where: { driverId }, orderBy: { occurredAt: 'desc' } })
  return rows.map((r) => ({ ...r, amount: money(r.amount.toString()).toFixed(2) }))
}
