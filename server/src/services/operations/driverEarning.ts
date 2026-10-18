import type { Prisma, PrismaClient } from '@prisma/client'
import { nextNumber } from '../numberSequence.js'
import { writeAudit } from '../../middleware/auth.js'
import { money } from '../../utils/decimal.js'
import { createLedgerEntry, ensureDriverAccount } from '../finance/ledger.js'

/** Post DRIVER_COST expense once when delivery is marked delivered. */
export async function postDriverEarningIfNeeded(
  tx: Prisma.TransactionClient,
  prisma: PrismaClient,
  delivery: {
    id: string
    driverId: string | null
    loadId: string | null
    driverEarningExpenseId: string | null
    driverEarningAmount: { toString(): string } | null
    currencyId: string
  },
  userId: string,
) {
  if (delivery.driverEarningExpenseId || !delivery.driverId) return

  const driver = await tx.driver.findUnique({ where: { id: delivery.driverId } })
  const raw =
    delivery.driverEarningAmount?.toString()
    ?? driver?.defaultDeliveryEarning?.toString()
  if (!raw) return

  const earning = money(raw)
  if (earning.lte(0)) return

  const expenseNumber = await nextNumber(tx, 'expense', 'EXP-', 4)
  const expense = await tx.expense.create({
    data: {
      expenseNumber,
      category: 'DRIVER_COST',
      office: 'LEBANON',
      amount: earning.toString(),
      currencyId: delivery.currencyId,
      expenseDate: new Date(),
      description: `Driver delivery earning — delivery ${delivery.id.slice(0, 8)}`,
      loadId: delivery.loadId,
      driverId: delivery.driverId,
      createdById: userId,
    },
  })

  await tx.delivery.update({
    where: { id: delivery.id },
    data: {
      driverEarningExpenseId: expense.id,
      driverEarningAmount: earning.toString(),
    },
  })

  // The company now owes the driver this amount. It is a separate balance from the customer
  // cash the driver holds, and is only reduced by a payout or an explicit hand over line.
  const earningsAccount = await ensureDriverAccount(tx, delivery.driverId, delivery.currencyId, 'DRIVER_EARNINGS')
  await createLedgerEntry(tx, {
    accountId: earningsAccount.id,
    type: 'DRIVER_EARNING',
    referenceType: 'DELIVERY',
    referenceId: delivery.id,
    description: `Delivery earning ${expenseNumber}`,
    debit: 0,
    credit: earning,
    currencyId: delivery.currencyId,
    occurredAt: new Date(),
    createdById: userId,
  })

  await writeAudit(tx, {
    userId,
    action: 'EXPENSE',
    entityType: 'Expense',
    entityId: expense.id,
    afterJson: { source: 'driver_earning', deliveryId: delivery.id },
  })
}
