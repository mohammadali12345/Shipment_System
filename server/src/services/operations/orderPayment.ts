import type { Prisma, PrismaClient, PaymentStatus } from '@prisma/client'
import { d, money } from '../../utils/decimal.js'
import { allocateCustomerCredit } from '../customer/customerCredit.js'

type Db = PrismaClient | Prisma.TransactionClient

export interface OrderMoneyLine {
  currencyId: string
  code: string
  goods: string
  commission: string
  shipping: string
  /** Goods funded for the customer, commission and shipping charged for this order (after reversals). */
  charged: string
  /** Collections applied to its shipments, plus deposits/customer credit applied to its charges (after reversals). */
  paid: string
  /** charged − paid, never below zero. */
  remaining: string
}

export interface OrderPayment {
  paymentStatus: PaymentStatus
  byCurrency: OrderMoneyLine[]
}

/**
 * The payment status of customer orders, taken from the ledger (customer accounts only), per currency:
 *  - charges: GOODS_CHARGE / COMMISSION posted on the order's receivings, SHIPPING_CHARGE posted on its shipments;
 *  - payments: the part of each collection applied to its shipments, office payments given to its deliveries and
 *    goods, and the customer's deposits/credit applied to the order's charges (customerCredit.ts);
 *  - a reversal cancels the entry it reverses.
 * Nothing charged and nothing paid → UNPAID. Everything charged is paid → PAID. Otherwise PARTIAL.
 */
export async function computeOrderPayments(prisma: Db, orderIds: string[]): Promise<Map<string, OrderPayment>> {
  const result = new Map<string, OrderPayment>()
  if (orderIds.length === 0) return result

  // Acceptance audit D3/D6: a shared receiving belongs to one customer's merchant order but carries the goods (and,
  // through its lines, the shipments) of other customers too. An order only counts its own customer's money.
  const orderCustomer = new Map(
    (await prisma.customerOrder.findMany({ where: { id: { in: orderIds } }, select: { id: true, customerId: true } })).map((o) => [o.id, o.customerId]),
  )

  const receivings = await prisma.receiving.findMany({
    where: { OR: [{ customerOrderId: { in: orderIds } }, { lines: { some: { customerOrderId: { in: orderIds } } } }] },
    select: { id: true, customerOrderId: true, shipment: { select: { id: true } }, lines: { select: { customerId: true, customerOrderId: true, shipment: { select: { id: true } } } } },
  })
  const directShipments = await prisma.shipment.findMany({
    where: { customerOrderId: { in: orderIds } },
    select: { id: true, customerOrderId: true },
  })

  // A shared carton can belong to a different order for each customer, so goods are looked up by receiving and customer.
  const goodsOrder = new Map<string, string>()
  const orderOf = new Map<string, string>() // reference id (goods cost / shipment / collection / order) → order id
  for (const id of orderIds) orderOf.set(id, id)
  for (const r of receivings) {
    for (const l of r.lines) if (l.customerOrderId && orderCustomer.has(l.customerOrderId)) goodsOrder.set(`${r.id}|${l.customerId}`, l.customerOrderId)
    const orderId = r.customerOrderId
    if (!orderId || !orderCustomer.has(orderId)) continue
    goodsOrder.set(`${r.id}|${orderCustomer.get(orderId)}`, orderId)
    if (r.shipment) orderOf.set(r.shipment.id, orderId)
    for (const l of r.lines) if (l.shipment) orderOf.set(l.shipment.id, orderId)
  }
  for (const s of directShipments) orderOf.set(s.id, s.customerOrderId!)

  const receivingIds = receivings.map((r) => r.id)
  const shipmentIds = [...orderOf.keys()].filter((k) => !orderIds.includes(k))
  const collections = shipmentIds.length
    ? await prisma.collection.findMany({ where: { shipmentId: { in: shipmentIds } }, select: { id: true, shipmentId: true } })
    : []
  for (const c of collections) orderOf.set(c.id, orderOf.get(c.shipmentId!)!)
  // Additional goods costs (posted against the adjustment) belong to the order of their receiving.
  const adjustments = receivingIds.length
    ? await prisma.goodsCostAdjustment.findMany({ where: { receivingId: { in: receivingIds } }, select: { id: true, receivingId: true, customerId: true } })
    : []
  for (const a of adjustments) {
    const orderId = goodsOrder.get(`${a.receivingId}|${a.customerId}`)
    if (orderId) orderOf.set(a.id, orderId)
  }

  const base = await prisma.ledgerEntry.findMany({
    where: {
      account: { type: 'CUSTOMER' },
      reversesEntryId: null,
      OR: [
        { referenceType: 'RECEIVING', referenceId: { in: receivingIds }, type: { in: ['GOODS_CHARGE', 'COMMISSION'] } },
        { referenceType: 'MANUAL', referenceId: { in: adjustments.map((a) => a.id) }, type: 'GOODS_CHARGE' },
        { referenceType: 'SHIPMENT', referenceId: { in: shipmentIds }, type: { in: ['SHIPPING_CHARGE', 'ADDITIONAL_FEE'] } },
        // Only the applied part (type COLLECTION); an overpayment is posted separately as ADVANCE and belongs to no order.
        { referenceType: 'COLLECTION', referenceId: { in: collections.map((c) => c.id) }, type: 'COLLECTION' },
      ],
    },
    select: { id: true, type: true, referenceType: true, referenceId: true, debit: true, credit: true, currencyId: true, currency: { select: { code: true } }, reversedByEntry: { select: { id: true } }, account: { select: { customerId: true } } },
  })

  type Acc = { code: string; goods: ReturnType<typeof d>; commission: ReturnType<typeof d>; shipping: ReturnType<typeof d>; charged: ReturnType<typeof d>; paid: ReturnType<typeof d> }
  const sums = new Map<string, Map<string, Acc>>()
  for (const e of base) {
    if (e.reversedByEntry) continue // cancelled by a reversal
    const orderId = e.referenceType === 'RECEIVING' ? goodsOrder.get(`${e.referenceId}|${e.account.customerId}`) : orderOf.get(e.referenceId!)
    if (!orderId) continue
    if (e.account.customerId !== orderCustomer.get(orderId)) continue // another customer's part of a shared receiving
    const perCurrency = sums.get(orderId) ?? new Map<string, Acc>()
    const acc = perCurrency.get(e.currencyId) ?? { code: e.currency.code, goods: d(0), commission: d(0), shipping: d(0), charged: d(0), paid: d(0) }
    acc.charged = acc.charged.plus(e.debit.toString())
    if (e.type === 'GOODS_CHARGE') acc.goods = acc.goods.plus(e.debit.toString())
    if (e.type === 'COMMISSION') acc.commission = acc.commission.plus(e.debit.toString())
    if (e.type === 'SHIPPING_CHARGE') acc.shipping = acc.shipping.plus(e.debit.toString())
    acc.paid = acc.paid.plus(e.credit.toString())
    perCurrency.set(e.currencyId, acc)
    sums.set(orderId, perCurrency)
  }

  // Deposits and customer credit (owner decision 25 Nov 2026, customerCredit.ts): an order counts as paid by the part
  // of the customer's credit applied to its own charges — its own deposit first (goods, then shipping), then any
  // credit left from the customer's other deposits and overpayments. A deposit larger than its order's charges is
  // therefore not counted twice: the extra stays customer credit or pays another order's charges.
  const credit = await allocateCustomerCredit(prisma, [...new Set(orderCustomer.values())])
  // Office payments (owner decision 25 Nov 2026): the part given to the order's own deliveries and goods counts too, so
  // the order agrees with the door, the invoice and the ledger.
  for (const orderId of orderIds) {
    for (const [currencyId, amount] of [...(credit.depositToOrder.get(orderId) ?? []), ...(credit.officeToOrder.get(orderId) ?? []), ...(credit.creditedToOrder.get(orderId) ?? []), ...(credit.refundedToOrder.get(orderId) ?? [])]) {
      const perCurrency = sums.get(orderId) ?? new Map<string, Acc>()
      const acc = perCurrency.get(currencyId)
      if (!acc) continue // nothing charged to this order in that currency (cannot happen: credit only goes to charges)
      acc.paid = acc.paid.plus(amount)
      perCurrency.set(currencyId, acc)
      sums.set(orderId, perCurrency)
    }
  }

  for (const orderId of orderIds) {
    const lines = [...(sums.get(orderId)?.entries() ?? [])].map(([currencyId, a]) => {
      const remaining = a.charged.minus(a.paid)
      return {
        currencyId,
        code: a.code,
        goods: money(a.goods).toFixed(2),
        commission: money(a.commission).toFixed(2),
        shipping: money(a.shipping).toFixed(2),
        charged: money(a.charged).toFixed(2),
        paid: money(a.paid).toFixed(2),
        remaining: money(remaining.gt(0) ? remaining : d(0)).toFixed(2),
      }
    })
    const anyPaid = lines.some((l) => d(l.paid).gt(0))
    const anyCharged = lines.some((l) => d(l.charged).gt(0))
    const allCovered = lines.every((l) => d(l.remaining).lte(0))
    const paymentStatus: PaymentStatus = !anyPaid ? 'UNPAID' : anyCharged && allCovered ? 'PAID' : 'PARTIAL'
    result.set(orderId, { paymentStatus, byCurrency: lines })
  }
  return result
}

/** Computes the status and saves it when it changed, so the list filter and the order agree with the ledger. */
export async function refreshOrderPayments(prisma: Db, orderIds: string[]): Promise<Map<string, OrderPayment>> {
  const computed = await computeOrderPayments(prisma, orderIds)
  const stored = await prisma.customerOrder.findMany({ where: { id: { in: orderIds } }, select: { id: true, paymentStatus: true } })
  for (const o of stored) {
    const next = computed.get(o.id)?.paymentStatus
    if (next && next !== o.paymentStatus) {
      await prisma.customerOrder.update({ where: { id: o.id }, data: { paymentStatus: next } })
    }
  }
  return computed
}
