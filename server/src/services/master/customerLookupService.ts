import type { Prisma, PrismaClient } from '@prisma/client'
import { nextCustomerParcelNumber } from '../operations/receivingService.js'
import { AppError } from '../../utils/errors.js'

type Db = PrismaClient | Prisma.TransactionClient

/**
 * Customer selection for every form (6 Dec 2026): a fast, ranked lookup by name, code or phone, and — once a customer
 * is chosen in Add Goods — everything already recorded for them (orders, merchant orders, goods received, shipments),
 * so staff link the new goods to the right order and do not receive the same goods twice.
 *
 * Neither function returns money (no balances, goods values, rates or payments): Turkey staff use both, and amounts
 * stay behind `finance:sensitive` on the screens that already guard them.
 */

export interface CustomerLookupRow {
  id: string
  code: string
  name: string
  phone: string
  secondaryPhone: string | null
  area: string | null
  address: string | null
  status: string
  /** Open work the screen can hint at without opening the customer: open orders and goods not yet shipped. */
  openOrders: number
  goodsWaiting: number
}

const digitsOf = (s: string) => s.replace(/\D/g, '')

/** Lower is better: exact code, code start, name start, word start, phone, anything else. */
function rank(c: { code: string; name: string; phone: string; secondaryPhone: string | null }, q: string): number {
  const query = q.toLowerCase()
  const code = c.code.toLowerCase()
  const name = c.name.toLowerCase()
  if (code === query) return 0
  if (code.startsWith(query)) return 1
  if (name === query) return 2
  if (name.startsWith(query)) return 3
  if (name.split(/\s+/).some((w) => w.startsWith(query))) return 4
  if (name.includes(query)) return 4.2
  const d = digitsOf(q)
  // Every word typed appears in the name, in any order ("zaher haddad" finds "Haddad Zaher").
  const words = query.split(/\s+/).filter(Boolean)
  if (words.length > 1 && words.every((w) => name.includes(w))) return 4.5
  if (d.length >= 3 && [c.phone, c.secondaryPhone ?? ''].some((p) => digitsOf(p).endsWith(d))) return 5
  if (d.length >= 3 && [c.phone, c.secondaryPhone ?? ''].some((p) => digitsOf(p).includes(d))) return 6
  return 7
}

export async function lookupCustomers(db: Db, input: { q?: string; activeOnly?: boolean; limit?: number }): Promise<CustomerLookupRow[]> {
  const q = (input.q ?? '').trim().slice(0, 100)
  const limit = Math.min(Math.max(input.limit ?? 12, 1), 30)
  const where: Prisma.CustomerWhereInput = input.activeOnly ? { status: { not: 'INACTIVE' } } : {}
  if (q) {
    const or: Prisma.CustomerWhereInput[] = [
      { name: { contains: q, mode: 'insensitive' } },
      { code: { contains: q, mode: 'insensitive' } },
      { phone: { contains: q, mode: 'insensitive' } },
      { secondaryPhone: { contains: q, mode: 'insensitive' } },
    ]
    // Several words: each must appear in the name, in any order.
    const words = q.split(/\s+/).filter(Boolean)
    if (words.length > 1) or.push({ AND: words.map((w) => ({ name: { contains: w, mode: 'insensitive' as const } })) })
    // "70 123 456", "+961-70-123456" and "70123456" find the same phone: compare digits only.
    const d = digitsOf(q)
    if (d.length >= 3) {
      const rows = await db.$queryRaw<{ id: string }[]>`
        SELECT id FROM customers
        WHERE regexp_replace(phone, '\\D', '', 'g') LIKE ${`%${d}%`}
           OR regexp_replace(coalesce(secondary_phone, ''), '\\D', '', 'g') LIKE ${`%${d}%`}
        LIMIT 200`
      if (rows.length) or.push({ id: { in: rows.map((r) => r.id) } })
    }
    where.OR = or
  }
  const found = await db.customer.findMany({
    where,
    take: q ? 120 : limit,
    orderBy: q ? { name: 'asc' } : { updatedAt: 'desc' },
    select: { id: true, code: true, name: true, phone: true, secondaryPhone: true, address: true, status: true, area: { select: { name: true } } },
  })
  const picked = (q ? [...found].sort((a, b) => rank(a, q) - rank(b, q) || a.name.localeCompare(b.name) || a.code.localeCompare(b.code)) : found).slice(0, limit)
  if (picked.length === 0) return []
  const ids = picked.map((c) => c.id)
  const [orders, waiting] = await Promise.all([
    db.customerOrder.groupBy({ by: ['customerId'], where: { customerId: { in: ids }, status: { in: ['OPEN', 'IN_PROGRESS', 'FULLY_RECEIVED', 'PARTIALLY_SHIPPED'] } }, _count: { _all: true } }),
    db.receiving.groupBy({ by: ['customerId'], where: { customerId: { in: ids }, status: { in: ['INCOMPLETE', 'RECEIVED', 'WAITING_FOR_SHIPMENT'] } }, _count: { _all: true } }),
  ])
  const openOf = new Map(orders.map((o) => [o.customerId, o._count._all]))
  const waitOf = new Map(waiting.map((w) => [w.customerId, w._count._all]))
  return picked.map((c) => ({
    id: c.id, code: c.code, name: c.name, phone: c.phone, secondaryPhone: c.secondaryPhone, address: c.address,
    area: c.area?.name ?? null, status: c.status, openOrders: openOf.get(c.id) ?? 0, goodsWaiting: waitOf.get(c.id) ?? 0,
  }))
}

/** Where a piece of goods stands, in the words the warehouse uses. */
export type GoodsStage = 'PENDING' | 'PARTIALLY_RECEIVED' | 'RECEIVED' | 'SHIPPED'

const SHIPPED_SHIPMENT = new Set(['LOADING', 'ON_THE_WAY', 'ARRIVED', 'READY_FOR_DELIVERY', 'ASSIGNED', 'OUT_FOR_DELIVERY', 'DELIVERED'])

const merchantOrderStage = (status: string): GoodsStage =>
  status === 'PENDING' ? 'PENDING'
    : status === 'PARTIALLY_RECEIVED' ? 'PARTIALLY_RECEIVED'
      : status === 'SHIPPED' ? 'SHIPPED'
        : 'RECEIVED'

const num = (v: Prisma.Decimal | null | undefined) => (v == null ? null : v.toString())

export async function customerReceivingContext(db: Db, customerId: string) {
  const customer = await db.customer.findUnique({
    where: { id: customerId },
    select: { id: true, code: true, name: true, phone: true, secondaryPhone: true, address: true, locationNotes: true, status: true, statusReason: true, area: { select: { name: true } } },
  })
  if (!customer) throw new AppError('CUSTOMER_NOT_FOUND', 'Customer not found.', 404)

  // Receivings that carry this customer's goods: their own cartons and their lines in shared cartons.
  const receivings = await db.receiving.findMany({
    where: { OR: [{ customerId }, { lines: { some: { customerId } } }] },
    orderBy: { receivedAt: 'desc' },
    take: 200,
    select: {
      id: true, receivingNumber: true, customerId: true, status: true, description: true, parcels: true, pieces: true, weightKg: true,
      packageBagNumber: true, externalDocumentNumber: true, receivedAt: true, merchantOrderId: true, customerOrderId: true, customerParcelSeq: true,
      merchant: { select: { id: true, code: true, name: true } },
      goodsType: { select: { name: true } },
      shipment: { select: { id: true, shipmentNumber: true, status: true, load: { select: { loadNumber: true } } } },
      lines: { orderBy: { sortOrder: 'asc' }, select: { id: true, customerId: true, pieces: true, weightKg: true, description: true, merchant: { select: { name: true } }, shipment: { select: { id: true, shipmentNumber: true, status: true, load: { select: { loadNumber: true } } } } } },
    },
  })

  const goods = receivings.map((r) => {
    const shared = r.lines.length > 0 && new Set(r.lines.map((l) => l.customerId)).size > 1
    // On a shared carton only this customer's own lines are shown (never another customer's goods).
    const own = shared ? r.lines.filter((l) => l.customerId === customerId) : []
    const shipments = shared ? own.map((l) => l.shipment).filter((s): s is NonNullable<typeof s> => Boolean(s)) : r.shipment ? [r.shipment] : []
    const shipped = shipments.length > 0 && shipments.every((s) => SHIPPED_SHIPMENT.has(s.status))
    const stage: 'INCOMPLETE' | 'WAITING' | 'IN_SHIPMENT' | 'SHIPPED' =
      shipped ? 'SHIPPED' : shipments.length > 0 ? 'IN_SHIPMENT' : r.status === 'INCOMPLETE' ? 'INCOMPLETE' : 'WAITING'
    const weight = shared ? (own.every((l) => l.weightKg != null) ? own.reduce((t, l) => t + Number(l.weightKg), 0).toFixed(3) : null) : num(r.weightKg)
    return {
      id: r.id, receivingNumber: r.receivingNumber, status: r.status, stage, shared,
      description: shared ? (own.map((l) => l.description).filter(Boolean).join(' · ') || r.description) : r.description,
      merchant: r.merchant, goodsType: r.goodsType?.name ?? null,
      parcels: shared ? null : r.parcels,
      pieces: shared ? own.reduce((t, l) => t + l.pieces, 0) : r.pieces,
      weightKg: weight,
      packageBagNumber: r.packageBagNumber, externalDocumentNumber: r.externalDocumentNumber,
      receivedAt: r.receivedAt.toISOString(), merchantOrderId: r.merchantOrderId, customerOrderId: r.customerOrderId,
      /** Per-customer parcel numbers of this receiving (#first–#last); null on another customer's shared carton. */
      parcelNumbers: r.customerId === customerId ? { from: r.customerParcelSeq, to: r.customerParcelSeq + Math.max(r.parcels, 1) - 1 } : null,
      shipments: shipments.map((s) => ({ id: s.id, shipmentNumber: s.shipmentNumber, status: s.status, loadNumber: s.load?.loadNumber ?? null })),
      /** Weight can be confirmed here only on the customer's own (not shared) carton still missing it. */
      canConfirmWeight: !shared && r.status === 'INCOMPLETE' && r.customerId === customerId,
    }
  })

  const orders = await db.customerOrder.findMany({
    where: { customerId },
    orderBy: { createdAt: 'desc' },
    take: 100,
    select: {
      id: true, orderNumber: true, description: true, status: true, expectedCompletionDate: true, createdAt: true,
      merchantOrders: {
        orderBy: { createdAt: 'asc' },
        select: { id: true, merchantOrderNumber: true, description: true, status: true, expectedArrivalDate: true, actualArrivalDate: true, merchant: { select: { id: true, code: true, name: true } } },
      },
    },
  })
  const byMerchantOrder = new Map<string, typeof goods>()
  for (const g of goods) if (g.merchantOrderId) byMerchantOrder.set(g.merchantOrderId, [...(byMerchantOrder.get(g.merchantOrderId) ?? []), g])

  const summarize = (got: typeof goods) => {
    const weighed = got.filter((g) => g.weightKg != null)
    return {
      receivings: got.length,
      parcels: got.reduce((t, g) => t + (g.parcels ?? 0), 0),
      pieces: got.reduce((t, g) => t + g.pieces, 0),
      weightKg: weighed.length ? weighed.reduce((t, g) => t + Number(g.weightKg), 0).toFixed(3) : null,
      missingWeight: got.length - weighed.length,
      notShipped: got.filter((g) => g.stage === 'INCOMPLETE' || g.stage === 'WAITING').length,
    }
  }
  const orderRows = orders.map((o) => ({
    id: o.id, orderNumber: o.orderNumber, description: o.description, status: o.status,
    expectedCompletionDate: o.expectedCompletionDate?.toISOString().slice(0, 10) ?? null, createdAt: o.createdAt.toISOString(),
    closed: o.status === 'COMPLETED' || o.status === 'CANCELLED',
    /** Goods received for the order directly (no merchant order). An order needs no merchant order to receive goods. */
    direct: (() => {
      const got = goods.filter((g) => g.customerOrderId === o.id && !g.merchantOrderId)
      return { ...summarize(got), receivingNumbers: got.map((g) => g.receivingNumber) }
    })(),
    merchantOrders: o.merchantOrders.map((mo) => {
      const got = byMerchantOrder.get(mo.id) ?? []
      const weighed = got.filter((g) => g.weightKg != null)
      return {
        id: mo.id, merchantOrderNumber: mo.merchantOrderNumber, description: mo.description, status: mo.status,
        stage: merchantOrderStage(mo.status), merchant: mo.merchant,
        expectedArrivalDate: mo.expectedArrivalDate?.toISOString().slice(0, 10) ?? null,
        actualArrivalDate: mo.actualArrivalDate?.toISOString().slice(0, 10) ?? null,
        received: {
          receivings: got.length,
          parcels: got.reduce((t, g) => t + (g.parcels ?? 0), 0),
          pieces: got.reduce((t, g) => t + g.pieces, 0),
          weightKg: weighed.length ? weighed.reduce((t, g) => t + Number(g.weightKg), 0).toFixed(3) : null,
          missingWeight: got.length - weighed.length,
          notShipped: got.filter((g) => g.stage === 'INCOMPLETE' || g.stage === 'WAITING').length,
        },
        receivingNumbers: got.map((g) => g.receivingNumber),
      }
    }),
  }))

  const shipments = await db.shipment.findMany({
    where: { customerId },
    orderBy: { createdAt: 'desc' },
    take: 100,
    select: { id: true, shipmentNumber: true, status: true, method: true, parcels: true, weightKg: true, packageBagNumber: true, createdAt: true, load: { select: { loadNumber: true } } },
  })

  const openMerchantOrders = orderRows.filter((o) => !o.closed).flatMap((o) => o.merchantOrders).filter((m) => m.stage !== 'SHIPPED')
  return {
    customer: { ...customer, area: customer.area?.name ?? null },
    summary: {
      openOrders: orderRows.filter((o) => !o.closed).length,
      pendingMerchantOrders: openMerchantOrders.filter((m) => m.stage === 'PENDING').length,
      partiallyReceived: openMerchantOrders.filter((m) => m.stage === 'PARTIALLY_RECEIVED').length,
      goodsWaiting: goods.filter((g) => g.stage === 'WAITING').length,
      missingWeight: goods.filter((g) => g.stage === 'INCOMPLETE').length,
      inShipment: goods.filter((g) => g.stage === 'IN_SHIPMENT').length,
      shipped: goods.filter((g) => g.stage === 'SHIPPED').length,
    },
    orders: orderRows,
    /** The first per-customer parcel number the next receiving will take (#1, #2, … run on per customer). */
    nextParcelNumber: await nextCustomerParcelNumber(db, customerId),
    goods,
    shipments: shipments.map((s) => ({ id: s.id, shipmentNumber: s.shipmentNumber, status: s.status, method: s.method, parcels: s.parcels, weightKg: num(s.weightKg), packageBagNumber: s.packageBagNumber, createdAt: s.createdAt.toISOString(), loadNumber: s.load?.loadNumber ?? null })),
  }
}
