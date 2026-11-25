import type { Prisma, PrismaClient } from '@prisma/client'
import { d } from '../../utils/decimal.js'
import { refreshOrderPayments } from '../operations/orderPayment.js'
import { allocateCustomerCredit } from './customerCredit.js'

type Db = Prisma.TransactionClient | PrismaClient
const OPEN_DELIVERY_STATES = ['READY', 'ASSIGNED', 'OUT_FOR_DELIVERY', 'DELAYED', 'RESCHEDULED', 'FAILED', 'DELIVERED'] as const

/**
 * Keeps the stored payment status of the customers' open deliveries and of their orders in line with the money,
 * after any event that can move it: a payment, a collection, a deposit, goods funding, a check-in, a delivery being
 * cancelled or returned, or a reversal. A delivery is paid by what was collected at the door, its share of office
 * shipping payments and its share of the customer's deposits/credit (customerCredit.ts). Only status columns are
 * written; amounts are never changed here.
 */
export async function refreshDeliveryPaymentStatuses(db: Db, customerIds: string[]): Promise<number> {
  const ids = [...new Set(customerIds)].filter(Boolean)
  if (ids.length === 0) return 0
  const credit = await allocateCustomerCredit(db, ids)
  const open = await db.delivery.findMany({
    where: { customerId: { in: ids }, deliveryStatus: { in: [...OPEN_DELIVERY_STATES] } },
    select: { id: true, amountDue: true, amountCollected: true, paymentStatus: true },
  })
  let changed = 0
  for (const dl of open) {
    const c = credit.byDelivery.get(dl.id)
    const paid = d(dl.amountCollected.toString()).plus(c?.credited ?? 0).plus(c?.office ?? 0).plus(c?.deposit ?? 0)
    const due = d(dl.amountDue.toString())
    const status = paid.lte(0) ? 'UNPAID' : paid.lt(due) ? 'PARTIAL' : 'PAID'
    if (status !== dl.paymentStatus) {
      await db.delivery.update({ where: { id: dl.id }, data: { paymentStatus: status } })
      changed++
    }
  }
  // A customer's credit can move between orders (rule 4), so every order of the customer is brought up to date.
  const orders = await db.customerOrder.findMany({ where: { customerId: { in: ids } }, select: { id: true } })
  if (orders.length) await refreshOrderPayments(db, orders.map((o) => o.id))
  return changed
}
