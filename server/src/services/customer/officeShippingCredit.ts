import type { Prisma, PrismaClient } from '@prisma/client'
import { Decimal, d, money } from '../../utils/decimal.js'

/**
 * P0-2 — office payments count toward what is still owed at the door.
 *
 * A customer can pay shipping at the office (a PAYMENT marked "for shipping" on the customer account). That money is
 * on the customer's ledger, but a delivery only tracks what was collected on it, so before this fix a
 * "pay before release" customer who already paid at the office was still blocked at the door and could be asked to
 * pay twice.
 *
 * Nothing is written here and no allocation is stored: the office credit is worked out from the ledger every time.
 *
 *   shipping balance   = shipping charges − collections − office payments for shipping (reversals included, because
 *                        a reversal entry keeps the type and "applies to" of the entry it cancels)
 *   office paid        = office payments for shipping, net of reversals
 *   open remaining     = Σ (amount due − amount collected) over the customer's open deliveries in that currency
 *   office credit pool = min(office paid, open remaining − max(0, shipping balance))   (never below 0)
 *
 * The pool is given to the open deliveries oldest first. "Still to collect at the door" is the delivery's remaining
 * amount minus its share. Deposits / advances (type ADVANCE) are NOT counted: the invoice deposits/advances rule is
 * still open and is not changed here.
 */

type Db = Prisma.TransactionClient | PrismaClient

/** Delivery states that still expect money at the door. Cancelled / returned deliveries take nothing. */
const OPEN_DELIVERY_STATES = ['READY', 'ASSIGNED', 'OUT_FOR_DELIVERY', 'DELAYED', 'RESCHEDULED', 'FAILED', 'DELIVERED'] as const

const pairKey = (customerId: string, currencyId: string) => `${customerId}|${currencyId}`

/**
 * Per customer and currency:
 *  - balance: shipping still owed on the ledger (positive = the customer owes shipping)
 *  - officePaid: shipping paid at the office (PAYMENT "for shipping", net of reversals)
 */
async function shippingFigures(db: Db, customerIds: string[]): Promise<Map<string, { balance: Decimal; officePaid: Decimal }>> {
  const out = new Map<string, { balance: Decimal; officePaid: Decimal }>()
  if (customerIds.length === 0) return out
  const accounts = await db.account.findMany({
    where: { type: 'CUSTOMER', customerId: { in: customerIds } },
    select: { id: true, customerId: true, currencyId: true },
  })
  if (accounts.length === 0) return out
  const rows = await db.ledgerEntry.groupBy({
    by: ['accountId', 'type'],
    where: {
      accountId: { in: accounts.map((a) => a.id) },
      OR: [
        { type: 'SHIPPING_CHARGE' },
        { type: 'COLLECTION' },
        { type: 'PAYMENT', appliesTo: 'SHIPPING' },
      ],
    },
    _sum: { debit: true, credit: true },
  })
  for (const a of accounts) {
    let balance = d(0)
    let officePaid = d(0)
    for (const r of rows.filter((x) => x.accountId === a.id)) {
      const net = d(r._sum.debit?.toString() ?? '0').minus(r._sum.credit?.toString() ?? '0')
      balance = balance.plus(net)
      if (r.type === 'PAYMENT') officePaid = officePaid.minus(net)
    }
    out.set(pairKey(a.customerId!, a.currencyId), { balance: money(balance), officePaid: money(officePaid) })
  }
  return out
}

/**
 * Office credit per delivery id, for every open delivery of the given customers. Deliveries with no office credit
 * are left out of the map.
 */
export async function officeShippingCreditByDelivery(db: Db, customerIds: string[]): Promise<Map<string, Decimal>> {
  const ids = [...new Set(customerIds)].filter(Boolean)
  const result = new Map<string, Decimal>()
  if (ids.length === 0) return result

  const [figures, open] = await Promise.all([
    shippingFigures(db, ids),
    db.delivery.findMany({
      where: { customerId: { in: ids }, deliveryStatus: { in: [...OPEN_DELIVERY_STATES] } },
      select: { id: true, customerId: true, currencyId: true, amountDue: true, amountCollected: true, createdAt: true },
      // Oldest first; deliveries made in the same check-in share a time, so their sequential number decides.
      orderBy: [{ createdAt: 'asc' }, { deliveryNumber: 'asc' }, { id: 'asc' }],
    }),
  ])

  const groups = new Map<string, typeof open>()
  for (const dl of open) {
    const remaining = money(d(dl.amountDue.toString()).minus(dl.amountCollected.toString()))
    if (remaining.lte(0)) continue
    const k = pairKey(dl.customerId, dl.currencyId)
    const list = groups.get(k) ?? []
    list.push(dl)
    groups.set(k, list)
  }

  for (const [k, list] of groups) {
    const openRemaining = list.reduce((s, dl) => s.plus(d(dl.amountDue.toString()).minus(dl.amountCollected.toString())), d(0))
    const fig = figures.get(k)
    if (!fig || fig.officePaid.lte(0)) continue // no shipping paid at the office: nothing changes at the door
    const balance = fig.balance
    // Never more than what was really paid at the office (a delivery whose charge is not on the ledger, e.g. older
    // or imported data, must not look paid), and never more than the part of the open deliveries the ledger shows paid.
    const deficit = money(openRemaining.minus(balance.gt(0) ? balance : 0))
    let pool = deficit.lt(fig.officePaid) ? deficit : fig.officePaid
    if (pool.lte(0)) continue
    for (const dl of list) {
      if (pool.lte(0)) break
      const remaining = money(d(dl.amountDue.toString()).minus(dl.amountCollected.toString()))
      const share = remaining.lt(pool) ? remaining : pool
      result.set(dl.id, share)
      pool = money(pool.minus(share))
    }
  }
  return result
}

/** Office credit for one delivery (0 when none). */
export async function officeShippingCreditFor(db: Db, delivery: { id: string; customerId: string }): Promise<Decimal> {
  const map = await officeShippingCreditByDelivery(db, [delivery.customerId])
  return map.get(delivery.id) ?? money(0)
}

/**
 * Keeps each open delivery's stored payment status (used by list filters) in line with the office credit, after any
 * money event that can change it: an office payment, a collection, or a reversal. Only the status column is written;
 * amounts are never changed here.
 */
export async function refreshDeliveryPaymentStatuses(db: Db, customerIds: string[]): Promise<number> {
  const ids = [...new Set(customerIds)].filter(Boolean)
  if (ids.length === 0) return 0
  const credit = await officeShippingCreditByDelivery(db, ids)
  const open = await db.delivery.findMany({
    where: { customerId: { in: ids }, deliveryStatus: { in: [...OPEN_DELIVERY_STATES] } },
    select: { id: true, amountDue: true, amountCollected: true, paymentStatus: true },
  })
  let changed = 0
  for (const dl of open) {
    const paid = d(dl.amountCollected.toString()).plus(credit.get(dl.id) ?? 0)
    const due = d(dl.amountDue.toString())
    const status = paid.lte(0) ? 'UNPAID' : paid.lt(due) ? 'PARTIAL' : 'PAID'
    if (status !== dl.paymentStatus) {
      await db.delivery.update({ where: { id: dl.id }, data: { paymentStatus: status } })
      changed++
    }
  }
  return changed
}
