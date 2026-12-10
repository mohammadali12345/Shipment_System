import type { Prisma } from '@prisma/client'
import { AppError } from '../../utils/errors.js'

/**
 * Checks the order that received goods are linked to and returns the customer order they count for (null = no order):
 *  - a merchant order must belong to the merchant who sent the goods and to one of the customers given;
 *  - a customer order must belong to the customer and still be open;
 *  - nothing is received for a cancelled order.
 */
export async function resolveGoodsOrder(
  tx: Prisma.TransactionClient,
  input: { merchantOrderId?: string | null; customerOrderId?: string | null; merchantId: string; customerIds: string[] },
): Promise<string | null> {
  if (input.merchantOrderId) {
    const mo = await tx.merchantOrder.findUnique({
      where: { id: input.merchantOrderId },
      select: { merchantId: true, customerOrderId: true, merchantOrderNumber: true, customerOrder: { select: { customerId: true, status: true, orderNumber: true } } },
    })
    if (!mo) throw new AppError('MERCHANT_ORDER_NOT_FOUND', 'The merchant order was not found.', 404)
    // Acceptance audit D1: goods can only fill a merchant order of the same merchant.
    if (mo.merchantId !== input.merchantId) {
      throw new AppError('MERCHANT_ORDER_MISMATCH', 'This merchant order belongs to another merchant. Choose a merchant order of the merchant who sent the goods.', 422)
    }
    if (input.customerOrderId && input.customerOrderId !== mo.customerOrderId) {
      throw new AppError('ORDER_MISMATCH', 'This merchant order belongs to another customer order.', 422)
    }
    if (!input.customerIds.includes(mo.customerOrder.customerId)) {
      throw new AppError('CUSTOMER_ORDER_MISMATCH', `Merchant order ${mo.merchantOrderNumber} belongs to another customer. Choose one of this customer's orders.`, 422)
    }
    if (mo.customerOrder.status === 'CANCELLED') throw new AppError('CUSTOMER_ORDER_CLOSED', `Order ${mo.customerOrder.orderNumber} is cancelled. Choose an open order.`, 422)
    return mo.customerOrderId
  }
  if (!input.customerOrderId) return null
  const order = await tx.customerOrder.findUnique({ where: { id: input.customerOrderId }, select: { customerId: true, status: true, orderNumber: true } })
  if (!order) throw new AppError('CUSTOMER_ORDER_NOT_FOUND', 'The customer order was not found.', 404)
  if (!input.customerIds.includes(order.customerId)) {
    throw new AppError('CUSTOMER_ORDER_MISMATCH', `Order ${order.orderNumber} belongs to another customer. Choose one of this customer's orders.`, 422)
  }
  if (order.status === 'CANCELLED' || order.status === 'COMPLETED') {
    throw new AppError('CUSTOMER_ORDER_CLOSED', `Order ${order.orderNumber} is ${order.status === 'CANCELLED' ? 'cancelled' : 'completed'}. Choose an open order.`, 422)
  }
  return input.customerOrderId
}
