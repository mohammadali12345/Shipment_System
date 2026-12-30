import type { CustomerReceivingContext, GoodsStage, MerchantOrderStage, ReceivingContextMerchantOrder, ReceivingContextOrder } from '../../api/customers'
import type { StatusBadgeVariant } from '../../components/ui/StatusBadge'
import type { OrderChoice } from './receivingForm'

export const MO_STAGE: Record<MerchantOrderStage, { label: string; variant: StatusBadgeVariant; hint: string }> = {
  PENDING: { label: 'Pending', variant: 'neutral', hint: 'Nothing received yet' },
  PARTIALLY_RECEIVED: { label: 'Partially received', variant: 'partial', hint: 'Some goods arrived, more expected' },
  RECEIVED: { label: 'Received', variant: 'success', hint: 'All goods already received' },
  SHIPPED: { label: 'Shipped', variant: 'info', hint: 'Already shipped' },
}

export const GOODS_STAGE: Record<GoodsStage, { label: string; variant: StatusBadgeVariant }> = {
  INCOMPLETE: { label: 'Weight missing', variant: 'warning' },
  WAITING: { label: 'Waiting for shipment', variant: 'info' },
  IN_SHIPMENT: { label: 'In shipment', variant: 'partial' },
  SHIPPED: { label: 'Shipped', variant: 'success' },
}

/** A new order, made by the server together with the goods. */
export const NEW_ORDER: OrderChoice = { type: 'NEW', id: '', orderNumber: '' }

export const merchantOrderChoice = (o: ReceivingContextOrder, mo: ReceivingContextMerchantOrder): OrderChoice => ({
  type: 'MERCHANT_ORDER', id: mo.id, orderNumber: o.orderNumber, merchantOrderNumber: mo.merchantOrderNumber,
  description: mo.description ?? o.description, stage: mo.stage, merchant: mo.merchant, received: mo.received,
})

export const orderChoice = (o: ReceivingContextOrder): OrderChoice => ({
  type: 'ORDER', id: o.id, orderNumber: o.orderNumber, description: o.description, received: o.direct,
})

/** Every open order of the customer, with the merchants' goods inside it that are still expected. */
export const orderChoices = (ctx: CustomerReceivingContext): OrderChoice[] =>
  ctx.orders.filter((o) => !o.closed).flatMap((o) => [
    ...o.merchantOrders.filter((mo) => mo.stage === 'PENDING' || mo.stage === 'PARTIALLY_RECEIVED').map((mo) => merchantOrderChoice(o, mo)),
    orderChoice(o),
  ])

/** The choice for an order or a merchant order known only by its id (opened from an order, or chosen earlier). */
export function findChoice(ctx: CustomerReceivingContext, ids: { merchantOrderId?: string; customerOrderId?: string }): OrderChoice | null {
  for (const o of ctx.orders) {
    const mo = ids.merchantOrderId ? o.merchantOrders.find((m) => m.id === ids.merchantOrderId) : undefined
    if (mo) return merchantOrderChoice(o, mo)
    if (!ids.merchantOrderId && o.id === ids.customerOrderId) return o.closed ? null : orderChoice(o)
  }
  return null
}

export function orderText(o: OrderChoice | null): string {
  if (!o) return 'Order not chosen'
  if (o.type === 'NEW') return 'New order'
  return o.type === 'MERCHANT_ORDER' ? `${o.orderNumber} · ${o.merchantOrderNumber}` : o.orderNumber
}

export const fmtKg = (v: string | number | null | undefined) =>
  v == null || v === '' ? null : `${Number(v).toLocaleString('en-US', { maximumFractionDigits: 3 })} kg`
