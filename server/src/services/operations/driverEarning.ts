import type { Prisma, PrismaClient } from '@prisma/client'
import { nextNumber } from '../numberSequence.js'
import { writeAudit } from '../../middleware/auth.js'
import { money } from '../../utils/decimal.js'
import { AppError } from '../../utils/errors.js'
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

/**
 * Rule 5 (owner decision 25 Nov 2026): a cancelled or returned delivery earns the driver nothing automatically. As an
 * exception the Admin or the Owner may grant compensation, with an amount and a reason. It is posted exactly like a
 * delivery earning (expense + driver earnings credit) and only once per delivery.
 */
export async function grantDriverCompensation(
  prisma: PrismaClient,
  input: { deliveryId: string; amount: string; reason: string; actorId: string; actorRole: string },
) {
  if (!['ADMIN', 'OWNER'].includes(input.actorRole)) {
    throw new AppError('FORBIDDEN', 'Only the Admin or the Owner can grant a driver compensation.', 403)
  }
  const reason = input.reason.trim()
  if (reason.length < 5) throw new AppError('REASON_REQUIRED', 'Write the reason for the compensation (at least 5 characters).', 422)
  const amount = money(input.amount)
  if (amount.lte(0)) throw new AppError('INVALID_AMOUNT', 'The compensation must be greater than zero.', 422)
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM deliveries WHERE id = ${input.deliveryId}::uuid FOR UPDATE`
    const delivery = await tx.delivery.findUnique({ where: { id: input.deliveryId } })
    if (!delivery) throw new AppError('DELIVERY_NOT_FOUND', 'Delivery not found.', 404)
    if (!['CANCELLED', 'RETURNED'].includes(delivery.deliveryStatus)) {
      throw new AppError('COMPENSATION_NOT_ALLOWED', 'A compensation is granted only on a cancelled or returned delivery. A delivered parcel earns the driver the normal delivery earning.', 422)
    }
    if (!delivery.driverId) throw new AppError('NO_DRIVER', 'No driver was assigned to this delivery.', 422)
    if (delivery.driverEarningExpenseId) throw new AppError('ALREADY_COMPENSATED', 'The driver was already paid an earning or a compensation for this delivery.', 409)
    await postDriverEarningIfNeeded(tx, prisma, { ...delivery, driverEarningAmount: amount }, input.actorId)
    await writeAudit(tx, {
      userId: input.actorId,
      action: 'APPROVAL',
      entityType: 'Delivery',
      entityId: delivery.id,
      afterJson: { driverCompensation: amount.toFixed(2), reason, deliveryStatus: delivery.deliveryStatus, driverId: delivery.driverId },
    })
    return tx.delivery.findUniqueOrThrow({ where: { id: delivery.id } })
  })
}
