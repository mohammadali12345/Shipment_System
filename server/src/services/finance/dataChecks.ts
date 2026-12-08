import type { PrismaClient } from '@prisma/client'

/**
 * Read-only reconciliation. It looks for money that does not add up and reports it; it never changes anything.
 * Run it from the Data Checks screen or `npm run data-checks --prefix server` (also meant for a nightly job).
 */

export type CheckSeverity = 'ERROR' | 'WARNING' | 'INFO'

export interface DataCheckResult {
  id: string
  title: string
  explanation: string
  severity: CheckSeverity
  count: number
  /** A few example rows (ids and short labels only, no personal data beyond business names). */
  examples: Array<Record<string, string>>
}

type Row = Record<string, unknown>
const str = (v: unknown) => (v == null ? '' : String(v))

async function check(
  prisma: PrismaClient,
  def: { id: string; title: string; explanation: string; severity: CheckSeverity },
  query: Promise<Row[]>,
  label: (r: Row) => Record<string, string>,
): Promise<DataCheckResult> {
  const rows = await query
  return { ...def, count: rows.length, examples: rows.slice(0, 5).map(label) }
}

export async function runDataChecks(prisma: PrismaClient) {
  const results = await Promise.all([
    check(prisma, {
      id: 'cashbox-negative', severity: 'ERROR', title: 'Cashbox below zero',
      explanation: 'A cashbox shows less than zero cash. Cash can never go below zero; money is missing from the records (for example an opening balance was never recorded).',
    }, prisma.$queryRaw<Row[]>`
      SELECT a.id, COALESCE(a.label, 'Cashbox') AS name, c.code, (SUM(le.debit) - SUM(le.credit))::text AS balance
      FROM accounts a JOIN currencies c ON c.id = a.currency_id JOIN ledger_entries le ON le.account_id = a.id
      WHERE a.type = 'INTERNAL' GROUP BY a.id, a.label, c.code HAVING SUM(le.debit) - SUM(le.credit) < 0`,
      (r) => ({ cashbox: str(r.name), balance: `${str(r.balance)} ${str(r.code)}` })),

    check(prisma, {
      id: 'party-out-of-range', severity: 'WARNING', title: 'Balance on the wrong side of zero',
      explanation: 'A merchant, employee or driver balance is on the opposite side to normal (for example we paid a merchant more than we owed, or a driver holds negative cash).',
    }, prisma.$queryRaw<Row[]>`
      SELECT a.id, a.type::text AS type, a.purpose::text AS purpose, COALESCE(m.name, e.name, d.name, '') AS name, (SUM(le.debit) - SUM(le.credit))::text AS balance
      FROM accounts a JOIN ledger_entries le ON le.account_id = a.id
      LEFT JOIN merchants m ON m.id = a.merchant_id LEFT JOIN employees e ON e.id = a.employee_id LEFT JOIN drivers d ON d.id = a.driver_id
      WHERE a.type IN ('MERCHANT', 'EMPLOYEE', 'DRIVER')
      GROUP BY a.id, a.type, a.purpose, m.name, e.name, d.name
      HAVING (a.purpose = 'DRIVER_EARNINGS' AND SUM(le.debit) - SUM(le.credit) > 0)
          OR (a.purpose <> 'DRIVER_EARNINGS' AND SUM(le.debit) - SUM(le.credit) < 0)`,
      (r) => ({ account: `${str(r.type)} ${str(r.name)}`.trim(), balance: str(r.balance) })),

    check(prisma, {
      id: 'customer-credit', severity: 'INFO', title: 'Customers holding credit',
      explanation: 'A customer has paid more than they owe. This is allowed when recorded on purpose; it is listed so nobody forgets it.',
    }, prisma.$queryRaw<Row[]>`
      SELECT a.id, cu.name, c.code, (SUM(le.credit) - SUM(le.debit))::text AS credit
      FROM accounts a JOIN customers cu ON cu.id = a.customer_id JOIN currencies c ON c.id = a.currency_id JOIN ledger_entries le ON le.account_id = a.id
      WHERE a.type = 'CUSTOMER' GROUP BY a.id, cu.name, c.code HAVING SUM(le.credit) - SUM(le.debit) > 0`,
      (r) => ({ customer: str(r.name), credit: `${str(r.credit)} ${str(r.code)}` })),

    check(prisma, {
      id: 'delivery-collected-mismatch', severity: 'ERROR', title: 'Delivery collected amount does not match its collections',
      explanation: 'The amount shown as collected on a delivery differs from the total of its collections that were not reversed.',
    }, prisma.$queryRaw<Row[]>`
      SELECT d.id, d.delivery_number, d.amount_collected::text AS shown, COALESCE(SUM(c.amount) FILTER (WHERE c.reversed_at IS NULL), 0)::text AS actual
      FROM deliveries d LEFT JOIN collections c ON c.delivery_id = d.id
      GROUP BY d.id, d.delivery_number, d.amount_collected
      HAVING d.amount_collected > COALESCE(SUM(c.amount) FILTER (WHERE c.reversed_at IS NULL), 0)`,
      (r) => ({ delivery: str(r.delivery_number) || str(r.id), shown: str(r.shown), actual: str(r.actual) })),

    check(prisma, {
      id: 'collection-without-ledger', severity: 'ERROR', title: 'Collection without its ledger entry',
      explanation: 'A collection that was not reversed has no matching credit on the customer account.',
    }, prisma.$queryRaw<Row[]>`
      SELECT c.id, c.collection_number FROM collections c
      LEFT JOIN (
        -- Door goods money is posted as a goods PAYMENT under the collection (review 8 Dec 2026).
        SELECT le.reference_id, SUM(le.credit) AS credited FROM ledger_entries le
        WHERE le.reference_type = 'COLLECTION' AND le.type IN ('COLLECTION', 'ADVANCE', 'PAYMENT')
        GROUP BY le.reference_id
      ) posted ON posted.reference_id = c.id
      WHERE c.reversed_at IS NULL AND COALESCE(posted.credited, 0) <> c.amount`,
      (r) => ({ collection: str(r.collection_number) })),

    check(prisma, {
      id: 'reversal-not-balanced', severity: 'ERROR', title: 'Reversal does not cancel the original',
      explanation: 'For every reversal, the cancelling entries must exactly cancel the original entries on each account.',
    }, prisma.$queryRaw<Row[]>`
      SELECT r.reversal_number, le.account_id::text AS account, SUM(le.debit - le.credit)::text AS net
      FROM financial_reversals r JOIN ledger_entries le ON le.reversal_id = r.id
      GROUP BY r.reversal_number, le.account_id HAVING SUM(le.debit - le.credit) <> 0`,
      (r) => ({ reversal: str(r.reversal_number), net: str(r.net) })),

    check(prisma, {
      id: 'goods-posting-mismatch', severity: 'ERROR', title: 'Goods funding flags and postings disagree',
      explanation: 'A receiving says goods money was posted but no goods charge exists, or the other way round.',
    }, prisma.$queryRaw<Row[]>`
      SELECT r.id, r.receiving_number FROM receivings r
      WHERE (r.goods_responsibility = 'COMPANY_ADVANCES' AND r.goods_posted_at IS NOT NULL AND NOT EXISTS (
              SELECT 1 FROM ledger_entries le WHERE le.reference_type = 'RECEIVING' AND le.reference_id = r.id AND le.type = 'GOODS_CHARGE' AND le.reversal_id IS NULL))
         OR (r.goods_posted_at IS NULL AND EXISTS (
              SELECT 1 FROM ledger_entries le WHERE le.reference_type = 'RECEIVING' AND le.reference_id = r.id AND le.type = 'GOODS_CHARGE' AND le.reversal_id IS NULL))`,
      (r) => ({ receiving: str(r.receiving_number) })),

    check(prisma, {
      id: 'currency-mismatch', severity: 'ERROR', title: 'Ledger entry in a different currency than its account',
      explanation: 'Currencies must never be mixed on one account.',
    }, prisma.$queryRaw<Row[]>`
      SELECT le.entry_number, a.id::text AS account FROM ledger_entries le JOIN accounts a ON a.id = le.account_id WHERE le.currency_id <> a.currency_id LIMIT 50`,
      (r) => ({ entry: str(r.entry_number) })),

    check(prisma, {
      id: 'cash-count-waiting', severity: 'WARNING', title: 'Cash count difference waiting for approval',
      explanation: 'A cash count found a difference that nobody has approved or rejected yet.',
    }, prisma.$queryRaw<Row[]>`
      SELECT cc.count_number, cc.difference::text AS difference, to_char(cc.counted_at, 'YYYY-MM-DD') AS day FROM cash_counts cc WHERE cc.status = 'PENDING_APPROVAL'`,
      (r) => ({ count: str(r.count_number), difference: str(r.difference), day: str(r.day) })),

    check(prisma, {
      id: 'driver-cash-old', severity: 'INFO', title: 'Drivers holding cash for a long time',
      explanation: 'A driver has held company cash for more than 3 days without a hand over.',
    }, prisma.$queryRaw<Row[]>`
      SELECT dr.name, (SUM(le.debit) - SUM(le.credit))::text AS held
      FROM accounts a JOIN drivers dr ON dr.id = a.driver_id JOIN ledger_entries le ON le.account_id = a.id
      WHERE a.type = 'DRIVER' AND a.purpose = 'MAIN'
      GROUP BY dr.name HAVING SUM(le.debit) - SUM(le.credit) > 0
         AND COALESCE(MAX(le.occurred_at) FILTER (WHERE le.type = 'HANDOVER'), 'epoch'::timestamptz) < now() - interval '3 days'`,
      (r) => ({ driver: str(r.name), held: str(r.held) })),
  ])

  const bad = results.filter((r) => r.count > 0)
  return {
    ranAt: new Date().toISOString(),
    summary: {
      errors: bad.filter((r) => r.severity === 'ERROR').length,
      warnings: bad.filter((r) => r.severity === 'WARNING').length,
      info: bad.filter((r) => r.severity === 'INFO').length,
      checks: results.length,
    },
    checks: results,
  }
}
