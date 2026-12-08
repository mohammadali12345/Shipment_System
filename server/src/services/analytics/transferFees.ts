import type { Prisma, PrismaClient } from '@prisma/client'
import { money } from '../../utils/decimal.js'
import { businessDate, startOfBusinessDay } from '../../utils/businessDay.js'

/** First instant of the current business month (Asia/Beirut). */
export function startOfBusinessMonth(now = new Date()): Date {
  return startOfBusinessDay(`${businessDate(now).slice(0, 7)}-01`)
}

/** First instant of the current business day (Asia/Beirut). */
export function startOfToday(now = new Date()): Date {
  return startOfBusinessDay(businessDate(now))
}

/**
 * Transfer fees a customer bore on a shipping payment, per currency id. The customer is credited the full amount sent
 * (counted as shipping income) while the cashbox got amount − fee and the fee is charged back to the customer; when the
 * customer pays that charge it is counted again. Income figures take these fees off so nothing is counted twice
 * (finance review 8 Dec 2026).
 */
export async function customerTransferFees(prisma: PrismaClient | Prisma.TransactionClient, occurredAt?: Prisma.DateTimeFilter) {
  const legs = await prisma.ledgerEntry.findMany({
    where: { type: 'ADDITIONAL_FEE', referenceType: 'MANUAL', referenceId: { not: null }, reversalId: null, reversesEntryId: null, account: { type: 'CUSTOMER' }, ...(occurredAt ? { occurredAt } : {}) },
    select: { occurredAt: true, debit: true, currencyId: true, referenceId: true },
  })
  if (!legs.length) return []
  const shipping = new Set((await prisma.ledgerEntry.findMany({ where: { id: { in: legs.map((l) => l.referenceId!) }, type: 'PAYMENT', appliesTo: 'SHIPPING' }, select: { id: true } })).map((p) => p.id))
  return legs.filter((l) => shipping.has(l.referenceId!)).map((l) => ({ at: l.occurredAt, currencyId: l.currencyId, amount: money(l.debit.toString()) }))
}
