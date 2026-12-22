import type { Prisma, PrismaClient } from '@prisma/client'
import { Decimal, d, money } from '../../utils/decimal.js'
import { loadCustomerMoneyRows, type CustomerMoneyRows } from './customerMoneyRows.js'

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

/** Shipping credit notes in force, by shipment, oldest first. */
export function creditNotesOf(rows: Pick<CustomerMoneyRows, 'creditNotes'>): Map<string, Array<{ amount: Decimal; at: Date }>> {
  const out = new Map<string, Array<{ amount: Decimal; at: Date }>>()
  for (const n of rows.creditNotes) out.set(n.shipmentId, [...(out.get(n.shipmentId) ?? []), { amount: money(n.amount), at: new Date(n.at) }])
  return out
}

/**
 * Office credit per delivery id, for every open delivery of the given customers. Deliveries with no office credit
 * are left out of the map.
 */
export async function officeShippingCreditByDelivery(db: Db, customerIds: string[]): Promise<Map<string, Decimal>> {
  const ids = [...new Set(customerIds)].filter(Boolean)
  return ids.length ? officeShippingCreditFrom(await loadCustomerMoneyRows(db, ids)) : new Map()
}

/** The same, from rows already read (customerCredit.ts). */
export function officeShippingCreditFrom(rows: CustomerMoneyRows): Map<string, Decimal> {
  const result = new Map<string, Decimal>()
  // balance: shipping still owed on the ledger; officePaid: shipping paid at the office, net of reversals.
  const figures = new Map(rows.accounts.map((a) => [pairKey(a.customerId, a.currencyId), { balance: money(a.shippingBalance), officePaid: money(a.shippingPaid) }]))
  const open = rows.deliveries.filter((dl) => (OPEN_DELIVERY_STATES as readonly string[]).includes(dl.status))

  // A credit note lowers what the delivery can still owe (creditNoteService.ts).
  const notes = creditNotesOf(rows)
  const remainingOf = new Map(open.map((dl) => {
    const credited = (notes.get(dl.shipmentId) ?? []).reduce((t, n) => t.plus(n.amount), d(0))
    const left = money(d(dl.amountDue.toString()).minus(dl.amountCollected.toString()).minus(credited))
    return [dl.id, left.gt(0) ? left : money(0)]
  }))
  const groups = new Map<string, typeof open>()
  for (const dl of open) {
    const remaining = remainingOf.get(dl.id)!
    if (remaining.lte(0)) continue
    const k = pairKey(dl.customerId, dl.currencyId)
    const list = groups.get(k) ?? []
    list.push(dl)
    groups.set(k, list)
  }

  for (const [k, list] of groups) {
    const openRemaining = list.reduce((s, dl) => s.plus(remainingOf.get(dl.id)!), d(0))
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
      const remaining = remainingOf.get(dl.id)!
      const share = remaining.lt(pool) ? remaining : pool
      result.set(dl.id, share)
      pool = money(pool.minus(share))
    }
  }
  return result
}

// The single-delivery helper and the payment-status refresh now include deposits: see customerCredit.ts
// (doorCreditFor, leftAtDoor) and paymentStatusRefresh.ts (refreshDeliveryPaymentStatuses).
