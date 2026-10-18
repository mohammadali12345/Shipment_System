import type { PrismaClient } from '@prisma/client'

/** Customers with positive outstanding balance in ANY currency (ledger grouped per currency). */
export async function getOutstandingCustomerIds(prisma: PrismaClient): Promise<string[]> {
  const rows = await prisma.$queryRaw<Array<{ customer_id: string }>>`
    SELECT DISTINCT a.customer_id
    FROM accounts a
    INNER JOIN ledger_entries le ON le.account_id = a.id
    WHERE a.customer_id IS NOT NULL
      AND a.type = 'CUSTOMER'
    GROUP BY a.customer_id, le.currency_id
    HAVING COALESCE(SUM(le.debit), 0) - COALESCE(SUM(le.credit), 0) > 0
  `
  return rows.map((r) => r.customer_id)
}
