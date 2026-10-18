import type { PrismaClient } from '@prisma/client'
import { money } from '../../utils/decimal.js'

export async function getAccountBalancesBatch(
  prisma: PrismaClient,
  accountIds: string[],
): Promise<Map<string, { debit: string; credit: string; balance: string }>> {
  const map = new Map<string, { debit: string; credit: string; balance: string }>()
  if (accountIds.length === 0) return map

  for (const id of accountIds) {
    map.set(id, { debit: '0.00', credit: '0.00', balance: '0.00' })
  }

  const rows = await prisma.$queryRaw<
    Array<{ account_id: string; debit: string; credit: string; balance: string }>
  >`
    SELECT account_id,
      COALESCE(SUM(debit), 0)::text AS debit,
      COALESCE(SUM(credit), 0)::text AS credit,
      COALESCE(SUM(debit - credit), 0)::text AS balance
    FROM ledger_entries
    WHERE account_id = ANY(${accountIds}::uuid[])
    GROUP BY account_id
  `

  for (const row of rows) {
    map.set(row.account_id, {
      debit: money(row.debit).toFixed(2),
      credit: money(row.credit).toFixed(2),
      balance: money(row.balance).toFixed(2),
    })
  }

  return map
}

export async function getOutstandingAccountIdsPaginated(
  prisma: PrismaClient,
  input: {
    type?: string
    outstanding: boolean
    skip: number
    take: number
  },
): Promise<{ ids: string[]; total: number }> {
  const havingOp = input.outstanding ? '>' : '<='
  const params: unknown[] = []
  let typeClause = ''
  if (input.type) {
    params.push(input.type)
    typeClause = `AND a.type = $${params.length}::"AccountType"`
  }

  const baseSql = `
    SELECT a.id, a.created_at
    FROM accounts a
    LEFT JOIN ledger_entries le ON le.account_id = a.id
    WHERE 1=1 ${typeClause}
    GROUP BY a.id, a.created_at
    HAVING COALESCE(SUM(le.debit - le.credit), 0) ${havingOp} 0
  `

  const countSql = `SELECT COUNT(*)::bigint AS count FROM (${baseSql}) t`
  const pageSql = `${baseSql} ORDER BY a.created_at DESC OFFSET $${params.length + 1} LIMIT $${params.length + 2}`

  const countRows = await prisma.$queryRawUnsafe<Array<{ count: bigint }>>(
    countSql,
    ...params,
  )
  const rows = await prisma.$queryRawUnsafe<Array<{ id: string }>>(
    pageSql,
    ...params,
    input.skip,
    input.take,
  )

  return {
    ids: rows.map((r) => r.id),
    total: Number(countRows[0]?.count ?? 0),
  }
}
