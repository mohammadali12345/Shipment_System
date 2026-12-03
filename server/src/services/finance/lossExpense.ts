import type { ExpenseCategory, ExpenseOffice, Prisma } from '@prisma/client'
import { money, type Decimal } from '../../utils/decimal.js'
import { nextNumber } from '../numberSequence.js'
import { businessDate, dbDateFromDay } from '../../utils/businessDay.js'

/**
 * Company losses recorded as Expense records for reporting (owner decision X1a, 27 Nov 2026): a cash-count shortage,
 * a driver shortage written off, a goods refund written off. The record moves no cash (`nonCash`): the money effect is
 * already the source's own posting. It is linked to its source and voided when the source is reversed.
 */
export async function createLossExpense(
  tx: Prisma.TransactionClient,
  input: { category: Extract<ExpenseCategory, 'CASH_DIFFERENCE' | 'DRIVER_SHORTAGE_WRITE_OFF' | 'GOODS_REFUND_WRITE_OFF' | 'OTHER'>; amount: Decimal; currencyId: string; description: string; sourceType: 'CashCount' | 'DriverShortageAction' | 'GoodsReturnSettlement' | 'PaymentTransferFee' | 'DepositTransferFee'; sourceId: string; createdById: string; driverId?: string; merchantId?: string; office?: ExpenseOffice },
) {
  if (input.amount.lte(0)) return null
  const def = await tx.expenseCategoryDef.findUnique({ where: { key: input.category } })
  const expenseNumber = await nextNumber(tx, 'expense', 'EXP-', 4)
  return tx.expense.create({
    data: {
      expenseNumber,
      category: input.category,
      categoryId: def?.id ?? null,
      office: input.office ?? 'COMPANY',
      amount: money(input.amount).toString(),
      currencyId: input.currencyId,
      expenseDate: dbDateFromDay(businessDate(new Date())),
      description: input.description,
      driverId: input.driverId,
      merchantId: input.merchantId,
      createdById: input.createdById,
      nonCash: true,
      sourceType: input.sourceType,
      sourceId: input.sourceId,
    },
  })
}

/** The source was reversed: its loss no longer counts. */
export async function voidLossExpense(tx: Prisma.TransactionClient, sourceType: string, sourceId: string) {
  await tx.expense.updateMany({ where: { sourceType, sourceId, reversedAt: null }, data: { reversedAt: new Date() } })
}
