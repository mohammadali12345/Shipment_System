import type { PrismaClient } from '@prisma/client'
import { d, money } from '../../utils/decimal.js'

/** Stable ASC order for running balance; returned DESC for UI display. */
export async function buildLedgerWithRunningBalance(prisma: PrismaClient, accountId: string) {
  const entries = await prisma.ledgerEntry.findMany({
    where: { accountId },
    orderBy: [{ occurredAt: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
    include: { currency: true },
  })

  const runningByCurrency = new Map<string, ReturnType<typeof d>>()
  return entries
    .map((entry) => {
      const key = entry.currencyId
      const running = runningByCurrency.get(key) ?? d(0)
      const next = running.plus(entry.debit.toString()).minus(entry.credit.toString())
      runningByCurrency.set(key, next)
      return {
        ...entry,
        debit: money(entry.debit.toString()).toFixed(2),
        credit: money(entry.credit.toString()).toFixed(2),
        runningBalance: money(next).toFixed(2),
      }
    })
    .reverse()
}

export async function getLatestLedgerActivity(prisma: PrismaClient, accountId: string) {
  return prisma.ledgerEntry.findFirst({
    where: { accountId },
    orderBy: [{ occurredAt: 'desc' }, { createdAt: 'desc' }],
    select: { occurredAt: true },
  })
}
