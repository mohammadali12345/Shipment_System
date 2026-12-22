import type { Prisma, PrismaClient } from '@prisma/client'
import { Decimal, d, money } from '../../utils/decimal.js'
import { businessDate, startOfBusinessDay } from '../../utils/businessDay.js'
import { collectionViews } from './collectionPlan.js'

/** Everything a driver has to do with money, and all their work, worked out from the records (nothing is stored). */

type Totals = Map<string, Decimal>
const add = (m: Totals, code: string, amount: Decimal.Value) => m.set(code, money((m.get(code) ?? d(0)).plus(amount)))
export const totalsToList = (m: Totals | undefined) => [...(m ?? new Map<string, Decimal>()).entries()].filter(([, v]) => !v.isZero()).sort(([a], [b]) => a.localeCompare(b)).map(([code, v]) => ({ code, amount: v.toFixed(2) }))

/** Jobs a driver still has to do. */
export const OPEN_JOBS = ['ASSIGNED', 'OUT_FOR_DELIVERY', 'DELAYED', 'RESCHEDULED', 'FAILED'] as const

/**
 * What each driver still has to collect: `open` on jobs not finished, `delivered` on goods already given to the customer.
 * The same amount as on the driver's own card: office payments, deposits, goods money and the office's instruction count.
 */
export async function driversToCollect(prisma: PrismaClient, driverIds: string[]): Promise<Map<string, { open: Totals; delivered: Totals }>> {
  const out = new Map(driverIds.map((id) => [id, { open: new Map() as Totals, delivered: new Map() as Totals }]))
  const rows = await prisma.delivery.findMany({
    where: {
      driverId: { in: driverIds }, deliveryStatus: { in: [...OPEN_JOBS, 'DELIVERED'] },
      // Shipping can be paid while the office also asked for the goods money.
      OR: [{ paymentStatus: { not: 'PAID' } }, { collectionInstruction: { not: null } }],
    },
    select: { id: true, driverId: true, deliveryStatus: true, currency: { select: { code: true } } },
  })
  const views = await collectionViews(prisma, rows.map((r) => r.id))
  for (const r of rows) {
    const amount = views.get(r.id)?.toCollectNow ?? '0'
    if (Number(amount) > 0) add(out.get(r.driverId!)![r.deliveryStatus === 'DELIVERED' ? 'delivered' : 'open'], r.currency.code, amount)
  }
  return out
}

export type DriverMoneyEvent = {
  id: string
  at: Date
  kind: 'COLLECTION' | 'HANDOVER' | 'EARNING' | 'EARNING_PAID' | 'ADVANCE_GIVEN' | 'ADVANCE_REPAID' | 'SHORTAGE' | 'SHORTAGE_CLEARED' | 'CASH_CHANGE'
  number: string | null
  amount: string
  currency: string
  /** Reversed by the office: shown, never counted. */
  reversed: boolean
  method?: string
  /** Collection: what the money paid. */
  forShipping?: string
  forGoods?: string
  advance?: string
  /** Handover: what was confirmed missing and what the driver still held afterwards. */
  shortage?: string
  stillHolding?: string
  customer?: { id: string; name: string; code: string } | null
  shipmentNumber?: string | null
  deliveryId?: string | null
  by?: string | null
}

const KIND: Record<string, [debit: DriverMoneyEvent['kind'], credit: DriverMoneyEvent['kind']]> = {
  MAIN: ['CASH_CHANGE', 'CASH_CHANGE'],
  DRIVER_EARNINGS: ['EARNING_PAID', 'EARNING'],
  DRIVER_ADVANCE: ['ADVANCE_GIVEN', 'ADVANCE_REPAID'],
  DRIVER_SHORTAGE: ['SHORTAGE', 'SHORTAGE_CLEARED'],
}

/** One driver's money, newest first, with totals per currency (all time, not only the rows shown). */
export async function driverMoneyHistory(prisma: PrismaClient, driverId: string, limit = 100) {
  const take = limit + 1
  const today = startOfBusinessDay(businessDate(new Date()))
  const live = { driverId, reversedAt: null } satisfies Prisma.CollectionWhereInput
  const own = {
    account: { driverId }, reversesEntryId: null, referenceType: { notIn: ['COLLECTION', 'HANDOVER', 'REVERSAL'] },
  } satisfies Prisma.LedgerEntryWhereInput
  const customer = { select: { id: true, name: true, code: true } }
  const [collections, collected, collectedToday, handovers, entries, earned, due, currencies] = await Promise.all([
    prisma.collection.findMany({
      where: { driverId }, orderBy: { collectedAt: 'desc' }, take,
      include: { currency: true, customer, shipment: { select: { shipmentNumber: true } }, createdBy: { select: { name: true } } },
    }),
    prisma.collection.groupBy({ by: ['currencyId'], where: live, _sum: { amount: true }, _count: true }),
    prisma.collection.groupBy({ by: ['currencyId'], where: { ...live, collectedAt: { gte: today } }, _sum: { amount: true } }),
    prisma.handover.findMany({ where: { driverId }, orderBy: { handedOverAt: 'desc' }, include: { currency: true, createdBy: { select: { name: true } } } }),
    prisma.ledgerEntry.findMany({ where: own, orderBy: { occurredAt: 'desc' }, take, include: { account: { select: { purpose: true } }, currency: true, createdBy: { select: { name: true } } } }),
    prisma.ledgerEntry.groupBy({ by: ['currencyId'], where: { ...own, account: { driverId, purpose: 'DRIVER_EARNINGS' }, reversalId: null }, _sum: { credit: true } }),
    driversToCollect(prisma, [driverId]),
    prisma.currency.findMany({ select: { id: true, code: true } }),
  ])
  const code = new Map(currencies.map((c) => [c.id, c.code]))

  // A handover is reversed when every one of its entries is (a shortage alone can be reversed separately).
  const legs = await prisma.ledgerEntry.findMany({ where: { referenceType: 'HANDOVER', referenceId: { in: handovers.map((h) => h.id) }, reversesEntryId: null }, select: { referenceId: true, reversalId: true } })
  const standing = new Set(legs.filter((l) => !l.reversalId).map((l) => l.referenceId))
  const reversedHandover = (id: string) => legs.some((l) => l.referenceId === id) && !standing.has(id)

  const jobIds = entries.flatMap((e) => (e.referenceType === 'DELIVERY' && e.referenceId ? [e.referenceId] : []))
  const jobs = new Map((await prisma.delivery.findMany({ where: { id: { in: jobIds } }, select: { id: true, customer, shipment: { select: { shipmentNumber: true } } } })).map((j) => [j.id, j]))

  // What each payment was for (shipping, goods, or kept as the customer's advance), from its own postings.
  const paidFor = await prisma.ledgerEntry.findMany({ where: { referenceType: 'COLLECTION', referenceId: { in: collections.map((c) => c.id) }, reversesEntryId: null, account: { type: 'CUSTOMER' } }, select: { referenceId: true, type: true, credit: true } })
  const part = (id: string, type: string) => money(paidFor.filter((e) => e.referenceId === id && e.type === type).reduce((t, e) => t.plus(e.credit.toString()), money(0))).toFixed(2)

  const events: DriverMoneyEvent[] = [
    ...collections.map((c): DriverMoneyEvent => ({
      id: c.id, at: c.collectedAt, kind: 'COLLECTION', number: c.collectionNumber, amount: money(c.amount.toString()).toFixed(2), currency: c.currency.code, reversed: Boolean(c.reversedAt),
      method: c.paymentMethod, customer: c.customer, shipmentNumber: c.shipment.shipmentNumber, deliveryId: c.deliveryId, by: c.createdBy.name,
      forShipping: part(c.id, 'COLLECTION'), forGoods: part(c.id, 'PAYMENT'), advance: part(c.id, 'ADVANCE'),
    })),
    ...handovers.map((h): DriverMoneyEvent => ({
      id: h.id, at: h.handedOverAt, kind: 'HANDOVER', number: h.handoverNumber, amount: money(h.amountReceived.toString()).toFixed(2), currency: h.currency.code, reversed: reversedHandover(h.id),
      shortage: money(h.shortageRecorded.toString()).toFixed(2), stillHolding: money(h.stillHolding.toString()).toFixed(2), by: h.createdBy.name,
    })),
    ...entries.map((e): DriverMoneyEvent => {
      const debit = Number(e.debit) > 0
      const job = e.referenceId ? jobs.get(e.referenceId) : undefined
      return {
        id: e.id, at: e.occurredAt, kind: KIND[e.account.purpose][debit ? 0 : 1], number: e.entryNumber, amount: money((debit ? e.debit : e.credit).toString()).toFixed(2), currency: e.currency.code, reversed: Boolean(e.reversalId),
        customer: job?.customer ?? null, shipmentNumber: job?.shipment.shipmentNumber ?? null, deliveryId: job?.id ?? null, by: e.createdBy?.name ?? null,
      }
    }),
  ].sort((a, b) => b.at.getTime() - a.at.getTime())

  const sums = { collected: new Map() as Totals, collectedToday: new Map() as Totals, handedOver: new Map() as Totals, earned: new Map() as Totals }
  for (const c of collected) add(sums.collected, code.get(c.currencyId)!, c._sum.amount?.toString() ?? '0')
  for (const c of collectedToday) add(sums.collectedToday, code.get(c.currencyId)!, c._sum.amount?.toString() ?? '0')
  for (const h of handovers) if (!reversedHandover(h.id)) add(sums.handedOver, h.currency.code, h.amountReceived.toString())
  for (const e of earned) add(sums.earned, code.get(e.currencyId)!, e._sum.credit?.toString() ?? '0')
  const left = due.get(driverId)!
  return {
    totals: {
      collections: collected.reduce((n, c) => n + c._count, 0),
      collected: totalsToList(sums.collected), collectedToday: totalsToList(sums.collectedToday), handedOver: totalsToList(sums.handedOver), earned: totalsToList(sums.earned),
      toCollect: totalsToList(left.open), leftAfterDelivery: totalsToList(left.delivered),
    },
    data: events.slice(0, limit),
    hasMore: events.length > limit,
  }
}
