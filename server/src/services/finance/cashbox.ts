import type { Prisma } from '@prisma/client'
import { AppError } from '../../utils/errors.js'

export async function assertInternalCashboxAccount(
  tx: Prisma.TransactionClient,
  accountId: string,
  currencyId: string,
) {
  const account = await tx.account.findUnique({ where: { id: accountId } })
  if (!account || account.type !== 'INTERNAL') {
    throw new AppError('INVALID_CASHBOX', 'Select a valid internal cashbox account.', 422)
  }
  if (account.currencyId !== currencyId) {
    throw new AppError('CASHBOX_CURRENCY_MISMATCH', 'Cashbox currency must match the transaction currency.', 422)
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
