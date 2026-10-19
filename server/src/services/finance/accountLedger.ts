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

/** The date of the latest ledger entry of each account, in one query (in the order of `accountIds`). */
export async function getLatestLedgerActivityBatch(prisma: PrismaClient, accountIds: string[]): Promise<Array<{ occurredAt: Date } | null>> {
  if (accountIds.length === 0) return []
  const rows = await prisma.ledgerEntry.groupBy({ by: ['accountId'], where: { accountId: { in: accountIds } }, _max: { occurredAt: true } })
  const latest = new Map(rows.map((r) => [r.accountId, r._max.occurredAt]))
  return accountIds.map((id) => {
    const at = latest.get(id)
    return at ? { occurredAt: at } : null
  })
}
