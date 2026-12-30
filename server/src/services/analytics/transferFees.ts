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
 * Marks the two lines of a transfer fee added on top of a customer payment: the fee charged, and the same fee paid at
 * once (the cashbox received payment + fee). The payment line itself holds only the goods or shipping money.
 */
export const FEE_ON_TOP_PREFIX = 'tfc:'

/**
 * Fees charged to customers for sending their money outside (percent chosen by the Admin): on funded goods, or added on
 * top of a payment. They are income — what the transfer costs the company is recorded as its own expense.
 */
export async function transferFeeIncome(prisma: PrismaClient | Prisma.TransactionClient, occurredAt?: Prisma.DateTimeFilter, currencyId?: string) {
  const rows = await prisma.ledgerEntry.findMany({
    where: {
      type: 'ADDITIONAL_FEE', debit: { gt: 0 }, reversalId: null, reversesEntryId: null, account: { type: 'CUSTOMER' },
      OR: [{ referenceType: 'RECEIVING' }, { referenceType: 'MANUAL', clientMutationId: { startsWith: FEE_ON_TOP_PREFIX } }],
      ...(occurredAt ? { occurredAt } : {}), ...(currencyId ? { currencyId } : {}),
    },
    select: { occurredAt: true, debit: true, currencyId: true },
  })
  return rows.map((r) => ({ at: r.occurredAt, currencyId: r.currencyId, amount: money(r.debit.toString()) }))
}

/**
 * Transfer fees a customer bore on a shipping payment, per currency id. The customer is credited the full amount sent
 * (counted as shipping income) while the cashbox got amount − fee and the fee is charged back to the customer; when the
 * customer pays that charge it is counted again. Income figures take these fees off so nothing is counted twice
 * (finance review 8 Dec 2026).
 */
export async function customerTransferFees(prisma: PrismaClient | Prisma.TransactionClient, occurredAt?: Prisma.DateTimeFilter) {
  const legs = (await prisma.ledgerEntry.findMany({
    where: { type: 'ADDITIONAL_FEE', referenceType: 'MANUAL', referenceId: { not: null }, reversalId: null, reversesEntryId: null, account: { type: 'CUSTOMER' }, ...(occurredAt ? { occurredAt } : {}) },
    select: { occurredAt: true, debit: true, currencyId: true, referenceId: true, clientMutationId: true },
  })).filter((l) => !l.clientMutationId?.startsWith(FEE_ON_TOP_PREFIX)) // a fee on top was never part of the payment
  if (!legs.length) return []
  const shipping = new Set((await prisma.ledgerEntry.findMany({ where: { id: { in: legs.map((l) => l.referenceId!) }, type: 'PAYMENT', appliesTo: 'SHIPPING' }, select: { id: true } })).map((p) => p.id))
  return legs.filter((l) => shipping.has(l.referenceId!)).map((l) => ({ at: l.occurredAt, currencyId: l.currencyId, amount: money(l.debit.toString()) }))
}
