import type { AccountType, Prisma, PrismaClient } from '@prisma/client'
import { writeAudit } from '../../middleware/auth.js'
import { AppError } from '../../utils/errors.js'
import { money } from '../../utils/decimal.js'
import { businessDate, dayFromDbDate, dbDateFromDay, endOfBusinessDay, startOfBusinessDay } from '../../utils/businessDay.js'
import { assertInternalCashboxAccount } from './cashbox.js'
import { financialTransaction, lockRow } from './concurrency.js'

/**
 * Daily cashbox closing and period lock (owner decisions C1–C5, 27 Nov 2026):
 *  - A cashbox day (Asia/Beirut) is closed with a snapshot (opening, in, out, closing) once the latest count of that day
 *    is matched or approved and equals the closing balance (C1a). Days close in order (C2a).
 *  - While closed, no cashbox entry may be dated on or before that day (C3a: cashbox entries only). Money really
 *    received on a closed day but recorded late is posted on the current open day, marked as a late entry (C4a).
 *  - Only the Admin reopens a day, with a reason; later closed days reopen with it (C5). Nothing in the ledger changes
 *    by closing or reopening, and every close stays in history.
 */
type Tx = Prisma.TransactionClient
type Db = Tx | PrismaClient

export async function lastClosedDay(db: Db, accountId: string): Promise<string | null> {
  const row = await db.cashboxDayClose.findFirst({ where: { accountId, reopenedAt: null }, orderBy: { businessDate: 'desc' }, select: { businessDate: true } })
  return row ? dayFromDbDate(row.businessDate) : null
}

/**
 * Central guard used by every ledger write (ledger.ts, reversal mirrors): a cashbox entry dated in a closed day is moved
 * to now and marked "late entry" (C4a); if today itself is closed, the entry is refused.
 */
export async function guardCashboxDate(tx: Tx, accountId: string, occurredAt: Date, knownType?: AccountType): Promise<{ occurredAt: Date; lateFor: string | null }> {
  const type = knownType ?? (await tx.account.findUnique({ where: { id: accountId }, select: { type: true } }))?.type
  if (type !== 'INTERNAL') return { occurredAt, lateFor: null }
  // Cash cannot be dated on a day that has not started yet: it would land after a later day close (review 8 Dec 2026).
  if (businessDate(occurredAt) > businessDate(new Date())) throw new AppError('FUTURE_DATE', 'Cash cannot be recorded on a future day.', 422)
  // Hold the cashbox row so a day close running at the same moment waits for this entry, or this entry sees the close.
  await lockRow(tx, 'accounts', accountId)
  const closed = await lastClosedDay(tx, accountId)
  if (!closed) return { occurredAt, lateFor: null }
  const day = businessDate(occurredAt)
  if (day > closed) return { occurredAt, lateFor: null }
  const now = new Date()
  if (businessDate(now) <= closed) {
    throw new AppError('CASHBOX_DAY_CLOSED', `This cashbox is closed up to ${closed}, including today. The Admin must reopen the day before more cash can be recorded.`, 409)
  }
  return { occurredAt: now, lateFor: day }
}

async function sums(db: Db, accountId: string, from: Date | null, to: Date) {
  const where: Prisma.LedgerEntryWhereInput = { accountId, occurredAt: { ...(from ? { gte: from } : {}), lt: to } }
  const agg = await db.ledgerEntry.aggregate({ where, _sum: { debit: true, credit: true } })
  return { in: money(agg._sum.debit?.toString() ?? '0'), out: money(agg._sum.credit?.toString() ?? '0') }
}

export async function closeCashboxDay(prisma: PrismaClient, input: { accountId: string; day: string; actorId: string }) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.day)) throw new AppError('INVALID_DATE', 'Choose the day to close.', 422)
  const today = businessDate(new Date())
  if (input.day > today) throw new AppError('FUTURE_DAY', 'A day in the future cannot be closed.', 422)
  return financialTransaction(prisma, async (tx) => {
    await lockRow(tx, 'accounts', input.accountId)
    const account = await tx.account.findUnique({ where: { id: input.accountId } })
    if (!account) throw new AppError('ACCOUNT_NOT_FOUND', 'Cashbox not found.', 404)
    await assertInternalCashboxAccount(tx, account.id, account.currencyId)
    const closed = await lastClosedDay(tx, account.id)
    if (closed && input.day <= closed) throw new AppError('ALREADY_CLOSED', `This cashbox is already closed up to ${closed}.`, 409)
    const start = startOfBusinessDay(input.day), end = endOfBusinessDay(input.day)
    // C2a: an earlier day with cash activity must be closed first.
    const gapFrom = closed ? endOfBusinessDay(closed) : null
    const earlier = await tx.ledgerEntry.findFirst({ where: { accountId: account.id, occurredAt: { ...(gapFrom ? { gte: gapFrom } : {}), lt: start } }, orderBy: { occurredAt: 'asc' }, select: { occurredAt: true } })
    if (earlier && closed) {
      throw new AppError('EARLIER_DAY_OPEN', `Close ${businessDate(earlier.occurredAt)} first: days are closed in order.`, 422)
    }
    // C1a: the latest count of the day decides, and it must be matched or approved.
    const counts = await tx.cashCount.findMany({ where: { accountId: account.id, countedAt: { gte: start, lt: end } }, orderBy: { countedAt: 'desc' } })
    const latest = counts[0]
    if (!latest) throw new AppError('COUNT_REQUIRED', 'Count the cash of this day first. A day closes on a matched or approved count.', 422)
    if (latest.status === 'PENDING_APPROVAL') throw new AppError('COUNT_PENDING', `The count ${latest.countNumber} is waiting for approval. Decide it first.`, 422)
    if (latest.status !== 'MATCHED' && latest.status !== 'APPROVED') throw new AppError('COUNT_NOT_ACCEPTED', `The latest count (${latest.countNumber}) was ${latest.status.toLowerCase()}. Count the cash again.`, 422)
    const before = await sums(tx, account.id, null, start)
    const dayMoves = await sums(tx, account.id, start, end)
    const opening = money(before.in.minus(before.out))
    const closing = money(opening.plus(dayMoves.in).minus(dayMoves.out))
    if (!closing.equals(money(latest.countedAmount.toString()))) {
      throw new AppError('CASH_MOVED_AFTER_COUNT', `The cashbox shows ${closing.toFixed(2)} at the end of the day but the last count found ${money(latest.countedAmount.toString()).toFixed(2)}. Cash moved after the count: count again before closing.`, 422)
    }
    const row = await tx.cashboxDayClose.create({
      data: { accountId: account.id, businessDate: dbDateFromDay(input.day), openingBalance: opening.toString(), moneyIn: dayMoves.in.toString(), moneyOut: dayMoves.out.toString(), closingBalance: closing.toString(), countId: latest.id, closedById: input.actorId },
    })
    await writeAudit(tx, { userId: input.actorId, action: 'CASH_COUNT', entityType: 'CashboxDayClose', entityId: row.id, afterJson: { accountId: account.id, day: input.day, opening: opening.toFixed(2), in: dayMoves.in.toFixed(2), out: dayMoves.out.toFixed(2), closing: closing.toFixed(2), countNumber: latest.countNumber } })
    return row
  })
}

export async function reopenCashboxDay(prisma: PrismaClient, input: { accountId: string; day: string; reason: string; actorId: string; actorRole: string }) {
  if (input.actorRole !== 'ADMIN') throw new AppError('FORBIDDEN', 'Only the Admin can reopen a closed cashbox day.', 403)
  const reason = input.reason.trim()
  if (reason.length < 5) throw new AppError('REASON_REQUIRED', 'Write why the day is reopened (at least 5 characters).', 422)
  return financialTransaction(prisma, async (tx) => {
    await lockRow(tx, 'accounts', input.accountId)
    const rows = await tx.cashboxDayClose.findMany({ where: { accountId: input.accountId, reopenedAt: null, businessDate: { gte: dbDateFromDay(input.day) } }, orderBy: { businessDate: 'asc' } })
    if (rows.length === 0 || dayFromDbDate(rows[0].businessDate) !== input.day) throw new AppError('NOT_CLOSED', 'That day is not closed.', 422)
    const now = new Date()
    await tx.cashboxDayClose.updateMany({ where: { id: { in: rows.map((r) => r.id) } }, data: { reopenedAt: now, reopenedById: input.actorId, reopenReason: reason } })
    await writeAudit(tx, { userId: input.actorId, action: 'UPDATE', entityType: 'CashboxDayClose', entityId: rows[0].id, afterJson: { reopened: rows.map((r) => dayFromDbDate(r.businessDate)), reason } })
    return { reopened: rows.map((r) => dayFromDbDate(r.businessDate)) }
  })
}

/** Recent days of a cashbox with their state (closed, open with activity), newest first. Unclosed days are flagged (C6). */
export async function cashboxDayStatus(prisma: PrismaClient, accountId: string, days = 14) {
  const today = businessDate(new Date())
  const closes = await prisma.cashboxDayClose.findMany({ where: { accountId }, orderBy: [{ businessDate: 'desc' }, { closedAt: 'desc' }], take: 60 })
  const out: Array<{ day: string; state: 'CLOSED' | 'OPEN'; closingBalance: string | null; movements: number; close: { id: string; closedAt: string; closedById: string } | null; history: Array<{ closedAt: string; reopenedAt: string | null; reopenReason: string | null; closingBalance: string }> }> = []
  for (let i = 0; i < days; i++) {
    const day = new Date(Date.parse(`${today}T12:00:00Z`) - i * 86400000).toISOString().slice(0, 10)
    const inForce = closes.find((c) => dayFromDbDate(c.businessDate) === day && !c.reopenedAt)
    const movements = await prisma.ledgerEntry.count({ where: { accountId, occurredAt: { gte: startOfBusinessDay(day), lt: endOfBusinessDay(day) } } })
    out.push({
      day, state: inForce ? 'CLOSED' : 'OPEN', closingBalance: inForce ? money(inForce.closingBalance.toString()).toFixed(2) : null, movements,
      close: inForce ? { id: inForce.id, closedAt: inForce.closedAt.toISOString(), closedById: inForce.closedById } : null,
      history: closes.filter((c) => dayFromDbDate(c.businessDate) === day).map((c) => ({ closedAt: c.closedAt.toISOString(), reopenedAt: c.reopenedAt?.toISOString() ?? null, reopenReason: c.reopenReason, closingBalance: money(c.closingBalance.toString()).toFixed(2) })),
    })
  }
  const lastClosed = await lastClosedDay(prisma, accountId)
  const openDaysWithActivity = out.filter((x) => x.state === 'OPEN' && x.movements > 0 && x.day < today && (!lastClosed || x.day > lastClosed)).length
  return { today, lastClosed, openDaysWithActivity, days: out, balanceNow: (await sums(prisma, accountId, null, new Date(Date.now() + 1))).in.minus((await sums(prisma, accountId, null, new Date(Date.now() + 1))).out).toFixed(2) }
}

