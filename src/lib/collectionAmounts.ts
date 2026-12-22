import type { ApiDeliveryListItem } from '../api/types'

const cents = (v: string | null | undefined) => Math.round(Number(v ?? 0) * 100)
const text = (c: number) => (c / 100).toFixed(2)

/**
 * The figures of one delivery's money, the same for the driver, the depot and Finance (and what the server accepts):
 *  total      everything this delivery can be paid (shipping, plus the goods money when the office asked for it)
 *  paid       already paid: at the door, at the office, from a deposit
 *  toCollect  what the office wants collected now
 *  limit      the most that can be taken before the rest counts as the customer's advance
 */
export function collectionAmounts(d: ApiDeliveryListItem) {
  if (d.driverCard) {
    const { total, alreadyPaid, toCollect } = d.driverCard
    return { total, paid: alreadyPaid, toCollect, limit: text(Math.max(0, cents(total) - cents(alreadyPaid))), shippingLeft: null, goodsLeft: null }
  }
  const c = d.collection
  const shippingLeft = c?.shippingLeft ?? d.remainingAtDoor ?? d.remaining
  const goodsLeft = c?.instruction && c.instruction !== 'NONE_ON_ACCOUNT' ? c.goodsLeft : '0.00'
  const limit = cents(shippingLeft) + cents(goodsLeft)
  const closed = ['CANCELLED', 'RETURNED'].includes(d.deliveryStatus)
  const paid = closed ? cents(c?.collectedTotal ?? d.amountCollected) : cents(d.amountDue) - cents(shippingLeft) + cents(c?.goodsCollected)
  return { total: text(closed ? paid : paid + limit), paid: text(paid), toCollect: c?.toCollectNow ?? shippingLeft, limit: text(closed ? 0 : limit), shippingLeft, goodsLeft }
}

/** The server's payment status is about the shipping only. It is not "paid" while goods money is still to be collected. */
export function shownPaymentStatus(d: Pick<ApiDeliveryListItem, 'paymentStatus' | 'collection' | 'driverCard'>): string {
  const left = d.driverCard?.toCollect ?? d.collection?.toCollectNow
  return d.paymentStatus === 'PAID' && cents(left) > 0 ? 'PARTIAL' : d.paymentStatus
}
