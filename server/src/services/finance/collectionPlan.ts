import type { CollectionInstruction, PaymentRule, Prisma, PrismaClient } from '@prisma/client'
import { writeAudit } from '../../middleware/auth.js'
import { AppError } from '../../utils/errors.js'
import { Decimal, money } from '../../utils/decimal.js'
import { allocateCustomerCredit, leftAtDoor, type CustomerCredit } from '../customer/customerCredit.js'
import { lockRow } from './concurrency.js'

/**
 * What the driver collects now (3 Dec 2026). Decided at dispatch preparation, not at receiving:
 *  - No instruction set → the approved default: the shipping left at the door only (as before).
 *  - FULL → the shipping left at the door + this shipment's goods money still owed (after office payments, deposits,
 *    refunds; computed by the one customer-credit allocation, never stored).
 *  - PARTIAL_ALLOWED → the same full amount is asked, but the driver may take less; the rest stays owed.
 *  - SPECIAL_AMOUNT → an approved amount (never above the full amount); the rest stays owed.
 *  - NONE_ON_ACCOUNT → nothing collected now; the amount stays on the customer's account.
 * The customer's debt never changes because of an instruction: it only changes how much is asked at the door.
 * Who may set it: FULL by dispatch staff (deliveries:assign) or Finance; the others waive or reduce what is collected
 * now, so they need customers:override and a reason (and they release a pay-before-release customer's delivery).
 */
type Db = Prisma.TransactionClient | PrismaClient

export interface CollectionView {
  instruction: CollectionInstruction | null
  /** What the instruction falls back to (the customer's payment rule) when none is set. */
  defaultInstruction: CollectionInstruction | null
  shippingLeft: string
  /** This shipment's goods money still owed (0 when the goods were not funded by the company or are paid). */
  goodsLeft: string
  /** Everything due for this delivery now (shipping left + goods left). */
  fullAmount: string
  /** The one amount the driver is asked to collect now. */
  toCollectNow: string
  /** Goods money already taken at this door (reversed collections not counted). */
  goodsCollected: string
  /** All money taken on this delivery: shipping, goods and any advance (reversed collections not counted). */
  collectedTotal: string
  /** True when the driver may take less than toCollectNow. */
  partialAllowed: boolean
  /** True when the driver must collect toCollectNow before marking the delivery delivered. */
  mustCollectBeforeDelivered: boolean
  reason: string | null
  setAt: string | null
}

const DEFAULT_FOR_RULE: Record<PaymentRule, CollectionInstruction | null> = {
  PAY_BEFORE_RELEASE: null,
  PAY_ON_DELIVERY: null,
  PARTIAL_ALLOWED: null,
  PAY_LATER: null,
}

function goodsLeftFor(credit: CustomerCredit, receivingId: string | null, customerId: string, currencyId: string, paidAtThisDoor: Decimal): Decimal {
  if (!receivingId) return money(0)
  const g = credit.byGoods.get(`${receivingId}|${customerId}`)
  // Goods in another currency than the delivery are never collected with it (they stay on the account).
  if (!g || g.currencyId !== currencyId) return money(0)
  const own = money(g.funded.plus(g.commission).plus(g.transferFee).minus(g.refunded ?? 0))
  let left = money(own.minus(g.office).minus(g.deposit))
  // Goods money already taken at this delivery's door is never asked again, even when the account gave it to older
  // goods first (finance review 8 Dec 2026): the customer paid these goods' amount to the driver.
  const notYetPaidHere = money(own.minus(paidAtThisDoor))
  if (notYetPaidHere.lt(left)) left = notYetPaidHere
  return left.gt(0) ? left : money(0)
}

/** Money collected at each delivery's door (collections not reversed): the goods part, and everything together. */
async function paidAtDoor(db: Db, deliveryIds: string[]): Promise<{ goods: Map<string, Decimal>; all: Map<string, Decimal> }> {
  const out = new Map<string, Decimal>()
  const all = new Map<string, Decimal>()
  const collections = await db.collection.findMany({ where: { deliveryId: { in: deliveryIds }, reversedAt: null }, select: { id: true, deliveryId: true, amount: true } })
  if (!collections.length) return { goods: out, all }
  for (const c of collections) all.set(c.deliveryId, money((all.get(c.deliveryId) ?? money(0)).plus(c.amount.toString())))
  const deliveryOf = new Map(collections.map((c) => [c.id, c.deliveryId]))
  const legs = await db.ledgerEntry.findMany({
    where: { referenceType: 'COLLECTION', referenceId: { in: collections.map((c) => c.id) }, type: 'PAYMENT', appliesTo: 'GOODS', reversalId: null, reversesEntryId: null },
    select: { referenceId: true, credit: true },
  })
  for (const l of legs) {
    const dl = deliveryOf.get(l.referenceId!)
    if (dl) out.set(dl, money((out.get(dl) ?? money(0)).plus(l.credit.toString())))
  }
  return { goods: out, all }
}

/** Collection views for deliveries (any customers). Read-only; one allocation per customer. */
export async function collectionViews(db: Db, deliveryIds: string[]): Promise<Map<string, CollectionView>> {
  const out = new Map<string, CollectionView>()
  if (deliveryIds.length === 0) return out
  const rows = await db.delivery.findMany({
    where: { id: { in: deliveryIds } },
    select: {
      id: true, customerId: true, currencyId: true, amountDue: true, amountCollected: true, deliveryStatus: true, collectionInstruction: true, collectionAmount: true, collectionReason: true, collectionSetAt: true,
      customer: { select: { paymentRule: true } },
      shipment: { select: { receivingId: true, receivingLine: { select: { receivingId: true } } } },
    },
  })
  const credits = await allocateCustomerCredit(db, [...new Set(rows.map((r) => r.customerId))])
  const collectedSince = await collectedAfterInstruction(db, rows)
  const door = await paidAtDoor(db, rows.map((r) => r.id))
  for (const r of rows) {
    const closed = ['CANCELLED', 'RETURNED'].includes(r.deliveryStatus)
    const shippingLeft = closed ? money(0) : leftAtDoor(r, credits.byDelivery.get(r.id))
    const receivingId = r.shipment?.receivingId ?? r.shipment?.receivingLine?.receivingId ?? null
    const goodsLeft = goodsLeftFor(credits, receivingId, r.customerId, r.currencyId, door.goods.get(r.id) ?? money(0))
    const full = money(shippingLeft.plus(goodsLeft))
    const instr = r.collectionInstruction
    let toCollect = shippingLeft
    let partial = false
    let must = false
    // Nothing is collected on a cancelled or returned delivery; what is owed stays on the customer's account.
    if (closed) toCollect = money(0)
    else if (instr === 'FULL') { toCollect = full; must = true }
    else if (instr === 'PARTIAL_ALLOWED') { toCollect = full; partial = true }
    else if (instr === 'NONE_ON_ACCOUNT') { toCollect = money(0) }
    else if (instr === 'SPECIAL_AMOUNT') {
      const approved = money(r.collectionAmount?.toString() ?? '0')
      const stillAsked = money(approved.minus(collectedSince.get(r.id) ?? 0))
      toCollect = stillAsked.gt(full) ? full : stillAsked.lt(0) ? money(0) : stillAsked
      must = true
    }
    out.set(r.id, {
      instruction: instr, defaultInstruction: DEFAULT_FOR_RULE[r.customer.paymentRule],
      shippingLeft: shippingLeft.toFixed(2), goodsLeft: goodsLeft.toFixed(2), fullAmount: full.toFixed(2), toCollectNow: toCollect.toFixed(2),
      goodsCollected: (door.goods.get(r.id) ?? money(0)).toFixed(2), collectedTotal: (door.all.get(r.id) ?? money(0)).toFixed(2),
      partialAllowed: partial, mustCollectBeforeDelivered: must && toCollect.gt(0),
      reason: r.collectionReason, setAt: r.collectionSetAt?.toISOString() ?? null,
    })
  }
  return out
}

async function collectedAfterInstruction(db: Db, rows: Array<{ id: string; collectionInstruction: CollectionInstruction | null; collectionSetAt: Date | null }>) {
  const special = rows.filter((r) => r.collectionInstruction === 'SPECIAL_AMOUNT' && r.collectionSetAt)
  const out = new Map<string, Decimal>()
  for (const r of special) {
    const agg = await db.collection.aggregate({ where: { deliveryId: r.id, reversedAt: null, collectedAt: { gte: r.collectionSetAt! } }, _sum: { amount: true } })
    out.set(r.id, money(agg._sum.amount?.toString() ?? '0'))
  }
  return out
}

/** How much of a collection may go to this shipment's goods (instruction includes goods), and how much is left. */
export async function goodsPortionAllowed(
  tx: Prisma.TransactionClient,
  delivery: { id: string; customerId: string; currencyId: string; collectionInstruction: CollectionInstruction | null },
  credit: CustomerCredit,
): Promise<Decimal> {
  if (!delivery.collectionInstruction || delivery.collectionInstruction === 'NONE_ON_ACCOUNT') return money(0)
  const receivingId = credit.source.deliveries.find((dl) => dl.id === delivery.id)?.receivingId ?? null
  const door = await paidAtDoor(tx, [delivery.id])
  return goodsLeftFor(credit, receivingId, delivery.customerId, delivery.currencyId, door.goods.get(delivery.id) ?? money(0))
}

export async function setCollectionInstruction(
  prisma: PrismaClient,
  input: { deliveryId: string; instruction: CollectionInstruction | null; amount?: string; reason?: string; actorId: string; actorPermissions: readonly string[] },
) {
  const can = (p: string) => input.actorPermissions.includes(p)
  const reducing = input.instruction === 'NONE_ON_ACCOUNT' || input.instruction === 'SPECIAL_AMOUNT' || input.instruction === 'PARTIAL_ALLOWED'
  if (reducing && !can('customers:override')) throw new AppError('FORBIDDEN', 'Only a manager (customer exceptions right) can let a driver collect less than the full amount or nothing now.', 403)
  if (!reducing && !can('deliveries:assign') && !can('finance:write')) throw new AppError('FORBIDDEN', 'You cannot set what the driver collects.', 403)
  const reason = (input.reason ?? '').trim()
  if (reducing && reason.length < 3) throw new AppError('REASON_REQUIRED', 'Write why (at least 3 characters).', 422)
  return prisma.$transaction(async (tx) => {
    await lockRow(tx, 'deliveries', input.deliveryId)
    const delivery = await tx.delivery.findUnique({ where: { id: input.deliveryId }, include: { customer: { select: { paymentRule: true } } } })
    if (!delivery) throw new AppError('DELIVERY_NOT_FOUND', 'Delivery not found.', 404)
    if (['DELIVERED', 'CANCELLED', 'RETURNED'].includes(delivery.deliveryStatus)) throw new AppError('DELIVERY_CLOSED', 'This delivery is finished; nothing more is collected on it.', 422)
    let amount: Decimal | null = null
    if (input.instruction === 'SPECIAL_AMOUNT') {
      amount = money(input.amount ?? '0')
      if (amount.lte(0)) throw new AppError('INVALID_AMOUNT', 'Enter the approved amount to collect.', 422)
      const view = (await collectionViews(tx, [delivery.id])).get(delivery.id)!
      if (amount.gt(view.fullAmount)) throw new AppError('ABOVE_FULL_AMOUNT', `The special amount cannot be more than everything due now (${view.fullAmount}).`, 422)
    }
    const row = await tx.delivery.update({
      where: { id: delivery.id },
      data: { collectionInstruction: input.instruction, collectionAmount: amount?.toString() ?? null, collectionReason: reason || null, collectionSetById: input.actorId, collectionSetAt: new Date() },
    })
    // A pay-before-release customer released without full payment: the manager's decision is the approved exception.
    if (reducing && delivery.customer.paymentRule === 'PAY_BEFORE_RELEASE') {
      const has = await tx.customerException.findFirst({ where: { kind: 'RELEASE_DELIVERY', referenceId: delivery.id } })
      if (!has) await tx.customerException.create({ data: { customerId: delivery.customerId, kind: 'RELEASE_DELIVERY', reason: `Collection instruction ${input.instruction}: ${reason}`, referenceId: delivery.id, grantedById: input.actorId } })
    }
    await writeAudit(tx, { userId: input.actorId, action: 'UPDATE', entityType: 'Delivery', entityId: delivery.id, beforeJson: { collectionInstruction: delivery.collectionInstruction, collectionAmount: delivery.collectionAmount?.toString() ?? null }, afterJson: { collectionInstruction: row.collectionInstruction, collectionAmount: row.collectionAmount?.toString() ?? null, reason: row.collectionReason } })
    return row
  })
}

/** A driver cannot mark a delivery delivered while the required collection is still outstanding. */
export async function assertCollectedForDelivery(tx: Prisma.TransactionClient, deliveryId: string) {
  const view = (await collectionViews(tx, [deliveryId])).get(deliveryId)
  if (view?.mustCollectBeforeDelivered) {
    throw new AppError('COLLECTION_REQUIRED', `Collect ${view.toCollectNow} from the customer first (the office decided this must be paid at delivery). If the customer cannot pay, call the office.`, 422)
  }
}

