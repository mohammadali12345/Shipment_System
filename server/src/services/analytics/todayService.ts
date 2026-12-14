import { currencyCodeMap } from '../../utils/responseCache.js'
import type { PrismaClient, UserRole } from '@prisma/client'
import type { Permission } from '../../auth/permissions.js'
import { goodsMoneyHidden } from '../../auth/moneyVisibility.js'
import { depotTasks } from '../operations/depotViews.js'
import { money } from '../../utils/decimal.js'
import { getAccountBalancesBatch } from '../finance/accountBalance.js'
import { getDriverMoney } from '../finance/driverMoney.js'
import { customerTransferFees, startOfBusinessMonth } from './transferFees.js'
import { businessDate, dbDateFromDay } from '../../utils/businessDay.js'

type CurrencyAmount = { code: string; amount: string }

function addTo(map: Map<string, ReturnType<typeof money>>, code: string, amount: string | number) {
  map.set(code, (map.get(code) ?? money(0)).plus(amount))
}

function toLines(map: Map<string, ReturnType<typeof money>>, keepZero = false): CurrencyAmount[] {
  return [...map.entries()]
    .filter(([, amount]) => keepZero || amount.gt(0))
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([code, amount]) => ({ code, amount: amount.toFixed(2) }))
}

const BUSINESS_TIME_ZONE = 'Asia/Beirut'

/** `YYYY-MM-DD` for a moment, as a calendar day in the business time zone. */
export function businessDay(d: Date): string {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: BUSINESS_TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(d)
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? ''
  return `${get('year')}-${get('month')}-${get('day')}`
}

/** The moment today began in the business time zone. */
export function startOfBusinessDay(now = new Date()): Date {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: BUSINESS_TIME_ZONE, hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).formatToParts(now)
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? 0)
  return new Date(now.getTime() - ((get('hour') * 60 + get('minute')) * 60 + get('second')) * 1000)
}

/**
 * Money in (shipping received) and costs for each of the last 7 days, for one currency.
 * Shows the currency with the most activity and says when others are not shown.
 */
export async function getMoneyTrend(prisma: PrismaClient) {
  const days: string[] = []
  for (let i = 6; i >= 0; i--) days.push(businessDay(new Date(Date.now() - i * 86400000)))

  const [inRows, costRows] = await Promise.all([
    prisma.$queryRaw<Array<{ day: string; code: string; amount: string }>>`
      SELECT day, code, SUM(amount)::text AS amount FROM (
        SELECT to_char((le.occurred_at AT TIME ZONE 'Asia/Beirut')::date, 'YYYY-MM-DD') AS day, c.code, le.credit - le.debit AS amount
        FROM ledger_entries le
        JOIN accounts a ON a.id = le.account_id AND a.type = 'CUSTOMER'
        JOIN currencies c ON c.id = le.currency_id
        WHERE le.occurred_at >= now() - interval '8 days'
          AND (le.type = 'COLLECTION' OR (le.type = 'PAYMENT' AND le.applies_to = 'SHIPPING'))
        UNION ALL
        -- A transfer fee the customer bore is charged back and counted when paid: take it off (review 8 Dec 2026).
        SELECT to_char((fee.occurred_at AT TIME ZONE 'Asia/Beirut')::date, 'YYYY-MM-DD'), c.code, -fee.debit
        FROM ledger_entries fee
        JOIN accounts a ON a.id = fee.account_id AND a.type = 'CUSTOMER'
        JOIN ledger_entries p ON p.id = fee.reference_id AND p.type = 'PAYMENT' AND p.applies_to = 'SHIPPING'
        JOIN currencies c ON c.id = fee.currency_id
        WHERE fee.occurred_at >= now() - interval '8 days' AND fee.type = 'ADDITIONAL_FEE' AND fee.reference_type = 'MANUAL'
          AND fee.reversal_id IS NULL AND fee.reverses_entry_id IS NULL
      ) x GROUP BY 1, 2`,
    prisma.$queryRaw<Array<{ day: string; code: string; amount: string }>>`
      SELECT to_char(e.expense_date, 'YYYY-MM-DD') AS day, c.code, SUM(e.amount)::text AS amount
      FROM expenses e JOIN currencies c ON c.id = e.currency_id
      WHERE e.expense_date >= (now() - interval '8 days')::date AND e.reversed_at IS NULL
      GROUP BY 1, 2`,
  ])

  const weight = new Map<string, number>()
  for (const r of [...inRows, ...costRows]) if (days.includes(r.day)) weight.set(r.code, (weight.get(r.code) ?? 0) + Number(r.amount))
  const ranked = [...weight.entries()].sort((a, b) => b[1] - a[1])
  const currency = ranked[0]?.[0] ?? 'USD'
  const pick = (rows: typeof inRows, day: string) => money(rows.find((r) => r.day === day && r.code === currency)?.amount ?? '0').toFixed(2)
  return {
    currency,
    otherCurrenciesHaveActivity: ranked.length > 1,
    days: days.map((day) => ({ date: day, moneyIn: pick(inRows, day), costs: pick(costRows, day) })),
  }
}

/**
 * What each person needs to see first. Everything here is read-only and limited by permission:
 * a block is only returned to someone who may open the pages it links to.
 */
export async function getTodayOverview(
  prisma: PrismaClient,
  role: UserRole,
  permissions: Permission[],
) {
  const can = (p: Permission) => permissions.includes(p)

  // Turkey's block is for the people who receive goods in Turkey. Lebanon staff can look up
  // shipments and loads, but their first screen is Lebanon's work.
  const turkeyP =
    can('receiving:read')
      ? (async () => {
          const todayStart = startOfBusinessDay()
          const [receivingsWaiting, shipmentsWaitingForLoad, loadsBeingPrepared, loadsOnTheWay, receivedToday, shipmentsCreatedToday] = await Promise.all([
            prisma.receiving.count({ where: { status: { in: ['RECEIVED', 'WAITING_FOR_SHIPMENT'] }, shipment: { is: null } } }),
            prisma.shipment.count({ where: { status: 'WAITING_FOR_LOAD', loadId: null, archivedAt: null } }),
            prisma.load.count({ where: { status: { in: ['PREPARING', 'LOADING'] } } }),
            prisma.load.count({ where: { status: 'ON_THE_WAY' } }),
            prisma.receiving.count({ where: { receivedAt: { gte: todayStart } } }),
            prisma.shipment.count({ where: { createdAt: { gte: todayStart }, archivedAt: null } }),
          ])
          return { receivingsWaiting, shipmentsWaitingForLoad, loadsBeingPrepared, loadsOnTheWay, doneToday: { goodsReceived: receivedToday, shipmentsCreated: shipmentsCreatedToday } }
        })()
      : null

  const lebanonP =
    can('arrival:read')
      ? (async () => {
          const todayStart = startOfBusinessDay()
          const [loadsToProcess, deliveriesWithoutDriver, deliveriesOut, deliveriesFailed, unpaid, deliveredToday, paidToday, handoversToday] = await Promise.all([
            prisma.load.count({ where: { status: 'ARRIVED', arrivalProcessedAt: null } }),
            prisma.delivery.count({ where: { deliveryStatus: 'READY', driverId: null } }),
            prisma.delivery.count({ where: { deliveryStatus: { in: ['ASSIGNED', 'OUT_FOR_DELIVERY', 'DELAYED', 'RESCHEDULED'] } } }),
            prisma.delivery.count({ where: { deliveryStatus: 'FAILED' } }),
            prisma.delivery.findMany({
              where: { paymentStatus: { in: ['UNPAID', 'PARTIAL'] }, deliveryStatus: { notIn: ['FAILED', 'CANCELLED', 'RETURNED'] } },
              select: { amountDue: true, amountCollected: true, currency: { select: { code: true } } },
            }),
            prisma.delivery.count({ where: { deliveryStatus: 'DELIVERED', deliveredAt: { gte: todayStart } } }),
            prisma.collection.groupBy({ by: ['currencyId'], where: { collectedAt: { gte: todayStart }, reversedAt: null }, _sum: { amount: true } }),
            prisma.handover.count({ where: { handedOverAt: { gte: todayStart } } }),
          ])
          const codeOf = await currencyCodeMap(prisma)
          const paid = new Map<string, ReturnType<typeof money>>()
          for (const p of paidToday) addTo(paid, codeOf.get(p.currencyId) ?? '?', p._sum.amount?.toString() ?? '0')
          const awaiting = new Map<string, ReturnType<typeof money>>()
          for (const d of unpaid) {
            addTo(awaiting, d.currency.code, money(d.amountDue.toString()).minus(d.amountCollected.toString()).toFixed(2))
          }
          return {
            loadsToProcess,
            deliveriesWithoutDriver,
            deliveriesOut,
            deliveriesFailed,
            customersStillToPay: toLines(awaiting),
            doneToday: { deliveriesDelivered: deliveredToday, paymentsReceived: toLines(paid), handOvers: handoversToday },
          }
        })()
      : null

  const driversP = can('handovers:read')
    ? (async () => {
        const all = await prisma.driver.findMany({ select: { id: true, name: true } })
        const holding = new Map<string, ReturnType<typeof money>>()
        const missing = new Map<string, ReturnType<typeof money>>()
        const weOwe = new Map<string, ReturnType<typeof money>>()
        let driversHolding = 0
        const moneyOfDrivers = await Promise.all(all.map((driver) => getDriverMoney(prisma, driver.id)))
        for (const m of moneyOfDrivers) {
          const code = m.currency?.code ?? 'USD'
          if (money(m.cashHeld).gt(0)) {
            driversHolding += 1
            addTo(holding, code, m.cashHeld)
          }
          addTo(missing, code, m.shortage)
          addTo(weOwe, code, m.earningsOwed)
        }
        return {
          driversHolding,
          cashHeld: toLines(holding),
          missingMoney: toLines(missing),
          weOweDrivers: toLines(weOwe),
        }
      })()
    : null

  const moneyP = can('finance:sensitive')
    ? (async () => {
        const accounts = await prisma.account.findMany({
          where: { OR: [{ type: 'CUSTOMER' }, { type: 'MERCHANT' }, { type: 'EMPLOYEE' }, { type: 'INTERNAL' }, { purpose: 'DRIVER_ADVANCE' }] },
          include: { currency: true },
        })
        const balances = await getAccountBalancesBatch(prisma, accounts.map((a) => a.id))
        const customersOweUs = new Map<string, ReturnType<typeof money>>()
        const weOweMerchants = new Map<string, ReturnType<typeof money>>()
        const advances = new Map<string, ReturnType<typeof money>>()
        const cashboxes: Array<{ id: string; name: string; currency: string; balance: string }> = []
        for (const a of accounts) {
          const bal = money(balances.get(a.id)?.balance ?? '0')
          if (a.type === 'CUSTOMER' && bal.gt(0)) addTo(customersOweUs, a.currency.code, bal.toFixed(2))
          else if (a.type === 'MERCHANT' && bal.gt(0)) addTo(weOweMerchants, a.currency.code, bal.toFixed(2))
          else if ((a.type === 'EMPLOYEE' || a.purpose === 'DRIVER_ADVANCE') && bal.gt(0)) addTo(advances, a.currency.code, bal.toFixed(2))
          else if (a.type === 'INTERNAL') {
            cashboxes.push({ id: a.id, name: a.label?.trim() || 'Cashbox', currency: a.currency.code, balance: bal.toFixed(2) })
          }
        }
        const trend = await getMoneyTrend(prisma)
        return {
          trend,
          customersOweUs: toLines(customersOweUs),
          weOweMerchants: toLines(weOweMerchants),
          advancesOwedToUs: toLines(advances),
          cashboxes,
        }
      })()
    : null

  // Costs this month. Each office sees its own; owner, admin and finance see both.
  const costsP = can('expenses:read')
    ? (async () => {
        const from = startOfBusinessMonth()
        const rows = await prisma.expense.groupBy({
          by: ['office', 'currencyId'],
          where: {
            expenseDate: { gte: dbDateFromDay(businessDate(from)) },
            reversedAt: null,
            ...(role === 'TURKEY_OPERATIONS' ? { office: 'TURKEY' as const } : {}),
            ...(role === 'LEBANON_OPERATIONS' ? { office: 'LEBANON' as const } : {}),
          },
          _sum: { amount: true },
        })
        const code = await currencyCodeMap(prisma)
        const byOffice = { TURKEY: new Map<string, ReturnType<typeof money>>(), LEBANON: new Map<string, ReturnType<typeof money>>(), COMPANY: new Map<string, ReturnType<typeof money>>() }
        for (const r of rows) addTo(byOffice[r.office], code.get(r.currencyId) ?? '?', r._sum.amount?.toString() ?? '0')
        return {
          turkey: toLines(byOffice.TURKEY),
          lebanon: toLines(byOffice.LEBANON),
          company: toLines(byOffice.COMPANY),
        }
      })()
    : null

  // Today's income, expenses and net — for Finance and anyone with expenses:read.
  // Depot staff record their own expenses but never see company income or net (owner, 10 Dec 2026).
  const todayFinanceP = can('expenses:read') && !goodsMoneyHidden(permissions)
    ? (async () => {
        const todayStart = startOfBusinessDay()
        const [incomeRows, expenseRows, fees] = await Promise.all([
          // Income: shipping money received today (delivery collections net of reversals, plus shipping payments).
          // Goods money and driver advances are not income (finance review 8 Dec 2026).
          prisma.ledgerEntry.groupBy({
            by: ['currencyId', 'type', 'appliesTo'],
            where: { account: { type: 'CUSTOMER' }, type: { in: ['COLLECTION', 'PAYMENT'] }, occurredAt: { gte: todayStart } },
            _sum: { credit: true, debit: true },
          }),
          // Expenses recorded today
          prisma.expense.groupBy({
            by: ['currencyId'],
            where: {
              expenseDate: dbDateFromDay(businessDate(todayStart)),
              reversedAt: null,
              ...(role === 'TURKEY_OPERATIONS' ? { office: 'TURKEY' as const } : {}),
              ...(role === 'LEBANON_OPERATIONS' ? { office: 'LEBANON' as const } : {}),
            },
            _sum: { amount: true },
          }),
          customerTransferFees(prisma, { gte: todayStart }),
        ])
        const codeOf = await currencyCodeMap(prisma)
        const income = new Map<string, ReturnType<typeof money>>()
        const expenses = new Map<string, ReturnType<typeof money>>()
        for (const r of incomeRows) {
          if (r.type === 'PAYMENT' && r.appliesTo !== 'SHIPPING') continue
          addTo(income, codeOf.get(r.currencyId) ?? '?', money(r._sum.credit?.toString() ?? '0').minus(r._sum.debit?.toString() ?? '0').toString())
        }
        for (const f of fees) addTo(income, codeOf.get(f.currencyId) ?? '?', f.amount.negated().toString())
        for (const r of expenseRows) addTo(expenses, codeOf.get(r.currencyId) ?? '?', r._sum.amount?.toString() ?? '0')
        // Net per currency: income − expenses (can be negative)
        const allCodes = new Set([...income.keys(), ...expenses.keys()])
        const net: CurrencyAmount[] = [...allCodes].sort().map((code) => ({
          code,
          amount: (income.get(code) ?? money(0)).minus(expenses.get(code) ?? money(0)).toFixed(2),
        }))
        return {
          income: toLines(income, true),
          expenses: toLines(expenses, true),
          net,
        }
      })()
    : null

  // The six sections do not depend on each other: ask for them all at once (each round trip to a far database is slow).
  const [turkey, lebanon, drivers, money_, costs, todayFinance] = await Promise.all([turkeyP, lebanonP, driversP, moneyP, costsP, todayFinanceP])
  return { role, turkey, lebanon, drivers, money: money_, costsThisMonth: costs, todayFinance }
}

export type AppAlert = { id: string; level: 'danger' | 'warning' | 'info'; text: string; to: string }

/**
 * Real alerts for the bell, worked out from live data and limited by permission.
 * Nothing here is invented: every line is a count of records that need a person.
 */
export async function getAlerts(prisma: PrismaClient, role: UserRole, permissions: Permission[], userId?: string): Promise<AppAlert[]> {
  if (role === 'DRIVER' || role === 'CUSTOMER') return []
  const can = (p: Permission) => permissions.includes(p)
  const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`
  const twoDaysAgo = new Date(Date.now() - 2 * 86400000)

  // The five groups of alerts do not depend on each other: they are worked out at the same time and joined in order.
  const group = async (work: (alerts: AppAlert[]) => Promise<void>) => {
    const out: AppAlert[] = []
    await work(out)
    return out
  }
  const groups = await Promise.all([
    group(async (alerts) => {
    if (can('finance:read')) {
      const notices = await prisma.paymentNotice.count({ where: { status: 'PENDING' } })
      if (notices > 0) alerts.push({ id: 'payment-notices', level: 'warning', text: `${plural(notices, 'customer payment waits', 'customer payments wait')} to be checked`, to: '/payment-notices' })
    }
    }),
    group(async (alerts) => {
    if (can('receiving:read')) {
      const waiting = await prisma.receiving.count({
        where: { status: { in: ['RECEIVED', 'WAITING_FOR_SHIPMENT'] }, shipment: { is: null }, receivedAt: { lt: twoDaysAgo } },
      })
      if (waiting > 0) alerts.push({ id: 'goods-waiting', level: 'warning', text: `${plural(waiting, 'delivery of goods has', 'deliveries of goods have')} waited over 2 days for a shipment`, to: '/work/turkey?queue=no-shipment' })
    }
    }),
    group(async (alerts) => {
    if (can('arrival:read')) {
      const toProcess = await prisma.load.count({ where: { status: 'ARRIVED', arrivalProcessedAt: null } })
      if (toProcess > 0) alerts.push({ id: 'loads-arrived', level: 'warning', text: `${plural(toProcess, 'load has', 'loads have')} arrived and not been processed`, to: '/work/lebanon?queue=to-check-in' })
      const notReady = await prisma.load.count({ where: { status: { in: ['ARRIVED', 'UNLOADING'] }, arrivalProcessedAt: { not: null } } })
      if (notReady > 0) alerts.push({ id: 'loads-not-ready', level: 'warning', text: `${plural(notReady, 'load is', 'loads are')} checked in but not yet Ready for Delivery`, to: '/work/lebanon?queue=to-unload' })
      // Depot: missing goods, loads not verified, late loads and deliveries, returned goods (same counts as the Depot page).
      for (const t of await depotTasks(prisma, permissions, userId)) if (t.alert) alerts.push({ id: `depot-${t.key}`, ...t.alert, to: t.to })
    }
    }),
    group(async (alerts) => {
    if (can('deliveries:read')) {
      const [noDriver, failed] = await Promise.all([
        prisma.delivery.count({ where: { deliveryStatus: 'READY', driverId: null } }),
        prisma.delivery.count({ where: { deliveryStatus: 'FAILED' } }),
      ])
      if (noDriver > 0) alerts.push({ id: 'no-driver', level: 'warning', text: `${plural(noDriver, 'delivery has', 'deliveries have')} no driver yet`, to: '/deliveries?tab=ready&assignment=unassigned' })
      if (failed > 0) alerts.push({ id: 'failed', level: 'danger', text: `${plural(failed, 'delivery', 'deliveries')} failed and need a new plan`, to: '/deliveries?tab=failed' })
    }
    }),
    group(async (alerts) => {
    if (can('handovers:read')) {
      const drivers = await prisma.driver.findMany({ select: { id: true, name: true } })
      let stale = 0
      let missing = 0
      // Every driver is looked at at the same time (one after another is slow on a far database).
      await Promise.all(drivers.map(async (d) => {
        const m = await getDriverMoney(prisma, d.id)
        if (money(m.shortage).gt(0)) missing += 1
        if (money(m.cashHeld).gt(0)) {
          const last = await prisma.handover.findFirst({ where: { driverId: d.id }, orderBy: { handedOverAt: 'desc' }, select: { handedOverAt: true } })
          if (!last || Date.now() - last.handedOverAt.getTime() > 3 * 86400000) stale += 1
        }
      }))
      if (missing > 0) alerts.push({ id: 'money-missing', level: 'danger', text: `${plural(missing, 'driver has', 'drivers have')} money recorded as missing`, to: '/hand-over' })
      if (stale > 0) alerts.push({ id: 'cash-stale', level: 'warning', text: `${plural(stale, 'driver has', 'drivers have')} held cash for more than 3 days`, to: '/hand-over' })
    }
    }),
    group(async (alerts) => {
    if (can('finance:sensitive')) {
      const accounts = await prisma.account.findMany({ where: { type: 'CUSTOMER', customer: { creditLimit: { not: null }, deletedAt: null } }, include: { customer: true } })
      const balances = await getAccountBalancesBatch(prisma, accounts.map((a) => a.id))
      const over = accounts.filter((a) => a.customer?.creditLimit && money(balances.get(a.id)?.balance ?? '0').gt(a.customer.creditLimit.toString())).length
      if (over > 0) alerts.push({ id: 'over-limit', level: 'warning', text: `${plural(over, 'customer is', 'customers are')} over their limit`, to: '/debts' })
    }
    }),
  ])
  return groups.flat()
}
