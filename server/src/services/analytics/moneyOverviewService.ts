import type { PrismaClient } from '@prisma/client'
import { money } from '../../utils/decimal.js'
import { getAccountBalancesBatch } from '../finance/accountBalance.js'
import { listDriverMoneyOverview } from '../finance/driverFinance.js'
import { customerTransferFees, startOfBusinessMonth } from './transferFees.js'
import { businessDate, dbDateFromDay } from '../../utils/businessDay.js'

type Line = { code: string; amount: string }
type Sum = Map<string, ReturnType<typeof money>>

const add = (map: Sum, code: string, amount: string | number) => map.set(code, (map.get(code) ?? money(0)).plus(amount))
const lines = (map: Sum): Line[] =>
  [...map.entries()]
    .filter(([, v]) => !v.eq(0))
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([code, v]) => ({ code, amount: v.toFixed(2) }))

/**
 * One read-only snapshot that answers the owner's money questions in plain terms.
 * Nothing here changes data. Customer money, merchant money and company income stay separate.
 */
export async function getMoneyOverview(prisma: PrismaClient) {
  const accounts = await prisma.account.findMany({
    where: { OR: [{ type: 'CUSTOMER' }, { type: 'MERCHANT' }, { type: 'EMPLOYEE' }, { type: 'INTERNAL' }, { purpose: 'DRIVER_ADVANCE' }] },
    include: { currency: true, customer: true, merchant: true },
  })
  const balances = await getAccountBalancesBatch(prisma, accounts.map((a) => a.id))
  const balanceOf = (id: string) => money(balances.get(id)?.balance ?? '0')

  // Money customers owe us (shipping and goods kept in one balance per customer, as in the ledger).
  const customersOwe: Sum = new Map()
  const customerRows: Array<{ id: string; code: string; name: string; currency: string; amount: string; limit: string | null; overLimit: boolean; status: string }> = []
  // Money we owe merchants.
  const merchantsOwed: Sum = new Map()
  // Customers who paid more than they owed. The company holds this money for them.
  const customerCredit: Sum = new Map()
  let customerCreditCount = 0
  const merchantRows: Array<{ id: string; code: string; name: string; currency: string; amount: string }> = []
  const advances: Sum = new Map()
  const cashboxes: Array<{ id: string; name: string; currency: string; balance: string }> = []

  for (const a of accounts) {
    const bal = balanceOf(a.id)
    const code = a.currency.code
    if (a.type === 'CUSTOMER' && a.customer && bal.gt(0)) {
      add(customersOwe, code, bal.toFixed(2))
      const limit = a.customer.creditLimit ? money(a.customer.creditLimit.toString()) : null
      customerRows.push({
        id: a.customer.id, code: a.customer.code, name: a.customer.name, currency: code, amount: bal.toFixed(2),
        limit: limit ? limit.toFixed(2) : null, overLimit: Boolean(limit && bal.gt(limit)), status: a.customer.status,
      })
    } else if (a.type === 'CUSTOMER' && bal.lt(0)) {
      add(customerCredit, code, bal.abs().toFixed(2))
      customerCreditCount += 1
    } else if (a.type === 'MERCHANT' && a.merchant && bal.gt(0)) {
      add(merchantsOwed, code, bal.toFixed(2))
      merchantRows.push({ id: a.merchant.id, code: a.merchant.code, name: a.merchant.name, currency: code, amount: bal.toFixed(2) })
    } else if ((a.type === 'EMPLOYEE' || a.purpose === 'DRIVER_ADVANCE') && bal.gt(0)) {
      add(advances, code, bal.toFixed(2))
    } else if (a.type === 'INTERNAL') {
      cashboxes.push({ id: a.id, name: a.label?.trim() || 'Cashbox', currency: code, balance: bal.toFixed(2) })
    }
  }
  const byAmountDesc = <T extends { amount: string }>(x: T[]) => x.sort((p, q) => Number(q.amount) - Number(p.amount))

  // Drivers: cash they hold, money missing, earnings we have not paid.
  const driverOverview = (await listDriverMoneyOverview(prisma)).data
  const holding: Sum = new Map()
  const missing: Sum = new Map()
  const weOweDrivers: Sum = new Map()
  const driverRows: Array<{ id: string; name: string; currency: string; holding: string; missing: string; earnings: string; lastHandover: string | null }> = []
  for (const row of driverOverview) {
    const code = row.money.currency?.code ?? 'USD'
    add(holding, code, row.money.cashHeld)
    add(missing, code, row.money.shortage)
    add(weOweDrivers, code, row.money.earningsOwed)
    if (money(row.money.cashHeld).gt(0) || money(row.money.shortage).gt(0)) {
      driverRows.push({
        id: row.driver.id, name: row.driver.name, currency: code, holding: row.money.cashHeld,
        missing: row.money.shortage, earnings: row.money.earningsOwed, lastHandover: row.lastHandover?.handedOverAt?.toString() ?? null,
      })
    }
  }

  // This month: money in from shipping vs costs. Goods money is shown apart and is never income.
  const now = new Date()
  const from = startOfBusinessMonth(now)
  const [ledgerRows, expenseRows, currencies, fees] = await Promise.all([
    prisma.ledgerEntry.groupBy({
      by: ['currencyId', 'type', 'appliesTo'],
      where: { account: { type: 'CUSTOMER' }, type: { in: ['COLLECTION', 'PAYMENT'] }, occurredAt: { gte: from } },
      _sum: { credit: true, debit: true },
    }),
    prisma.expense.groupBy({ by: ['currencyId'], where: { expenseDate: { gte: dbDateFromDay(businessDate(from)) }, reversedAt: null }, _sum: { amount: true } }),
    prisma.currency.findMany(),
    customerTransferFees(prisma, { gte: from }),
  ])
  const code = new Map(currencies.map((c) => [c.id, c.code]))
  const moneyIn: Sum = new Map()
  const goodsIn: Sum = new Map()
  const costs: Sum = new Map()
  for (const r of ledgerRows) {
    const c = code.get(r.currencyId) ?? '?'
    const amount = money(r._sum.credit?.toString() ?? '0').minus(r._sum.debit?.toString() ?? '0').toString()
    if (r.type === 'COLLECTION' || r.appliesTo === 'SHIPPING') add(moneyIn, c, amount)
    else if (r.appliesTo === 'GOODS') add(goodsIn, c, amount)
  }
  for (const f of fees) add(moneyIn, code.get(f.currencyId) ?? '?', f.amount.negated().toString())
  for (const r of expenseRows) add(costs, code.get(r.currencyId) ?? '?', r._sum.amount?.toString() ?? '0')
  const profit: Sum = new Map()
  for (const c of new Set([...moneyIn.keys(), ...costs.keys()])) {
    profit.set(c, (moneyIn.get(c) ?? money(0)).minus(costs.get(c) ?? money(0)))
  }

  // Things that need a person's attention.
  const alerts: Array<{ id: string; level: 'warning' | 'danger' | 'info'; text: string; to: string }> = []
  const over = customerRows.filter((c) => c.overLimit)
  if (over.length) alerts.push({ id: 'over-limit', level: 'warning', text: `${over.length} customer${over.length === 1 ? ' is' : 's are'} over their limit`, to: '/debts' })
  const held = customerRows.filter((c) => c.status === 'ON_HOLD' || c.status === 'BLOCKED')
  if (held.length) alerts.push({ id: 'held-owing', level: 'info', text: `${held.length} customer${held.length === 1 ? '' : 's'} on hold still owe money`, to: '/debts' })
  const missingTotal = [...missing.values()].reduce((s, v) => s.plus(v), money(0))
  if (missingTotal.gt(0)) alerts.push({ id: 'missing', level: 'danger', text: 'Some driver money is recorded as missing', to: '/hand-over' })
  const staleDays = 3
  const stale = driverRows.filter((d) => money(d.holding).gt(0) && (!d.lastHandover || now.getTime() - new Date(d.lastHandover).getTime() > staleDays * 86400000))
  if (stale.length) alerts.push({ id: 'stale-drivers', level: 'warning', text: `${stale.length} driver${stale.length === 1 ? ' has' : 's have'} held cash for more than ${staleDays} days`, to: '/hand-over' })

  return {
    customersOwe: { totals: lines(customersOwe), top: byAmountDesc(customerRows).slice(0, 8), count: customerRows.length },
    merchantsOwed: { totals: lines(merchantsOwed), top: byAmountDesc(merchantRows).slice(0, 8), count: merchantRows.length },
    customerCredit: { totals: lines(customerCredit), count: customerCreditCount },
    drivers: {
      holding: lines(holding), missing: lines(missing), weOwe: lines(weOweDrivers),
      rows: driverRows.sort((p, q) => Number(q.holding) - Number(p.holding)).slice(0, 8),
    },
    advancesNotPaidBack: lines(advances),
    cash: cashboxes,
    thisMonth: { moneyIn: lines(moneyIn), goodsMoneyReceived: lines(goodsIn), costs: lines(costs), profit: lines(profit) },
    alerts,
  }
}
