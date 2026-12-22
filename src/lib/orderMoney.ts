import type { ApiCustomerOrderListItem } from '../api/customerOrders'
import { formatMoney } from './formatters'

export interface OrderMoneyRow { code: string; total: string; paid: string; left: string; goods: string; shipping: string }

/** What an order was charged and paid, one row per currency. Empty until something is charged. */
export function orderMoneyRows(o: Pick<ApiCustomerOrderListItem, 'payment'>): OrderMoneyRow[] {
  return (o.payment?.byCurrency ?? []).map((p) => ({ code: p.code, total: p.charged, paid: p.paid, left: p.remaining, goods: p.goods, shipping: p.shipping }))
}

/** Goods value of the order that is not charged yet, because the goods payment is not confirmed. */
export function goodsToConfirm(o: Pick<ApiCustomerOrderListItem, 'goods'>): string | null {
  const rows = (o.goods?.value ?? []).filter((v) => Number(v.toConfirm) > 0)
  return rows.length ? rows.map((v) => formatMoney(v.toConfirm, v.code)).join(' + ') : null
}
