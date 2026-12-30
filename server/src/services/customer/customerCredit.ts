import type { Prisma, PrismaClient } from '@prisma/client'
import { Decimal, d, money } from '../../utils/decimal.js'
import { postedSharedShares } from '../finance/goodsPlan.js'
import { creditNotesOf, officeShippingCreditFrom } from './officeShippingCredit.js'
import { loadCustomerMoneyRows, type CustomerMoneyRows } from './customerMoneyRows.js'

/**
 * Where each customer's money goes, worked out from the ledger every time (never stored, so it can never drift).
 * Owner decision, 25 Nov 2026 (docs/acceptance-audit/DEPOSIT_ALLOCATION_RULES.md):
 *
 *  1. Office payments keep their rules: shipping paid at the office goes to the open deliveries oldest first
 *     (officeShippingCredit.ts); goods paid at the office goes to the funded goods oldest first.
 *  2. Customer credit = order deposits and door overpayments (customer ADVANCE credits), not reversed.
 *  3. A deposit taken on an order is applied first to THAT order's charges: its goods (funded goods + commission,
 *     the customer's own part on a shared carton) first, then its shipping (deliveries oldest first).
 *  4. What is left of every deposit, and every overpayment, is applied to the customer's other open charges, oldest
 *     charge first (goods: when the funding was posted; shipping: when the delivery was made at check-in).
 *  5. Anything still left is the customer's unused credit. The same money is never applied twice.
 *  6. Credit is applied in time order: a deposit pays the charges that exist when it is received (rules 3-4); a charge
 *     that arises later takes unused credit (its own order's deposits first). So money already applied to a delivery
 *     never moves away from it later, and a settled delivery is never asked for money again.
 *
 * Eligible charges: shipping of deliveries that still expect money (not cancelled / returned), funded goods, and
 * manual fees Finance charged to the customer (owner decision 25 Nov 2026: additional fees, manual shipping/goods
 * charges, and any extra shipping charge on a shipment beyond its check-in charge). Fees come after goods and shipping
 * inside an order, and like every charge they only take credit in time order (previously settled amounts never move).
 * Office payments are counted per order too (officeToOrder), so the order balance agrees with the door and invoice.
 * Per customer and currency. Amounts in cents with Decimal; no rounding is involved (only whole amounts move).
 *
 * Goods refunds (owner decisions 26 Nov 2026, goodsReturnService.ts): money the merchant gave back for returned goods
 * (or the company wrote off) settles that goods item's own charge first, like a credit note settles its shipment; any
 * part above what that item still charged joins the customer's credit at that time.
 */

type Db = Prisma.TransactionClient | PrismaClient

const OPEN_DELIVERY_STATES = ['READY', 'ASSIGNED', 'OUT_FOR_DELIVERY', 'DELAYED', 'RESCHEDULED', 'FAILED', 'DELIVERED'] as const

export interface DeliveryCredit {
  /** Shipping paid at the office given to this delivery. */
  office: Decimal
  /** Deposit / customer credit given to this delivery. */
  deposit: Decimal
  /** Shipping credit notes that settled this delivery's charge (creditNoteService.ts). */
  credited?: Decimal
  currencyId?: string
}

export interface GoodsCredit {
  receivingId: string
  customerId: string
  currencyId: string
  orderId: string | null
  receivedAt: Date
  /** When the goods money was posted (used for "oldest charge first" across orders). */
  postedAt: Date | null
  /** This customer's funded goods and commission on the receiving (their own part on a shared carton). */
  funded: Decimal
  commission: Decimal
  /** Fee charged to the customer for sending the money outside (percent chosen by the Admin). */
  transferFee: Decimal
  /** This customer's goods value on the receiving. */
  value: Decimal
  /** On a shared receiving: the customer's first line (their goods are shown once, there). */
  firstLineId: string | null
  /** Goods refunds (returned goods) that settled this item's charge (goodsReturnService.ts). */
  refunded: Decimal
  /** Goods paid at the office given to this item. */
  office: Decimal
  /** Deposit / customer credit given to this item. */
  deposit: Decimal
}

export interface CustomerCredit {
  byDelivery: Map<string, DeliveryCredit>
  byGoods: Map<string, GoodsCredit>
  /** Deposit applied to each order's own charges, per currency. */
  depositToOrder: Map<string, Map<string, Decimal>>
  /** Office payments (shipping given to its deliveries, goods given to its goods) counted for each order, per currency. */
  officeToOrder: Map<string, Map<string, Decimal>>
  /** Manual fees and the credit given to each (by ledger entry id). */
  byFee: Map<string, FeeCredit>
  /** Office payments that could not be given to a delivery or a goods item; they join the customer's credit. */
  officeLeftover: Map<string, Decimal>
  /** Credit notes that settled each order's own shipping, per currency (counted as paid on the order). */
  creditedToOrder: Map<string, Map<string, Decimal>>
  /** Goods refunds that settled each order's own goods, per currency (counted as paid on the order). */
  refundedToOrder: Map<string, Map<string, Decimal>>
  /**
   * Part of credit notes above what was still owed on their shipment (the charge was already paid), and of goods
   * refunds above what their goods item still charged: customer credit.
   */
  creditNoteExcess: Map<string, Decimal>
  /**
   * Shipping still charged on cancelled / returned deliveries that office money the customer paid has settled (never
   * deposits — rule R2). Kept apart so the ledger, the statement and the order agree; no charge is cancelled here
   * (credit notes are a separate decision).
   */
  closedSettled: Map<string, Decimal>
  /** Credit left over, per `customerId|currencyId`. */
  unused: Map<string, Decimal>
  /** The rows this was worked out from, so a caller in the same transaction does not read them again. */
  source: { deliveries: CustomerMoneyRows['deliveries']; orders: CustomerMoneyRows['orders'] }
}

export interface FeeCredit {
  entryId: string
  customerId: string
  currencyId: string
  orderId: string | null
  amount: Decimal
  deposit: Decimal
}

const key = (customerId: string, currencyId: string) => `${customerId}|${currencyId}`
const zero = () => money(0)
const min = (a: Decimal, b: Decimal) => (a.lt(b) ? a : b)

interface Charge {
  kind: 'GOODS' | 'SHIPPING' | 'FEE'
  id: string
  customerId: string
  currencyId: string
  orderId: string | null
  open: Decimal
  /** Order inside one order: goods before shipping, then this. */
  withinOrder: string
  /** Order across all charges: when the charge arose. */
  chargedAt: number
}

export async function allocateCustomerCredit(db: Db, customerIdsIn: string[]): Promise<CustomerCredit> {
  const customerIds = [...new Set(customerIdsIn)].filter(Boolean)
  const result: CustomerCredit = { byDelivery: new Map(), byGoods: new Map(), depositToOrder: new Map(), officeToOrder: new Map(), byFee: new Map(), officeLeftover: new Map(), closedSettled: new Map(), creditedToOrder: new Map(), refundedToOrder: new Map(), creditNoteExcess: new Map(), unused: new Map(), source: { deliveries: [], orders: [] } }
  const addTo = (map: Map<string, Map<string, Decimal>>, orderId: string, currencyId: string, amount: Decimal) => {
    const perCurrency = map.get(orderId) ?? new Map<string, Decimal>()
    perCurrency.set(currencyId, money((perCurrency.get(currencyId) ?? zero()).plus(amount)))
    map.set(orderId, perCurrency)
  }
  if (customerIds.length === 0) return result

  // One round trip: everything below is worked out from these rows.
  const rows = await loadCustomerMoneyRows(db, customerIds)
  const { accounts, orders, receivings } = rows
  result.source = { deliveries: rows.deliveries, orders }
  const officeShipping = officeShippingCreditFrom(rows)
  const deliveries = rows.deliveries.filter((dl) => (OPEN_DELIVERY_STATES as readonly string[]).includes(dl.status))
  const closed = rows.deliveries.filter((dl) => dl.status === 'CANCELLED' || dl.status === 'RETURNED')
  const orderCustomer = new Map(orders.map((o) => [o.id, o.customerId]))
  const ownOrder = (orderId: string | null | undefined, customerId: string) => (orderId && orderCustomer.get(orderId) === customerId ? orderId : null)

  // ---- charges: funded goods (with office goods payments taken off, oldest first) ----
  const officeGoodsPool = new Map<string, Decimal>()
  for (const a of accounts) {
    const net = money(a.goodsPaid)
    if (net.gt(0)) officeGoodsPool.set(key(a.customerId, a.currencyId), net)
  }
  const refunds = new Map<string, Array<{ amount: Decimal; at: Date }>>()
  for (const x of rows.refunds) {
    const k = `${x.receivingId}|${x.customerId}`
    refunds.set(k, [...(refunds.get(k) ?? []), { amount: money(x.amount), at: new Date(x.at) }])
  }
  // Additional goods costs (goodsCostService.ts) add to the funded goods of the customer's own part of the carton.
  const extraCosts = new Map(rows.extraCosts.map((x) => [`${x.receivingId}|${x.customerId}`, money(x.amount)]))
  const goods: GoodsCredit[] = []
  for (const r of receivings) {
    const shares = postedSharedShares({ ...r, goodsResponsibility: 'COMPANY_ADVANCES', goodsPostedAt: new Date(r.goodsPostedAt) })
    for (const customerId of customerIds) {
      let part: Pick<GoodsCredit, 'funded' | 'commission' | 'transferFee' | 'value' | 'firstLineId'> | null = null
      if (shares) {
        const mine = shares.filter((x) => x.customerId === customerId)
        if (mine.length) {
          part = {
            funded: money(mine.reduce((t, x) => t.plus(x.funded), d(0))),
            commission: money(mine.reduce((t, x) => t.plus(x.commission), d(0))),
            transferFee: money(mine.reduce((t, x) => t.plus(x.transferFee), d(0))),
            value: money(mine.reduce((t, x) => t.plus(x.value), d(0))),
            firstLineId: mine[0].lineId,
          }
        }
      } else if (r.customerId === customerId) {
        part = {
          funded: money(r.goodsFundedAmount ?? r.goodsInvoiceValue),
          commission: money(r.goodsCommissionAmount ?? '0'),
          transferFee: money(r.goodsTransferFeeAmount ?? '0'),
          value: money(r.goodsInvoiceValue),
          firstLineId: null,
        }
      }
      if (!part) continue
      const extra = extraCosts.get(`${r.id}|${customerId}`)
      if (extra) part.funded = money(part.funded.plus(extra))
      goods.push({
        receivingId: r.id, customerId, currencyId: r.goodsCurrencyId,
        orderId: ownOrder(r.lines.find((l) => l.customerId === customerId && l.customerOrderId)?.customerOrderId ?? r.customerOrderId, customerId),
        receivedAt: new Date(r.receivedAt), postedAt: new Date(r.goodsPostedAt), ...part, refunded: zero(), office: zero(), deposit: zero(),
      })
    }
  }
  goods.sort((a, b) => a.receivedAt.getTime() - b.receivedAt.getTime() || a.receivingId.localeCompare(b.receivingId))
  // Goods refunds first: they settle their own goods item; the part above what it charged becomes customer credit.
  const refundExcess: Array<{ customerId: string; currencyId: string; amount: Decimal; at: Date }> = []
  for (const g of goods) {
    let owed = money(g.funded.plus(g.commission).plus(g.transferFee))
    for (const x of refunds.get(`${g.receivingId}|${g.customerId}`) ?? []) {
      const take = owed.gt(0) ? min(x.amount, owed) : zero()
      g.refunded = money(g.refunded.plus(take))
      owed = money(owed.minus(take))
      const extra = money(x.amount.minus(take))
      if (extra.gt(0)) {
        refundExcess.push({ customerId: g.customerId, currencyId: g.currencyId, amount: extra, at: x.at })
        const k = key(g.customerId, g.currencyId)
        result.creditNoteExcess.set(k, money((result.creditNoteExcess.get(k) ?? zero()).plus(extra)))
      }
    }
    if (g.refunded.gt(0) && g.orderId) addTo(result.refundedToOrder, g.orderId, g.currencyId, g.refunded)
  }
  for (const g of goods) {
    const k = key(g.customerId, g.currencyId)
    const pool = officeGoodsPool.get(k) ?? zero()
    const owed = money(g.funded.plus(g.commission).plus(g.transferFee).minus(g.refunded))
    const take = min(pool, owed)
    g.office = take
    officeGoodsPool.set(k, money(pool.minus(take)))
    if (take.gt(0) && g.orderId) addTo(result.officeToOrder, g.orderId, g.currencyId, take)
    result.byGoods.set(`${g.receivingId}|${g.customerId}`, g)
  }

  // ---- charges: shipping of open deliveries (with office shipping credit taken off) ----
  const charges: Charge[] = []
  for (const g of goods) {
    const open = money(g.funded.plus(g.commission).plus(g.transferFee).minus(g.refunded).minus(g.office))
    if (open.lte(0)) continue
    charges.push({
      kind: 'GOODS', id: `${g.receivingId}|${g.customerId}`, customerId: g.customerId, currencyId: g.currencyId, orderId: g.orderId, open,
      withinOrder: `0|${g.receivedAt.toISOString()}|${g.receivingId}`,
      chargedAt: (g.postedAt ?? g.receivedAt).getTime(),
    })
  }
  // Shipping credit notes (open and cancelled / returned deliveries): a credit note settles its own shipment first;
  // what it gives above what was still owed (the charge was already paid) becomes customer credit at that time.
  const notes = creditNotesOf(rows)
  const noteExcess: Array<{ customerId: string; currencyId: string; amount: Decimal; at: Date }> = []
  const creditedOn = (dl: { id: string; customerId: string; currencyId: string; amountDue: string; amountCollected: string; shipmentId: string }, orderId: string | null) => {
    let owed = money(d(dl.amountDue.toString()).minus(dl.amountCollected.toString()))
    let credited = zero()
    for (const n of notes.get(dl.shipmentId) ?? []) {
      const take = owed.gt(0) ? min(n.amount, owed) : zero()
      credited = money(credited.plus(take))
      owed = money(owed.minus(take))
      const extra = money(n.amount.minus(take))
      if (extra.gt(0)) {
        noteExcess.push({ customerId: dl.customerId, currencyId: dl.currencyId, amount: extra, at: n.at })
        const k = key(dl.customerId, dl.currencyId)
        result.creditNoteExcess.set(k, money((result.creditNoteExcess.get(k) ?? zero()).plus(extra)))
      }
    }
    if (credited.gt(0) && orderId) addTo(result.creditedToOrder, orderId, dl.currencyId, credited)
    return credited
  }
  const orderOfDelivery = (dl: { customerId: string; orderId: string | null }) => ownOrder(dl.orderId, dl.customerId)

  // Cancelled / returned deliveries: credit notes first (before credit is applied, so their extra is in time).
  const closedCredited = new Map(closed.map((dl) => [dl.id, creditedOn(dl, orderOfDelivery(dl))]))

  for (const dl of deliveries) {
    const office = officeShipping.get(dl.id) ?? zero()
    const orderId = orderOfDelivery(dl)
    const credited = creditedOn(dl, orderId)
    result.byDelivery.set(dl.id, { office, deposit: zero(), credited, currencyId: dl.currencyId })
    if (office.gt(0) && orderId) addTo(result.officeToOrder, orderId, dl.currencyId, office)
    const open = money(d(dl.amountDue).minus(dl.amountCollected).minus(credited).minus(office))
    if (open.lte(0)) continue
    charges.push({
      kind: 'SHIPPING', id: dl.id, customerId: dl.customerId, currencyId: dl.currencyId, orderId, open,
      withinOrder: `1|${new Date(dl.createdAt).toISOString()}|${dl.deliveryNumber}|${dl.id}`,
      chargedAt: new Date(dl.createdAt).getTime(),
    })
  }

  // ---- charges: manual fees charged by Finance (not reversed) ----
  const accountOf = new Map(accounts.map((a) => [a.id, a]))
  // A shipment's first SHIPPING_CHARGE is its check-in charge (the delivery); any later one is a manual fee.
  // (Additional goods costs count as goods funding, not as a fee: the loader leaves them out.)
  const seenShipment = new Set<string>()
  for (const e of rows.debits) {
    if (e.type === 'SHIPPING_CHARGE' && e.referenceType === 'SHIPMENT') {
      if (!e.referenceId || !seenShipment.has(e.referenceId)) { if (e.referenceId) seenShipment.add(e.referenceId); continue }
    }
    const acc = accountOf.get(e.accountId)!
    const orderId = e.referenceType === 'SHIPMENT' && e.referenceId ? ownOrder(e.shipmentOrderId, acc.customerId) : null
    const amount = money(e.amount)
    const at = new Date(e.at)
    result.byFee.set(e.id, { entryId: e.id, customerId: acc.customerId, currencyId: acc.currencyId, orderId, amount, deposit: zero() })
    charges.push({
      kind: 'FEE', id: e.id, customerId: acc.customerId, currencyId: acc.currencyId, orderId, open: amount,
      withinOrder: `2|${at.toISOString()}|${e.entryNumber}`,
      chargedAt: at.getTime(),
    })
  }

  // ---- office money that found no delivery / goods item (e.g. paid "for shipping" with only a fee open, or kept as
  // credit): it joins the customer's credit from the time of the last such payment, so it pays open fees and other
  // charges like any credit and is never left unaccounted for. ----
  const officeCredits: Array<{ accountId: string; amount: Decimal; at: Date }> = []
  for (const a of accounts) {
    const k = key(a.customerId, a.currencyId)
    const shipNet = money(a.shippingPaid)
    const shipGiven = deliveries.filter((dl) => dl.customerId === a.customerId && dl.currencyId === a.currencyId)
      .reduce((t, dl) => t.plus(result.byDelivery.get(dl.id)?.office ?? 0), d(0))
    const shipLeft = money(shipNet.minus(shipGiven))
    const goodsLeft = officeGoodsPool.get(k) ?? zero()
    if (shipLeft.gt(0) && a.shippingPaidAt) officeCredits.push({ accountId: a.id, amount: shipLeft, at: new Date(a.shippingPaidAt) })
    if (goodsLeft.gt(0) && a.goodsPaidAt) officeCredits.push({ accountId: a.id, amount: goodsLeft, at: new Date(a.goodsPaidAt) })
    const left = money((shipLeft.gt(0) ? shipLeft : zero()).plus(goodsLeft))
    if (left.gt(0)) result.officeLeftover.set(k, left)
  }

  // ---- credits: deposits and overpayments still in force, oldest first ----

  const give = (c: Charge, amount: Decimal) => {
    c.open = money(c.open.minus(amount))
    if (c.kind === 'SHIPPING') {
      const row = result.byDelivery.get(c.id)!
      row.deposit = money(row.deposit.plus(amount))
    } else if (c.kind === 'FEE') {
      const row = result.byFee.get(c.id)!
      row.deposit = money(row.deposit.plus(amount))
    } else {
      const row = result.byGoods.get(c.id)!
      row.deposit = money(row.deposit.plus(amount))
    }
    if (c.orderId) addTo(result.depositToOrder, c.orderId, c.currencyId, amount)
  }

  // Credit is applied in time order, so money already applied never moves to a later charge (stable door amounts):
  //  - when a deposit / overpayment is received it pays the charges that exist at that moment: its own order's first
  //    (goods, then shipping, oldest first), then the customer's other charges, oldest charge first; the rest is
  //    kept as unused credit (remembering the order it came from);
  //  - when a charge arises later it takes unused credit, the same order's deposits first, then the oldest credit.
  type Unused = { amount: Decimal; orderId: string | null; at: number; seq: number; office?: boolean }
  type Event = { at: number; kind: 0 | 1; seq: number; charge?: Charge; credit?: { amount: Decimal; orderId: string | null; customerId: string; currencyId: string; office?: boolean } }
  const events: Event[] = []
  let n = 0
  for (const c of charges) events.push({ at: c.chargedAt, kind: 0, seq: n++, charge: c })
  for (const e of rows.advances) {
    const acc = accountOf.get(e.accountId)!
    const orderId = e.referenceType === 'MANUAL' ? ownOrder(e.referenceId, acc.customerId) : null
    events.push({ at: new Date(e.at).getTime(), kind: 1, seq: n++, credit: { amount: money(e.amount), orderId, customerId: acc.customerId, currencyId: acc.currencyId } })
  }
  for (const x of [...noteExcess, ...refundExcess]) {
    events.push({ at: x.at.getTime(), kind: 1, seq: n++, credit: { amount: x.amount, orderId: null, customerId: x.customerId, currencyId: x.currencyId } })
  }
  for (const o of officeCredits) {
    const acc = accountOf.get(o.accountId)!
    events.push({ at: o.at.getTime(), kind: 1, seq: n++, credit: { amount: o.amount, orderId: null, customerId: acc.customerId, currencyId: acc.currencyId, office: true } })
  }
  // Same instant: the charge first, then the credit (a deposit recorded with the charge pays it).
  events.sort((x, y) => x.at - y.at || x.kind - y.kind || x.seq - y.seq)

  const unusedBy = new Map<string, Unused[]>()
  const existing: Charge[] = []
  for (const ev of events) {
    if (ev.charge) {
      const c = ev.charge
      existing.push(c)
      const list = unusedBy.get(key(c.customerId, c.currencyId)) ?? []
      const ordered = [...list].sort((x, y) => Number(y.orderId === c.orderId && c.orderId !== null) - Number(x.orderId === c.orderId && c.orderId !== null) || x.at - y.at || x.seq - y.seq)
      for (const u of ordered) {
        if (c.open.lte(0)) break
        if (u.amount.lte(0)) continue
        const take = min(u.amount, c.open)
        give(c, take)
        u.amount = money(u.amount.minus(take))
      }
      unusedBy.set(key(c.customerId, c.currencyId), list.filter((u) => u.amount.gt(0)))
      continue
    }
    const cr = ev.credit!
    let left = cr.amount
    const mine = existing.filter((c) => c.customerId === cr.customerId && c.currencyId === cr.currencyId && c.open.gt(0))
    const own = cr.orderId ? mine.filter((c) => c.orderId === cr.orderId).sort((x, y) => x.withinOrder.localeCompare(y.withinOrder)) : []
    const others = mine.filter((c) => !own.includes(c)).sort((x, y) => x.chargedAt - y.chargedAt || x.withinOrder.localeCompare(y.withinOrder))
    for (const c of [...own, ...others]) {
      if (left.lte(0)) break
      const take = min(left, c.open)
      give(c, take)
      left = money(left.minus(take))
    }
    if (left.gt(0)) {
      const k = key(cr.customerId, cr.currencyId)
      unusedBy.set(k, [...(unusedBy.get(k) ?? []), { amount: left, orderId: cr.orderId, at: ev.at, seq: ev.seq, office: cr.office }])
    }
  }
  // Office money still unused settles shipping still charged on the customer's cancelled / returned deliveries (oldest
  // first): the customer paid the account at the office, and that charge is on the account. Deposits never do (R2).
  for (const dl of closed) {
    const credited = closedCredited.get(dl.id) ?? zero()
    result.byDelivery.set(dl.id, { office: zero(), deposit: zero(), credited, currencyId: dl.currencyId })
    let open = money(d(dl.amountDue).minus(dl.amountCollected).minus(credited))
    if (open.lte(0)) continue
    const list = (unusedBy.get(key(dl.customerId, dl.currencyId)) ?? []).filter((u) => u.office && u.amount.gt(0)).sort((x, y) => x.at - y.at || x.seq - y.seq)
    let settled = zero()
    for (const u of list) {
      if (open.lte(0)) break
      const take = min(u.amount, open)
      u.amount = money(u.amount.minus(take))
      open = money(open.minus(take))
      settled = money(settled.plus(take))
    }
    if (settled.gt(0)) {
      result.closedSettled.set(dl.id, settled)
      const orderId = orderOfDelivery(dl)
      if (orderId) addTo(result.officeToOrder, orderId, dl.currencyId, settled)
    }
  }

  for (const [k, list] of unusedBy) {
    const total = list.reduce((t, u) => t.plus(u.amount), d(0))
    if (total.gt(0)) result.unused.set(k, money(total))
  }
  return result
}

/** Office and deposit credit of one delivery (zero when none). */
export async function doorCreditFor(db: Db, delivery: { id: string; customerId: string }): Promise<DeliveryCredit> {
  const all = await allocateCustomerCredit(db, [delivery.customerId])
  return all.byDelivery.get(delivery.id) ?? { office: zero(), deposit: zero() }
}

/** What is still to collect at the door: due − collected − credit notes − office credit − deposit credit (never below zero). */
export function leftAtDoor(delivery: { amountDue: Decimal.Value | { toString(): string }; amountCollected: Decimal.Value | { toString(): string } }, credit: DeliveryCredit | undefined): Decimal {
  const left = money(d(delivery.amountDue.toString()).minus(delivery.amountCollected.toString()).minus(credit?.credited ?? 0).minus(credit?.office ?? 0).minus(credit?.deposit ?? 0))
  return left.gt(0) ? left : zero()
}
