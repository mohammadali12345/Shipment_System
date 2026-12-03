import type { PrismaClient } from '@prisma/client'
import type { Permission } from '../../auth/permissions.js'
import { money } from '../../utils/decimal.js'

/**
 * Read-only history for the dashboard charts. Every number comes straight from stored records;
 * nothing is estimated or filled in. Each block is null when the person may not see it.
 */

const BUSINESS_TIME_ZONE = 'Asia/Beirut'

function businessDay(d: Date): string {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: BUSINESS_TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(d)
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? ''
  return `${get('year')}-${get('month')}-${get('day')}`
}

export interface DashboardAnalytics {
  days: string[]
  shipments: {
    perDay: Array<{ date: string; received: number; delivered: number }>
    byStatus: Array<{ status: string; count: number }>
    byMethod: Array<{ method: 'AIR' | 'SEA' | 'LAND'; count: number; weightKg: string }>
  } | null
  money: {
    currencies: Array<{
      code: string
      totalIn: string
      totalCosts: string
      days: Array<{ date: string; moneyIn: string; costs: string }>
    }>
  } | null
  /** Status breakdowns for the module overview bands. Counts only; each needs its module's read permission. */
  loads: { byStatus: Array<{ status: string; count: number }>; byMethod: Array<{ method: 'AIR' | 'SEA' | 'LAND'; count: number }> } | null
  receivings: { byStatus: Array<{ status: string; count: number }> } | null
  deliveries: { byStatus: Array<{ status: string; count: number }> } | null
  /** Expenses dated this calendar month (business time zone), not reversed, per office and currency. */
  expensesThisMonth: Array<{ office: string; code: string; amount: string; count: number }> | null
}

export async function getDashboardAnalytics(
  prisma: PrismaClient,
  permissions: Permission[],
  rangeDays: number,
): Promise<DashboardAnalytics> {
  const can = (p: Permission) => permissions.includes(p)
  const span = Math.min(Math.max(Math.trunc(rangeDays) || 30, 7), 90)
  const days: string[] = []
  for (let i = span - 1; i >= 0; i--) days.push(businessDay(new Date(Date.now() - i * 86400000)))
  const lookback = `${span + 1} days`

  const shipmentsP = can('shipments:read')
    ? (async () => {
        const [received, delivered, byStatus, byMethod] = await Promise.all([
          prisma.$queryRaw<Array<{ day: string; n: number }>>`
            SELECT to_char((s.received_at AT TIME ZONE 'Asia/Beirut')::date, 'YYYY-MM-DD') AS day, COUNT(*)::int AS n
            FROM shipments s
            WHERE s.archived_at IS NULL AND s.status <> 'DRAFT' AND s.received_at >= now() - ${lookback}::interval
            GROUP BY 1`,
          prisma.$queryRaw<Array<{ day: string; n: number }>>`
            SELECT to_char((d.delivered_at AT TIME ZONE 'Asia/Beirut')::date, 'YYYY-MM-DD') AS day, COUNT(*)::int AS n
            FROM deliveries d
            WHERE d.delivery_status = 'DELIVERED' AND d.delivered_at >= now() - ${lookback}::interval
            GROUP BY 1`,
          prisma.shipment.groupBy({
            by: ['status'],
            _count: { _all: true },
            where: { archivedAt: null, status: { not: 'DRAFT' } },
          }),
          prisma.shipment.groupBy({
            by: ['method'],
            _count: { _all: true },
            _sum: { weightKg: true },
            where: { archivedAt: null, status: { notIn: ['DRAFT', 'DELIVERED'] } },
          }),
        ])
        const at = (rows: Array<{ day: string; n: number }>, day: string) => Number(rows.find((r) => r.day === day)?.n ?? 0)
        return {
          perDay: days.map((date) => ({ date, received: at(received, date), delivered: at(delivered, date) })),
          byStatus: byStatus.map((r) => ({ status: r.status, count: r._count._all })),
          byMethod: byMethod.map((r) => ({
            method: r.method,
            count: r._count._all,
            weightKg: money(r._sum.weightKg?.toString() ?? '0').toFixed(3),
          })),
        }
      })()
    : Promise.resolve(null)

  // Same definitions as the 7-day money trend on Home (todayService.getMoneyTrend), over a longer range,
  // and kept per currency so amounts in different currencies are never added together.
  const moneyP = can('finance:sensitive')
    ? (async () => {
        const [inRows, costRows] = await Promise.all([
          prisma.$queryRaw<Array<{ day: string; code: string; amount: string }>>`
            SELECT to_char((le.occurred_at AT TIME ZONE 'Asia/Beirut')::date, 'YYYY-MM-DD') AS day, c.code, SUM(le.credit - le.debit)::text AS amount
            FROM ledger_entries le
            JOIN accounts a ON a.id = le.account_id AND a.type = 'CUSTOMER'
            JOIN currencies c ON c.id = le.currency_id
            WHERE le.occurred_at >= now() - ${lookback}::interval
              AND (le.type = 'COLLECTION' OR (le.type = 'PAYMENT' AND le.applies_to = 'SHIPPING'))
            GROUP BY 1, 2`,
          prisma.$queryRaw<Array<{ day: string; code: string; amount: string }>>`
            SELECT to_char(e.expense_date, 'YYYY-MM-DD') AS day, c.code, SUM(e.amount)::text AS amount
            FROM expenses e JOIN currencies c ON c.id = e.currency_id
            WHERE e.expense_date >= (now() - ${lookback}::interval)::date AND e.reversed_at IS NULL
            GROUP BY 1, 2`,
        ])
        const codes = [...new Set([...inRows, ...costRows].filter((r) => days.includes(r.day)).map((r) => r.code))].sort()
        const pick = (rows: typeof inRows, day: string, code: string) =>
          money(rows.find((r) => r.day === day && r.code === code)?.amount ?? '0')
        return {
          currencies: codes.map((code) => {
            let totalIn = money(0)
            let totalCosts = money(0)
            const series = days.map((date) => {
              const mi = pick(inRows, date, code)
              const co = pick(costRows, date, code)
              totalIn = totalIn.plus(mi)
              totalCosts = totalCosts.plus(co)
              return { date, moneyIn: mi.toFixed(2), costs: co.toFixed(2) }
            })
            return { code, totalIn: totalIn.toFixed(2), totalCosts: totalCosts.toFixed(2), days: series }
          }),
        }
      })()
    : Promise.resolve(null)

  const loadsP = can('loads:read')
    ? Promise.all([
        prisma.load.groupBy({ by: ['status'], _count: { _all: true } }),
        prisma.load.groupBy({ by: ['method'], _count: { _all: true }, where: { status: { not: 'CLOSED' } } }),
      ]).then(([st, me]) => ({
        byStatus: st.map((r) => ({ status: r.status, count: r._count._all })),
        byMethod: me.map((r) => ({ method: r.method, count: r._count._all })),
      }))
    : Promise.resolve(null)

  const receivingsP = can('receiving:read')
    ? prisma.receiving.groupBy({ by: ['status'], _count: { _all: true } }).then((rows) => ({
        byStatus: rows.map((r) => ({ status: r.status, count: r._count._all })),
      }))
    : Promise.resolve(null)

  const deliveriesP = can('deliveries:read')
    ? prisma.delivery.groupBy({ by: ['deliveryStatus'], _count: { _all: true } }).then((rows) => ({
        byStatus: rows.map((r) => ({ status: r.deliveryStatus, count: r._count._all })),
      }))
    : Promise.resolve(null)

  const monthStart = `${businessDay(new Date()).slice(0, 7)}-01`
  const expensesP = can('expenses:read')
    ? prisma.$queryRaw<Array<{ office: string; code: string; amount: string; n: number }>>`
        SELECT e.office::text AS office, c.code, SUM(e.amount)::text AS amount, COUNT(*)::int AS n
        FROM expenses e JOIN currencies c ON c.id = e.currency_id
        WHERE e.reversed_at IS NULL AND e.expense_date >= ${monthStart}::date
        GROUP BY 1, 2 ORDER BY 1, 2`.then((rows) =>
        rows.map((r) => ({ office: r.office, code: r.code, amount: money(r.amount).toFixed(2), count: Number(r.n) })),
      )
    : Promise.resolve(null)

  const [shipments, money_, loads, receivings, deliveries, expensesThisMonth] = await Promise.all([
    shipmentsP, moneyP, loadsP, receivingsP, deliveriesP, expensesP,
  ])
  return { days, shipments, money: money_, loads, receivings, deliveries, expensesThisMonth }
}
