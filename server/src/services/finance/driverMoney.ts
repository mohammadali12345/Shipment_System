import type { AccountPurpose, Prisma, PrismaClient } from '@prisma/client'
import { Decimal, d, money } from '../../utils/decimal.js'
import { getAccountBalance } from './ledger.js'
import { getAccountBalancesBatch } from './accountBalance.js'

/**
 * A driver has four separate balances (one account per purpose). Each is debit minus credit.
 *
 *  MAIN             positive = customer cash the driver is holding for the company
 *  DRIVER_SHORTAGE  positive = money confirmed missing, still owed by the driver
 *  DRIVER_ADVANCE   positive = advance the driver has not paid back
 *  DRIVER_EARNINGS  negative = delivery earnings the company has not paid yet
 *
 * They are never netted automatically. Moving value between them only happens through an
 * explicit, reasoned handover line.
 */
export interface DriverMoneySummary {
  cashHeld: Decimal
  shortage: Decimal
  advanceOutstanding: Decimal
  earningsOwed: Decimal
}

export function summarizeDriverMoney(balances: Partial<Record<AccountPurpose, Decimal>>): DriverMoneySummary {
  const get = (purpose: AccountPurpose) => balances[purpose] ?? d(0)
  return {
    cashHeld: money(get('MAIN')),
    shortage: money(get('DRIVER_SHORTAGE')),
    advanceOutstanding: money(get('DRIVER_ADVANCE')),
    earningsOwed: money(get('DRIVER_EARNINGS').negated()),
  }
}

export function driverMoneyToStrings(summary: DriverMoneySummary) {
  return {
    cashHeld: summary.cashHeld.toFixed(2),
    shortage: summary.shortage.toFixed(2),
    advanceOutstanding: summary.advanceOutstanding.toFixed(2),
    earningsOwed: summary.earningsOwed.toFixed(2),
    // What the office has to get back from the driver, before any explicit deduction.
    owedByDriver: money(summary.cashHeld.plus(summary.shortage).plus(summary.advanceOutstanding)).toFixed(2),
  }
}

export async function getDriverMoney(
  prisma: PrismaClient | Prisma.TransactionClient,
  driverId: string,
) {
  const accounts = await prisma.account.findMany({
    where: { driverId },
    include: { currency: true },
  })
  // The balances of the driver's accounts come from one query (one per account is slow on a far database).
  const rows = await getAccountBalancesBatch(prisma as PrismaClient, accounts.map((a) => a.id))
  const balances: Partial<Record<AccountPurpose, Decimal>> = {}
  for (const account of accounts) {
    balances[account.purpose] = d(rows.get(account.id)?.balance ?? '0')
  }
  const main = accounts.find((a) => a.purpose === 'MAIN') ?? null
  return {
    currency: main?.currency ?? null,
    accounts: Object.fromEntries(accounts.map((a) => [a.purpose, a.id])) as Partial<Record<AccountPurpose, string>>,
    ...driverMoneyToStrings(summarizeDriverMoney(balances)),
  }
}
