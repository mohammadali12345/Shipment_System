import type { Prisma, PrismaClient, PaymentStatus } from '@prisma/client'
import { d, money } from '../../utils/decimal.js'
import { allocateCustomerCredit, type CustomerCredit } from '../customer/customerCredit.js'

type Db = PrismaClient | Prisma.TransactionClient

export interface OrderMoneyLine {
  currencyId: string
  code: string
  goods: string
  commission: string
  /** Fee for sending the goods money outside. */
  transferFee: string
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
 * `known`: the customers' credit, when the caller already worked it out in the same transaction.
 */
export async function computeOrderPayments(prisma: Db, orderIds: string[], known?: CustomerCredit): Promise<Map<string, OrderPayment>> {
  const result = new Map<string, OrderPayment>()
  if (orderIds.length === 0) return result

  // Acceptance audit D3/D6: a shared receiving belongs to one customer's merchant order but carries the goods (and,
  // through its lines, the shipments) of other customers too. An order only counts its own customer's money.
  const wanted = new Set(orderIds)
  const orders = known
    ? known.source.orders.filter((o) => wanted.has(o.id))
    : await prisma.customerOrder.findMany({ where: { id: { in: orderIds } }, select: { id: true, customerId: true } })
  const orderCustomer = new Map(orders.map((o) => [o.id, o.customerId]))
  const { receivings, directShipments, collections, adjustments, entries } = await loadOrderRows(prisma, orderIds)

  // A shared carton can belong to a different order for each customer, so goods are looked up by receiving and customer.
  const goodsOrder = new Map<string, string>()
  const orderOf = new Map<string, string>() // reference id (goods cost / shipment / collection / order) → order id
  for (const id of orderIds) orderOf.set(id, id)
  for (const r of receivings) {
    for (const l of r.lines) if (l.customerOrderId && orderCustomer.has(l.customerOrderId)) goodsOrder.set(`${r.id}|${l.customerId}`, l.customerOrderId)
    const orderId = r.customerOrderId
    if (!orderId || !orderCustomer.has(orderId)) continue
    goodsOrder.set(`${r.id}|${orderCustomer.get(orderId)}`, orderId)
    if (r.shipmentId) orderOf.set(r.shipmentId, orderId)
    for (const l of r.lines) if (l.shipmentId) orderOf.set(l.shipmentId, orderId)
  }
  for (const s of directShipments) orderOf.set(s.id, s.customerOrderId)

  for (const x of collections) {
    const orderId = orderOf.get(x.shipmentId)
    if (orderId) orderOf.set(x.id, orderId)
  }
  // Additional goods costs (posted against the adjustment) belong to the order of their receiving.
  for (const a of adjustments) {
    const orderId = goodsOrder.get(`${a.receivingId}|${a.customerId}`)
    if (orderId) orderOf.set(a.id, orderId)
  }

  type Acc = { code: string; goods: ReturnType<typeof d>; commission: ReturnType<typeof d>; transferFee: ReturnType<typeof d>; shipping: ReturnType<typeof d>; charged: ReturnType<typeof d>; paid: ReturnType<typeof d> }
  const sums = new Map<string, Map<string, Acc>>()
  for (const e of entries) {
    const orderId = e.referenceType === 'RECEIVING' ? goodsOrder.get(`${e.referenceId}|${e.customerId}`) : orderOf.get(e.referenceId)
    if (!orderId) continue
    if (e.customerId !== orderCustomer.get(orderId)) continue // another customer's part of a shared receiving
    const perCurrency = sums.get(orderId) ?? new Map<string, Acc>()
    const acc = perCurrency.get(e.currencyId) ?? { code: e.code, goods: d(0), commission: d(0), transferFee: d(0), shipping: d(0), charged: d(0), paid: d(0) }
    acc.charged = acc.charged.plus(e.debit)
    if (e.type === 'GOODS_CHARGE') acc.goods = acc.goods.plus(e.debit)
    if (e.type === 'COMMISSION') acc.commission = acc.commission.plus(e.debit)
    if (e.type === 'ADDITIONAL_FEE' && e.referenceType === 'RECEIVING') acc.transferFee = acc.transferFee.plus(e.debit)
    if (e.type === 'SHIPPING_CHARGE') acc.shipping = acc.shipping.plus(e.debit)
    acc.paid = acc.paid.plus(e.credit)
    perCurrency.set(e.currencyId, acc)
    sums.set(orderId, perCurrency)
  }

  // Deposits and customer credit (owner decision 25 Nov 2026, customerCredit.ts): an order counts as paid by the part
  // of the customer's credit applied to its own charges — its own deposit first (goods, then shipping), then any
  // credit left from the customer's other deposits and overpayments. A deposit larger than its order's charges is
  // therefore not counted twice: the extra stays customer credit or pays another order's charges.
  const credit = known ?? await allocateCustomerCredit(prisma, [...new Set(orderCustomer.values())])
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
        transferFee: money(a.transferFee).toFixed(2),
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

/** What was charged and paid on these orders, read in one query (the hosted database is far: see customerMoneyRows.ts). */
async function loadOrderRows(prisma: Db, orderIds: string[]) {
  interface Rows {
    receivings: Array<{ id: string; customerOrderId: string | null; shipmentId: string | null; lines: Array<{ customerId: string; customerOrderId: string | null; shipmentId: string | null }> }>
    directShipments: Array<{ id: string; customerOrderId: string }>
    collections: Array<{ id: string; shipmentId: string }>
    adjustments: Array<{ id: string; receivingId: string; customerId: string }>
    /** Customer-account entries in force (a reversed entry and its reversal are left out). */
    entries: Array<{ type: string; referenceType: string; referenceId: string; debit: string; credit: string; currencyId: string; code: string; customerId: string }>
  }
  const [row] = await prisma.$queryRaw<Array<{ data: Rows }>>`
    WITH r AS MATERIALIZED (
      SELECT id, customer_order_id FROM receivings
      WHERE customer_order_id = ANY(${orderIds}::uuid[])
        OR id IN (SELECT receiving_id FROM receiving_lines WHERE customer_order_id = ANY(${orderIds}::uuid[]))
    ),
    l AS MATERIALIZED (
      SELECT rl.id, rl.receiving_id, rl.customer_id, rl.customer_order_id, rl.sort_order, s.id AS shipment_id
      FROM receiving_lines rl LEFT JOIN shipments s ON s.receiving_line_id = rl.id
      WHERE rl.receiving_id IN (SELECT id FROM r)
    ),
    rs AS MATERIALIZED (SELECT id, receiving_id FROM shipments WHERE receiving_id IN (SELECT id FROM r)),
    ds AS MATERIALIZED (SELECT id, customer_order_id FROM shipments WHERE customer_order_id = ANY(${orderIds}::uuid[])),
    sh AS MATERIALIZED (
      SELECT id FROM rs UNION SELECT shipment_id FROM l WHERE shipment_id IS NOT NULL UNION SELECT id FROM ds
    ),
    c AS MATERIALIZED (SELECT id, shipment_id FROM collections WHERE shipment_id IN (SELECT id FROM sh)),
    adj AS MATERIALIZED (SELECT id, receiving_id, customer_id FROM goods_cost_adjustments WHERE receiving_id IN (SELECT id FROM r)),
    e AS (
      SELECT * FROM ledger_entries WHERE reference_type = 'RECEIVING' AND reference_id IN (SELECT id FROM r) AND type IN ('GOODS_CHARGE', 'COMMISSION', 'ADDITIONAL_FEE')
      UNION ALL
      SELECT * FROM ledger_entries WHERE reference_type = 'MANUAL' AND reference_id IN (SELECT id FROM adj) AND type = 'GOODS_CHARGE'
      UNION ALL
      SELECT * FROM ledger_entries WHERE reference_type = 'SHIPMENT' AND reference_id IN (SELECT id FROM sh) AND type IN ('SHIPPING_CHARGE', 'ADDITIONAL_FEE')
      UNION ALL
      -- Only the applied part (type COLLECTION); an overpayment is posted separately as ADVANCE and belongs to no order.
      SELECT * FROM ledger_entries WHERE reference_type = 'COLLECTION' AND reference_id IN (SELECT id FROM c) AND type = 'COLLECTION'
    )
    SELECT json_build_object(
      'receivings', (
        SELECT COALESCE(json_agg(json_build_object(
          'id', r.id, 'customerOrderId', r.customer_order_id, 'shipmentId', (SELECT rs.id FROM rs WHERE rs.receiving_id = r.id),
          'lines', (
            SELECT COALESCE(json_agg(json_build_object('customerId', l.customer_id, 'customerOrderId', l.customer_order_id, 'shipmentId', l.shipment_id) ORDER BY l.sort_order, l.id), '[]'::json)
            FROM l WHERE l.receiving_id = r.id
          ))), '[]'::json) FROM r
      ),
      'directShipments', (SELECT COALESCE(json_agg(json_build_object('id', id, 'customerOrderId', customer_order_id)), '[]'::json) FROM ds),
      'collections', (SELECT COALESCE(json_agg(json_build_object('id', id, 'shipmentId', shipment_id)), '[]'::json) FROM c),
      'adjustments', (SELECT COALESCE(json_agg(json_build_object('id', id, 'receivingId', receiving_id, 'customerId', customer_id)), '[]'::json) FROM adj),
      'entries', (
        SELECT COALESCE(json_agg(json_build_object(
          'type', e.type, 'referenceType', e.reference_type, 'referenceId', e.reference_id, 'debit', e.debit::text, 'credit', e.credit::text,
          'currencyId', e.currency_id, 'code', cur.code, 'customerId', a.customer_id) ORDER BY e.entry_number), '[]'::json)
        FROM e
        JOIN accounts a ON a.id = e.account_id AND a.type = 'CUSTOMER'
        JOIN currencies cur ON cur.id = e.currency_id
        WHERE e.reverses_entry_id IS NULL AND NOT EXISTS (SELECT 1 FROM ledger_entries x WHERE x.reverses_entry_id = e.id)
      )
    ) AS data`
  return row.data
}

/** Computes the status and saves it when it changed, so the list filter and the order agree with the ledger. */
export async function refreshOrderPayments(prisma: Db, orderIds: string[], known?: CustomerCredit): Promise<Map<string, OrderPayment>> {
  const computed = await computeOrderPayments(prisma, orderIds, known)
  const stored = known?.source.orders ?? await prisma.customerOrder.findMany({ where: { id: { in: orderIds } }, select: { id: true, paymentStatus: true } })
  const changes = stored.flatMap((o) => {
    const next = computed.get(o.id)?.paymentStatus
    return next && next !== o.paymentStatus ? [{ id: o.id, status: next }] : []
  })
  for (const status of ['UNPAID', 'PARTIAL', 'PAID'] as const) {
    const ids = changes.filter((x) => x.status === status).map((x) => x.id)
    if (ids.length) await prisma.customerOrder.updateMany({ where: { id: { in: ids } }, data: { paymentStatus: status } })
  }
  return computed
}
