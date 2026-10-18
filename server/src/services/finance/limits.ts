import type { Account, AccountPurpose, Prisma } from '@prisma/client'
import { writeAudit } from '../../middleware/auth.js'
import { AppError } from '../../utils/errors.js'
import { Decimal, d, money } from '../../utils/decimal.js'
import { getAccountBalance } from './ledger.js'
import { lockRow } from './concurrency.js'

/**
 * Hard limits on money (approved decision D-2). These are not preferences: nobody, including the Admin and the
 * Owner, can bypass the cash check. Only the optional approval threshold can be passed by an approver.
 */

type Tx = Prisma.TransactionClient

/** The cash currently in a cashbox (money in minus money out). */
export async function cashBalance(tx: Tx, cashboxAccountId: string): Promise<Decimal> {
  return (await getAccountBalance(tx, cashboxAccountId)).balance
}

/**
 * A cashbox can never go below zero. Call this inside the posting transaction, before the cash leaves.
 * It locks the cashbox first so two payments made at the same moment cannot both spend the same money.
 */
export async function assertCashAvailable(tx: Tx, cashboxAccountId: string, amount: Decimal.Value, what: string): Promise<void> {
  await lockRow(tx, 'accounts', cashboxAccountId)
  const balance = await cashBalance(tx, cashboxAccountId)
  const need = money(amount)
  if (need.gt(balance)) {
    throw new AppError(
      'INSUFFICIENT_CASH',
      `There is not enough cash in this cashbox for ${what}. It holds ${balance.toFixed(2)} and ${need.toFixed(2)} is needed. Record the money that was put in first (opening balance or injection), or choose another cashbox.`,
      422,
    )
  }
}

export type BalanceRange = 'NON_NEGATIVE' | 'NON_POSITIVE'

/**
 * Which side of zero an account is meant to stay on:
 *  - cashboxes, customers (unless a credit was recorded on purpose), merchants, employees, and the driver's cash held,
 *    advance and shortage balances are zero or positive;
 *  - driver earnings (money we owe the driver) are zero or negative.
 */
export function naturalRange(account: Pick<Account, 'type' | 'purpose'>): BalanceRange {
  if (account.type === 'DRIVER' && (account.purpose as AccountPurpose) === 'DRIVER_EARNINGS') return 'NON_POSITIVE'
  return 'NON_NEGATIVE'
}

/** How far a balance is outside its natural range (0 when it is inside). */
export function rangeViolation(balance: Decimal.Value, range: BalanceRange): Decimal {
  const b = d(balance)
  if (range === 'NON_NEGATIVE') return b.lt(0) ? b.negated() : d(0)
  return b.gt(0) ? b : d(0)
}

/** Name of the approval threshold setting (Admin controlled). Nothing is enforced until the Admin sets one. */
export const APPROVAL_THRESHOLDS_KEY = 'approval_thresholds'

export async function readApprovalThresholds(tx: Tx | import('@prisma/client').PrismaClient): Promise<Record<string, string>> {
  const row = await tx.appSetting.findUnique({ where: { key: APPROVAL_THRESHOLDS_KEY } })
  const value = row?.value
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {}
  const out: Record<string, string> = {}
  for (const [code, amount] of Object.entries(value as Record<string, unknown>)) {
    if (typeof amount === 'string' && /^\d+(\.\d{1,2})?$/.test(amount)) out[code.toUpperCase()] = amount
  }
  return out
}

/**
 * Money going out above the Admin-set threshold for its currency needs a person who holds the approve right.
 * With no threshold set (the default) nothing happens. Passing this check never skips the cash check above.
 */
export async function enforceApprovalThreshold(
  tx: Tx,
  input: { currencyId: string; amount: Decimal.Value; canApprove?: boolean; actorId: string; what: string; entityType: string; entityId?: string },
): Promise<void> {
  const thresholds = await readApprovalThresholds(tx)
  if (Object.keys(thresholds).length === 0) return
  const currency = await tx.currency.findUnique({ where: { id: input.currencyId } })
  const limit = currency ? thresholds[currency.code.toUpperCase()] : undefined
  if (!limit) return
  const amount = money(input.amount)
  if (amount.lte(limit)) return
  if (!input.canApprove) {
    throw new AppError(
      'APPROVAL_REQUIRED',
      `${input.what} of ${amount.toFixed(2)} ${currency!.code} is above the approval limit of ${limit} ${currency!.code}. Ask someone who can approve to record it.`,
      403,
    )
  }
  await writeAudit(tx, {
    userId: input.actorId,
    action: 'APPROVAL',
    entityType: input.entityType,
    entityId: input.entityId ?? input.actorId,
    afterJson: { what: input.what, amount: amount.toFixed(2), currency: currency!.code, limit },
  })
}
