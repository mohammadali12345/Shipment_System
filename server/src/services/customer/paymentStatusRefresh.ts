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
  const open = credit.source.deliveries.filter((dl) => (OPEN_DELIVERY_STATES as readonly string[]).includes(dl.status))
  const changes = { UNPAID: [] as string[], PARTIAL: [] as string[], PAID: [] as string[] }
  for (const dl of open) {
    const c = credit.byDelivery.get(dl.id)
    const paid = d(dl.amountCollected).plus(c?.credited ?? 0).plus(c?.office ?? 0).plus(c?.deposit ?? 0)
    const status = paid.lte(0) ? 'UNPAID' : paid.lt(dl.amountDue) ? 'PARTIAL' : 'PAID'
    if (status !== dl.paymentStatus) changes[status].push(dl.id)
  }
  // One write per status, not one per delivery (the hosted database is far from the server).
  for (const status of ['UNPAID', 'PARTIAL', 'PAID'] as const) {
    if (changes[status].length) await db.delivery.updateMany({ where: { id: { in: changes[status] } }, data: { paymentStatus: status } })
  }
  // A customer's credit can move between orders (rule 4), so every order of the customer is brought up to date.
  // Only status columns were written above, so the credit worked out here is still right for the orders.
  const orders = credit.source.orders
  if (orders.length) await refreshOrderPayments(db, orders.map((o) => o.id), credit)
  return changes.UNPAID.length + changes.PARTIAL.length + changes.PAID.length
}
