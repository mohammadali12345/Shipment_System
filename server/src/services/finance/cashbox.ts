import type { Prisma } from '@prisma/client'
import { AppError } from '../../utils/errors.js'

/**
 * Which office's cashbox a payment goes through (owner decision, 30 Dec 2026): customers always pay into the Lebanon
 * cashbox, merchants are always paid from the Turkey cashbox. A cashbox whose name says neither office is not refused.
 */
export type CashboxRule = 'CUSTOMER_PAYS' | 'MERCHANT_PAID'

export function cashboxAllowed(label: string | null | undefined, rule: CashboxRule): boolean {
  const name = (label ?? '').toLowerCase()
  const [own, other] = rule === 'CUSTOMER_PAYS' ? ['lebanon', 'turkey'] : ['turkey', 'lebanon']
  return name.includes(own) || !name.includes(other)
}

export async function assertInternalCashboxAccount(
  tx: Prisma.TransactionClient,
  accountId: string,
  currencyId: string,
  rule?: CashboxRule,
) {
  const account = await tx.account.findUnique({ where: { id: accountId } })
  if (!account || account.type !== 'INTERNAL') {
    throw new AppError('INVALID_CASHBOX', 'Select a valid internal cashbox account.', 422)
  }
  if (account.currencyId !== currencyId) {
    throw new AppError('CASHBOX_CURRENCY_MISMATCH', 'Cashbox currency must match the transaction currency.', 422)
  }
  if (rule && !cashboxAllowed(account.label, rule)) {
    throw rule === 'CUSTOMER_PAYS'
      ? new AppError('LEBANON_CASHBOX_ONLY', 'Customers pay into the Lebanon cashbox, not Turkey. Choose the Lebanon cashbox.', 422)
      : new AppError('TURKEY_CASHBOX_ONLY', 'Merchants are paid from the Turkey cashbox, not Lebanon. Choose the Turkey cashbox. If it is short, first move money from Lebanon to Turkey with "Transfer".', 422)
  }
  return account
}

/** Prefer Turkey vs Lebanon label match for defaults. */
export async function suggestCashboxAccountId(
  prisma: Prisma.TransactionClient | import('@prisma/client').PrismaClient,
  input: { office: 'TURKEY' | 'LEBANON'; currencyId: string },
): Promise<string | null> {
  const labelNeedle = input.office === 'TURKEY' ? 'Turkey' : 'Lebanon'
  const account = await prisma.account.findFirst({
    where: {
      type: 'INTERNAL',
      currencyId: input.currencyId,
      label: { contains: labelNeedle, mode: 'insensitive' },
    },
    orderBy: { createdAt: 'asc' },
  })
  return account?.id ?? null
}
