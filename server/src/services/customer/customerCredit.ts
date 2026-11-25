import type { Prisma, PrismaClient } from '@prisma/client'
import { Decimal, d, money } from '../../utils/decimal.js'
import { postedSharedShares } from '../finance/goodsPlan.js'
import { officeShippingCreditByDelivery } from './officeShippingCredit.js'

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
 * Eligible charges: shipping of deliveries that still expect money (not cancelled / returned) and funded goods.
 * Per customer and currency. Amounts in cents with Decimal; no rounding is involved (only whole amounts move).
 */

type Db = Prisma.TransactionClient | PrismaClient

const OPEN_DELIVERY_STATES = ['READY', 'ASSIGNED', 'OUT_FOR_DELIVERY', 'DELAYED', 'RESCHEDULED', 'FAILED', 'DELIVERED'] as const

export interface DeliveryCredit {
  /** Shipping paid at the office given to this delivery. */
  office: Decimal
  /** Deposit / customer credit given to this delivery. */
  deposit: Decimal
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
  /** This customer's goods value on the receiving. */
  value: Decimal
  /** On a shared receiving: the customer's first line (their goods are shown once, there). */
  firstLineId: string | null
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
  /** Credit left over, per `customerId|currencyId`. */
  unused: Map<string, Decimal>
}

const key = (customerId: string, currencyId: string) => `${customerId}|${currencyId}`
const zero = () => money(0)
const min = (a: Decimal, b: Decimal) => (a.lt(b) ? a : b)

interface Charge {
  kind: 'GOODS' | 'SHIPPING'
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
  const result: CustomerCredit = { byDelivery: new Map(), byGoods: new Map(), depositToOrder: new Map(), unused: new Map() }
  if (customerIds.length === 0) return result

  const [officeShipping, deliveries, receivings, accounts, orders] = await Promise.all([
    officeShippingCreditByDelivery(db, customerIds),
    db.delivery.findMany({
      where: { customerId: { in: customerIds }, deliveryStatus: { in: [...OPEN_DELIVERY_STATES] } },
      select: {
        id: true, customerId: true, currencyId: true, amountDue: true, amountCollected: true, createdAt: true, deliveryNumber: true,
        shipment: {
          select: {
            customerOrderId: true,
            receiving: { select: { merchantOrder: { select: { customerOrderId: true } } } },
            receivingLine: { select: { receiving: { select: { merchantOrder: { select: { customerOrderId: true } } } } } },
          },
        },
      },
    }),
    db.receiving.findMany({
      where: {
        goodsPostedAt: { not: null },
        goodsResponsibility: 'COMPANY_ADVANCES',
        OR: [{ customerId: { in: customerIds } }, { lines: { some: { customerId: { in: customerIds } } } }],
      },
      select: {
        id: true, customerId: true, merchantId: true, receivedAt: true, goodsPostedAt: true, goodsCurrencyId: true,
        goodsInvoiceValue: true, goodsFundedAmount: true, goodsCommissionAmount: true, goodsResponsibility: true,
        merchantOrder: { select: { customerOrderId: true } },
        lines: { select: { id: true, customerId: true, merchantId: true, goodsInvoiceValue: true, noGoodsValue: true, sortOrder: true }, orderBy: { sortOrder: 'asc' } },
      },
    }),
    db.account.findMany({ where: { type: 'CUSTOMER', customerId: { in: customerIds } }, select: { id: true, customerId: true, currencyId: true } }),
    db.customerOrder.findMany({ where: { customerId: { in: customerIds } }, select: { id: true, customerId: true } }),
  ])
  const orderCustomer = new Map(orders.map((o) => [o.id, o.customerId]))
  const ownOrder = (orderId: string | null | undefined, customerId: string) => (orderId && orderCustomer.get(orderId) === customerId ? orderId : null)

  // ---- charges: funded goods (with office goods payments taken off, oldest first) ----
  const goodsPaid = accounts.length
    ? await db.ledgerEntry.groupBy({
      by: ['accountId'],
      where: { accountId: { in: accounts.map((a) => a.id) }, type: 'PAYMENT', appliesTo: 'GOODS' },
      _sum: { credit: true, debit: true },
    })
    : []
  const officeGoodsPool = new Map<string, Decimal>()
  for (const a of accounts) {
    const row = goodsPaid.find((r) => r.accountId === a.id)
    const net = money(d(row?._sum.credit?.toString() ?? '0').minus(row?._sum.debit?.toString() ?? '0'))
    if (net.gt(0)) officeGoodsPool.set(key(a.customerId!, a.currencyId), net)
  }
  const goods: GoodsCredit[] = []
  for (const r of receivings) {
    const shares = postedSharedShares(r)
    for (const customerId of customerIds) {
      let part: Pick<GoodsCredit, 'funded' | 'commission' | 'value' | 'firstLineId'> | null = null
      if (shares) {
        const mine = shares.filter((x) => x.customerId === customerId)
        if (mine.length) {
          part = {
            funded: money(mine.reduce((t, x) => t.plus(x.funded), d(0))),
            commission: money(mine.reduce((t, x) => t.plus(x.commission), d(0))),
            value: money(mine.reduce((t, x) => t.plus(x.value), d(0))),
            firstLineId: mine[0].lineId,
          }
        }
      } else if (r.customerId === customerId) {
        part = {
          funded: money((r.goodsFundedAmount ?? r.goodsInvoiceValue).toString()),
          commission: money(r.goodsCommissionAmount?.toString() ?? '0'),
          value: money(r.goodsInvoiceValue.toString()),
          firstLineId: null,
        }
      }
      if (!part) continue
      goods.push({
        receivingId: r.id, customerId, currencyId: r.goodsCurrencyId,
        orderId: ownOrder(r.merchantOrder?.customerOrderId, customerId),
        receivedAt: r.receivedAt, postedAt: r.goodsPostedAt, ...part, office: zero(), deposit: zero(),
      })
    }
  }
  goods.sort((a, b) => a.receivedAt.getTime() - b.receivedAt.getTime() || a.receivingId.localeCompare(b.receivingId))
  for (const g of goods) {
    const k = key(g.customerId, g.currencyId)
    const pool = officeGoodsPool.get(k) ?? zero()
    const owed = money(g.funded.plus(g.commission))
    const take = min(pool, owed)
    g.office = take
    officeGoodsPool.set(k, money(pool.minus(take)))
    result.byGoods.set(`${g.receivingId}|${g.customerId}`, g)
  }

  // ---- charges: shipping of open deliveries (with office shipping credit taken off) ----
  const charges: Charge[] = []
  for (const g of goods) {
    const open = money(g.funded.plus(g.commission).minus(g.office))
    if (open.lte(0)) continue
    charges.push({
      kind: 'GOODS', id: `${g.receivingId}|${g.customerId}`, customerId: g.customerId, currencyId: g.currencyId, orderId: g.orderId, open,
      withinOrder: `0|${g.receivedAt.toISOString()}|${g.receivingId}`,
      chargedAt: (g.postedAt ?? g.receivedAt).getTime(),
    })
  }
  for (const dl of deliveries) {
    const office = officeShipping.get(dl.id) ?? zero()
    result.byDelivery.set(dl.id, { office, deposit: zero(), currencyId: dl.currencyId })
    const open = money(d(dl.amountDue.toString()).minus(dl.amountCollected.toString()).minus(office))
    if (open.lte(0)) continue
    const s = dl.shipment
    const orderId = ownOrder(
      s?.customerOrderId ?? s?.receiving?.merchantOrder?.customerOrderId ?? s?.receivingLine?.receiving.merchantOrder?.customerOrderId,
      dl.customerId,
    )
    charges.push({
      kind: 'SHIPPING', id: dl.id, customerId: dl.customerId, currencyId: dl.currencyId, orderId, open,
      withinOrder: `1|${dl.createdAt.toISOString()}|${dl.deliveryNumber}|${dl.id}`,
      chargedAt: dl.createdAt.getTime(),
    })
  }

  // ---- credits: deposits and overpayments still in force, oldest first ----
  const credits = accounts.length
    ? await db.ledgerEntry.findMany({
      where: { accountId: { in: accounts.map((a) => a.id) }, type: 'ADVANCE', reversalId: null, reversesEntryId: null, credit: { gt: 0 } },
      select: { id: true, accountId: true, credit: true, referenceType: true, referenceId: true, occurredAt: true, entryNumber: true },
      orderBy: [{ occurredAt: 'asc' }, { entryNumber: 'asc' }],
    })
    : []
  const accountOf = new Map(accounts.map((a) => [a.id, a]))

  const give = (c: Charge, amount: Decimal) => {
    c.open = money(c.open.minus(amount))
    if (c.kind === 'SHIPPING') {
      const row = result.byDelivery.get(c.id)!
      row.deposit = money(row.deposit.plus(amount))
    } else {
      const row = result.byGoods.get(c.id)!
      row.deposit = money(row.deposit.plus(amount))
    }
    if (c.orderId) {
      const perCurrency = result.depositToOrder.get(c.orderId) ?? new Map<string, Decimal>()
      perCurrency.set(c.currencyId, money((perCurrency.get(c.currencyId) ?? zero()).plus(amount)))
      result.depositToOrder.set(c.orderId, perCurrency)
    }
  }

  // Credit is applied in time order, so money already applied never moves to a later charge (stable door amounts):
  //  - when a deposit / overpayment is received it pays the charges that exist at that moment: its own order's first
  //    (goods, then shipping, oldest first), then the customer's other charges, oldest charge first; the rest is
  //    kept as unused credit (remembering the order it came from);
  //  - when a charge arises later it takes unused credit, the same order's deposits first, then the oldest credit.
  type Unused = { amount: Decimal; orderId: string | null; at: number; seq: number }
  type Event = { at: number; kind: 0 | 1; seq: number; charge?: Charge; credit?: { amount: Decimal; orderId: string | null; customerId: string; currencyId: string } }
  const events: Event[] = []
  let n = 0
  for (const c of charges) events.push({ at: c.chargedAt, kind: 0, seq: n++, charge: c })
  for (const e of credits) {
    const acc = accountOf.get(e.accountId)!
    const orderId = e.referenceType === 'MANUAL' ? ownOrder(e.referenceId, acc.customerId!) : null
    events.push({ at: e.occurredAt.getTime(), kind: 1, seq: n++, credit: { amount: money(e.credit.toString()), orderId, customerId: acc.customerId!, currencyId: acc.currencyId } })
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
      unusedBy.set(k, [...(unusedBy.get(k) ?? []), { amount: left, orderId: cr.orderId, at: ev.at, seq: ev.seq }])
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

/** What is still to collect at the door: due − collected − office credit − deposit credit (never below zero). */
export function leftAtDoor(delivery: { amountDue: Decimal.Value | { toString(): string }; amountCollected: Decimal.Value | { toString(): string } }, credit: DeliveryCredit | undefined): Decimal {
  const left = money(d(delivery.amountDue.toString()).minus(delivery.amountCollected.toString()).minus(credit?.office ?? 0).minus(credit?.deposit ?? 0))
  return left.gt(0) ? left : zero()
}
