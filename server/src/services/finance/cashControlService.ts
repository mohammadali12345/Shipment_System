import { createLossExpense } from './lossExpense.js'
import type { CashMovementKind, Prisma, PrismaClient, UserRole } from '@prisma/client'
import { writeAudit } from '../../middleware/auth.js'
import { AppError } from '../../utils/errors.js'
import { money } from '../../utils/decimal.js'
import { paginationMeta, type PaginationParams } from '../../utils/pagination.js'
import { nextNumber } from '../numberSequence.js'
import { assertInternalCashboxAccount } from './cashbox.js'
import { financialTransaction, lockRow } from './concurrency.js'
import { assertCashAvailable, cashBalance, enforceApprovalThreshold } from './limits.js'
import { createLedgerEntry } from './ledger.js'

/**
 * Cashbox funding, withdrawals and cash counting (approved decision D-3).
 *
 *  - Opening balance, owner or company injections and owner withdrawals are recorded here, never as income or expense.
 *  - A physical count is compared with the system figure. A difference is recorded, explained, and only changes the
 *    cashbox after an authorised person approves it. A matching count posts nothing.
 *  - Every movement is a normal ledger entry (history), can be reversed with a reason (see reversalService) and is
 *    protected from being posted twice (client key, one opening balance per cashbox, quick identical entries).
 */

type Tx = Prisma.TransactionClient

const KIND_TO_ENTRY = {
  OPENING_BALANCE: { type: 'OPENING_BALANCE', money: 'in', label: 'Opening balance' },
  OWNER_INJECTION: { type: 'CAPITAL_IN', money: 'in', label: 'Owner put money in' },
  COMPANY_INJECTION: { type: 'CAPITAL_IN', money: 'in', label: 'Company put money in' },
  OWNER_WITHDRAWAL: { type: 'CAPITAL_OUT', money: 'out', label: 'Owner took money out' },
} as const satisfies Record<CashMovementKind, { type: 'OPENING_BALANCE' | 'CAPITAL_IN' | 'CAPITAL_OUT'; money: 'in' | 'out'; label: string }>

const DUPLICATE_WINDOW_MS = 30_000

function cleanReason(text: string | undefined, what: string, min = 5) {
  const value = (text ?? '').trim()
  if (value.length < min) throw new AppError('REASON_REQUIRED', `${what} (at least ${min} characters).`, 422)
  if (value.length > 500) throw new AppError('REASON_TOO_LONG', 'The text is too long (500 characters at most).', 422)
  return value
}

export async function recordCashMovement(
  prisma: PrismaClient,
  input: {
    kind: CashMovementKind
    accountId: string
    amount: string
    person?: string
    reason: string
    occurredAt?: Date
    createdById: string
    clientMutationId?: string
    /** The person is sure this is not a repeat of the entry they just made. */
    confirmDuplicate?: boolean
    canApprove?: boolean
  },
) {
  const reason = cleanReason(input.reason, 'Write the reason')
  const person = input.person?.trim() ? input.person.trim().slice(0, 120) : null
  const occurredAt = input.occurredAt ?? new Date()
  if (occurredAt.getTime() > Date.now() + 36 * 3600 * 1000) throw new AppError('FUTURE_DATE', 'The date cannot be in the future.', 422)
  const spec = KIND_TO_ENTRY[input.kind]

  return financialTransaction(prisma, async (tx) => {
    if (input.clientMutationId) {
      const existing = await tx.cashMovement.findUnique({ where: { clientMutationId: input.clientMutationId } })
      if (existing) return existing
    }
    await lockRow(tx, 'accounts', input.accountId)
    const account = await tx.account.findUnique({ where: { id: input.accountId } })
    if (!account) throw new AppError('ACCOUNT_NOT_FOUND', 'Cashbox not found.', 404)
    await assertInternalCashboxAccount(tx, account.id, account.currencyId)
    const amount = money(input.amount)
    if (amount.lte(0)) throw new AppError('INVALID_AMOUNT', 'Amount must be greater than zero.', 422)

    if (input.kind === 'OPENING_BALANCE') {
      const has = await tx.cashMovement.findFirst({ where: { accountId: account.id, kind: 'OPENING_BALANCE', reversedAt: null } })
      if (has) throw new AppError('OPENING_BALANCE_EXISTS', 'This cashbox already has an opening balance. Reverse it first if it was wrong, or record an injection.', 409)
    }
    if (!input.confirmDuplicate && !input.clientMutationId) {
      const recent = await tx.cashMovement.findFirst({
        where: { accountId: account.id, kind: input.kind, amount: amount.toString(), createdById: input.createdById, createdAt: { gte: new Date(Date.now() - DUPLICATE_WINDOW_MS) } },
      })
      if (recent) throw new AppError('POSSIBLE_DUPLICATE', 'The same entry was just recorded. If you really mean to record it again, confirm it.', 409)
    }
    if (spec.money === 'out') {
      await assertCashAvailable(tx, account.id, amount, 'this withdrawal')
      await enforceApprovalThreshold(tx, { currencyId: account.currencyId, amount, canApprove: input.canApprove, actorId: input.createdById, what: 'A withdrawal', entityType: 'Account', entityId: account.id })
    }

    const movementNumber = await nextNumber(tx, 'cash_movement', 'CSH-', 4)
    const movement = await tx.cashMovement.create({
      data: {
        movementNumber,
        kind: input.kind,
        accountId: account.id,
        amount: amount.toString(),
        currencyId: account.currencyId,
        occurredAt,
        person,
        reason,
        createdById: input.createdById,
        clientMutationId: input.clientMutationId,
      },
    })
    await createLedgerEntry(tx, {
      accountId: account.id,
      type: spec.type,
      referenceType: 'CASH_MOVEMENT',
      referenceId: movement.id,
      description: `${spec.label}${person ? ` — ${person}` : ''}: ${reason}`,
      debit: spec.money === 'in' ? amount : 0,
      credit: spec.money === 'out' ? amount : 0,
      currencyId: account.currencyId,
      occurredAt,
      createdById: input.createdById,
    })
    await writeAudit(tx, { userId: input.createdById, action: 'CASH_MOVEMENT', entityType: 'CashMovement', entityId: movement.id, afterJson: movement })
    return movement
  }, () => (input.clientMutationId ? prisma.cashMovement.findUnique({ where: { clientMutationId: input.clientMutationId } }) : Promise.resolve(null)))
}

export async function listCashMovements(prisma: PrismaClient, input: PaginationParams & { accountId?: string }) {
  const where: Prisma.CashMovementWhereInput = input.accountId ? { accountId: input.accountId } : {}
  const [total, data] = await Promise.all([
    prisma.cashMovement.count({ where }),
    prisma.cashMovement.findMany({
      where,
      skip: input.skip,
      take: input.take,
      orderBy: { occurredAt: 'desc' },
      include: { account: { select: { id: true, label: true } }, currency: true, createdBy: { select: { id: true, name: true } } },
    }),
  ])
  return { data, pagination: paginationMeta(input.page, input.pageSize, total) }
}

export async function recordCashCount(
  prisma: PrismaClient,
  input: { accountId: string; countedAmount: string; explanation?: string; countedAt?: Date; createdById: string; clientMutationId?: string },
) {
  return financialTransaction(prisma, async (tx) => {
    if (input.clientMutationId) {
      const existing = await tx.cashCount.findUnique({ where: { clientMutationId: input.clientMutationId } })
      if (existing) return existing
    }
    await lockRow(tx, 'accounts', input.accountId)
    const account = await tx.account.findUnique({ where: { id: input.accountId } })
    if (!account) throw new AppError('ACCOUNT_NOT_FOUND', 'Cashbox not found.', 404)
    await assertInternalCashboxAccount(tx, account.id, account.currencyId)
    // Finance review 8 Dec 2026: a second count while one waits for approval measured against the same system figure,
    // so approving both booked the same shortage twice. Decide the waiting count first.
    await expireStaleCounts(tx)
    const waiting = await tx.cashCount.findFirst({ where: { accountId: account.id, status: 'PENDING_APPROVAL' }, select: { countNumber: true } })
    if (waiting) {
      throw new AppError('CASH_COUNT_PENDING', `Count ${waiting.countNumber} on this cashbox is waiting for approval. Approve or reject it before counting again.`, 409)
    }
    const counted = money(input.countedAmount)
    if (counted.lt(0)) throw new AppError('INVALID_AMOUNT', 'The counted amount cannot be negative.', 422)
    const system = await cashBalance(tx, account.id)
    const difference = money(counted.minus(system))
    const matched = difference.eq(0)
    const explanation = matched ? (input.explanation?.trim() || null) : cleanReason(input.explanation, 'Explain the difference between the count and the system')

    const countNumber = await nextNumber(tx, 'cash_count', 'CNT-', 4)
    const count = await tx.cashCount.create({
      data: {
        countNumber,
        accountId: account.id,
        currencyId: account.currencyId,
        countedAmount: counted.toString(),
        systemBalance: system.toString(),
        difference: difference.toString(),
        status: matched ? 'MATCHED' : 'PENDING_APPROVAL',
        explanation,
        // A count is dated when it is entered (no free date), so its system figure is the one at the same moment.
        countedAt: new Date(),
        createdById: input.createdById,
        clientMutationId: input.clientMutationId,
      },
    })
    await writeAudit(tx, { userId: input.createdById, action: 'CASH_COUNT', entityType: 'CashCount', entityId: count.id, afterJson: count })
    return count
  }, () => (input.clientMutationId ? prisma.cashCount.findUnique({ where: { clientMutationId: input.clientMutationId } }) : Promise.resolve(null)))
}

export async function decideCashCount(
  prisma: PrismaClient,
  input: { countId: string; decision: 'APPROVE' | 'REJECT'; note?: string; actorId: string; actorRole: UserRole },
) {
  const note = input.decision === 'REJECT' ? cleanReason(input.note, 'Write why the difference is rejected') : (input.note?.trim() || null)
  // K1 (owner decision): a difference left pending more than 24 hours cannot be approved any more (the cash moved on).
  // It is marked EXPIRED (kept in history) and the cashbox must be counted again.
  const pending = await prisma.cashCount.findUnique({ where: { id: input.countId } })
  if (pending?.status === 'PENDING_APPROVAL' && input.decision === 'APPROVE' && Date.now() - pending.countedAt.getTime() > COUNT_APPROVAL_WINDOW_MS) {
    await expireStaleCounts(prisma)
    throw new AppError('COUNT_EXPIRED', `Count ${pending.countNumber} is older than 24 hours, so its difference can no longer be approved. Count the cash again.`, 422)
  }
  return financialTransaction(prisma, async (tx) => {
    const count = await tx.cashCount.findUnique({ where: { id: input.countId } })
    if (!count) throw new AppError('NOT_FOUND', 'Cash count not found.', 404)
    if (count.status !== 'PENDING_APPROVAL') throw new AppError('ALREADY_DECIDED', 'This count has already been decided.', 409)
    // Four-eyes: the person who counted cannot approve their own difference. The Admin has final authority.
    if (count.createdById === input.actorId && input.actorRole !== 'ADMIN') {
      throw new AppError('SELF_APPROVAL', 'Someone else must approve a difference you recorded.', 403)
    }
    await lockRow(tx, 'accounts', count.accountId)
    // Claim the decision; a parallel decision updates zero rows and is refused.
    const claimed = await tx.cashCount.updateMany({
      where: { id: count.id, status: 'PENDING_APPROVAL' },
      data: { status: input.decision === 'APPROVE' ? 'APPROVED' : 'REJECTED', decidedById: input.actorId, decidedAt: new Date(), decisionNote: note },
    })
    if (claimed.count === 0) throw new AppError('ALREADY_DECIDED', 'This count has already been decided.', 409)

    let adjustmentEntryId: string | null = null
    if (input.decision === 'APPROVE') {
      const difference = money(count.difference.toString())
      if (difference.lt(0)) await assertCashAvailable(tx, count.accountId, difference.negated(), 'this adjustment')
      const entry = await createLedgerEntry(tx, {
        accountId: count.accountId,
        type: 'ADJUSTMENT',
        referenceType: 'CASH_COUNT',
        referenceId: count.id,
        description: `Cash count ${count.countNumber}: ${difference.gt(0) ? 'extra cash found' : 'cash missing'} — approved${note ? `: ${note}` : ''}`,
        debit: difference.gt(0) ? difference : 0,
        credit: difference.lt(0) ? difference.negated() : 0,
        currencyId: count.currencyId,
        occurredAt: new Date(),
        createdById: input.actorId,
      })
      adjustmentEntryId = entry.id
      await tx.cashCount.update({ where: { id: count.id }, data: { adjustmentEntryId } })
      // X1a / K3: missing cash is a company loss (expense "Cash difference"); extra cash is other income in the profit report.
      if (difference.lt(0)) {
        const box = await tx.account.findUnique({ where: { id: count.accountId }, select: { label: true } })
        await createLossExpense(tx, { category: 'CASH_DIFFERENCE', amount: difference.negated(), currencyId: count.currencyId, description: `Cash missing at count ${count.countNumber} (${box?.label ?? 'cashbox'})${note ? `: ${note}` : ''}`, sourceType: 'CashCount', sourceId: count.id, createdById: input.actorId })
      }
    }
    await writeAudit(tx, {
      userId: input.actorId,
      action: 'APPROVAL',
      entityType: 'CashCount',
      entityId: count.id,
      afterJson: { decision: input.decision, note, difference: count.difference.toString(), adjustmentEntryId },
    })
    return tx.cashCount.findUniqueOrThrow({ where: { id: count.id } })
  })
}

/** Approval window for a count difference (owner decision K1: 24 hours). */
export const COUNT_APPROVAL_WINDOW_MS = 24 * 3600 * 1000

/** Marks counts left pending beyond the approval window as EXPIRED (history kept; a new count is needed). */
export async function expireStaleCounts(prisma: PrismaClient | Tx) {
  return prisma.cashCount.updateMany({
    where: { status: 'PENDING_APPROVAL', countedAt: { lt: new Date(Date.now() - COUNT_APPROVAL_WINDOW_MS) } },
    data: { status: 'EXPIRED', decisionNote: 'Expired: not approved within 24 hours. Count the cash again.', decidedAt: new Date() },
  })
}

export async function listCashCounts(prisma: PrismaClient, input: PaginationParams & { accountId?: string; status?: string }) {
  await expireStaleCounts(prisma)
  const where: Prisma.CashCountWhereInput = {}
  if (input.accountId) where.accountId = input.accountId
  if (input.status) where.status = input.status as Prisma.EnumCashCountStatusFilter['equals']
  const [total, data] = await Promise.all([
    prisma.cashCount.count({ where }),
    prisma.cashCount.findMany({
      where,
      skip: input.skip,
      take: input.take,
      orderBy: { countedAt: 'desc' },
      include: {
        account: { select: { id: true, label: true } },
        currency: true,
        createdBy: { select: { id: true, name: true } },
        decidedBy: { select: { id: true, name: true } },
      },
    }),
  ])
  return { data, pagination: paginationMeta(input.page, input.pageSize, total) }
}

/** Every cashbox with its balance, its last count and any count waiting for approval. */
export async function getCashSummary(prisma: PrismaClient) {
  const boxes = await prisma.account.findMany({
    where: { type: 'INTERNAL', status: 'ACTIVE' },
    include: { currency: true },
    orderBy: { createdAt: 'asc' },
  })
  return Promise.all(
    boxes.map(async (box) => {
      const agg = await prisma.ledgerEntry.aggregate({ where: { accountId: box.id }, _sum: { debit: true, credit: true } })
      const balance = money(agg._sum.debit?.toString() ?? '0').minus(agg._sum.credit?.toString() ?? '0')
      const [last, pending, opening] = await Promise.all([
        prisma.cashCount.findFirst({ where: { accountId: box.id }, orderBy: { countedAt: 'desc' } }),
        prisma.cashCount.count({ where: { accountId: box.id, status: 'PENDING_APPROVAL' } }),
        prisma.cashMovement.findFirst({ where: { accountId: box.id, kind: 'OPENING_BALANCE', reversedAt: null } }),
      ])
      return {
        id: box.id,
        name: box.label?.trim() || 'Cashbox',
        currency: { id: box.currency.id, code: box.currency.code, name: box.currency.name },
        balance: balance.toFixed(2),
        hasOpeningBalance: Boolean(opening),
        pendingCounts: pending,
        lastCount: last
          ? { id: last.id, countNumber: last.countNumber, countedAt: last.countedAt, status: last.status, difference: last.difference.toString(), countedAmount: last.countedAmount.toString() }
          : null,
      }
    }),
  )
}
