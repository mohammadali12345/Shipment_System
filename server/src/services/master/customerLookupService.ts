import type { Prisma, PrismaClient } from '@prisma/client'
import { nextCustomerParcelNumber } from '../operations/receivingService.js'
import { AppError } from '../../utils/errors.js'
import { searchCustomerIds } from './customerSearch.js'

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

export async function lookupCustomers(db: Db, input: { q?: string; activeOnly?: boolean; limit?: number }): Promise<CustomerLookupRow[]> {
  const q = (input.q ?? '').trim()
  const limit = Math.min(Math.max(input.limit ?? 12, 1), 30)
  const matches = q ? await searchCustomerIds(db, q, { activeOnly: input.activeOnly, limit }) : null
  const found = await db.customer.findMany({
    where: matches ? { id: { in: matches } } : { deletedAt: null, ...(input.activeOnly ? { status: { not: 'INACTIVE' } } : {}) },
    take: limit,
    orderBy: { updatedAt: 'desc' },
    select: { id: true, code: true, name: true, phone: true, secondaryPhone: true, address: true, city: true, status: true, area: { select: { name: true } } },
  })
  const picked = matches ? found.sort((a, b) => matches.indexOf(a.id) - matches.indexOf(b.id)) : found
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
    area: c.area?.name ?? c.city ?? null, status: c.status, openOrders: openOf.get(c.id) ?? 0, goodsWaiting: waitOf.get(c.id) ?? 0,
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
      customerOrder: { select: { customerId: true, orderNumber: true } },
      shipment: { select: { id: true, shipmentNumber: true, status: true, method: true, load: { select: { loadNumber: true } } } },
      lines: { orderBy: { sortOrder: 'asc' }, select: { id: true, customerId: true, pieces: true, weightKg: true, description: true, merchantOrderId: true, customerOrderId: true, customerOrder: { select: { orderNumber: true } }, merchant: { select: { id: true, code: true, name: true } }, shipment: { select: { id: true, shipmentNumber: true, status: true, method: true, load: { select: { loadNumber: true } } } } } },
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
    // The order of this customer's own goods: on their line of a shared carton, otherwise on the carton if it is theirs.
    const linkedLine = own.find((l) => l.customerOrderId)
    const cartonOrder = r.customerOrder?.customerId === customerId ? r : null
    const orderIds = {
      merchantOrderId: linkedLine ? linkedLine.merchantOrderId : cartonOrder?.merchantOrderId ?? null,
      customerOrderId: linkedLine ? linkedLine.customerOrderId : cartonOrder?.customerOrderId ?? null,
      orderNumber: linkedLine ? linkedLine.customerOrder?.orderNumber ?? null : cartonOrder?.customerOrder?.orderNumber ?? null,
    }
    const ownMerchants = own.map((l) => l.merchant ?? r.merchant)
    return {
      id: r.id, receivingNumber: r.receivingNumber, status: r.status, stage, shared,
      description: shared ? (own.map((l) => l.description).filter(Boolean).join(' · ') || r.description) : r.description,
      merchant: ownMerchants[0] ?? r.merchant, goodsType: r.goodsType?.name ?? null,
      parcels: shared ? null : r.parcels,
      pieces: shared ? own.reduce((t, l) => t + l.pieces, 0) : r.pieces,
      weightKg: weight,
      packageBagNumber: r.packageBagNumber, externalDocumentNumber: r.externalDocumentNumber,
      receivedAt: r.receivedAt.toISOString(), ...orderIds,
      /** Per-customer parcel numbers of this receiving (#first–#last); null on another customer's shared carton. */
      parcelNumbers: r.customerId === customerId ? { from: r.customerParcelSeq, to: r.customerParcelSeq + Math.max(r.parcels, 1) - 1 } : null,
      shipments: shipments.map((s) => ({ id: s.id, shipmentNumber: s.shipmentNumber, status: s.status, method: s.method, loadNumber: s.load?.loadNumber ?? null })),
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
  // The goods that count for one merchant order (or, with null, for the order itself). In a shared carton linked customer
  // by customer, only the customer's lines of that very merchant order count.
  const linesOf = new Map(receivings.map((r) => [r.id, r.lines.filter((l) => l.customerId === customerId && l.customerOrderId)]))
  const goodsFor = (orderId: string, merchantOrderId: string | null) => goods.filter((g) => g.customerOrderId === orderId).flatMap((g) => {
    const linked = linesOf.get(g.id) ?? []
    if (linked.length === 0) return g.merchantOrderId === merchantOrderId ? [g] : []
    const lines = linked.filter((l) => l.merchantOrderId === merchantOrderId)
    if (lines.length === 0) return []
    return [{
      ...g, pieces: lines.reduce((t, l) => t + l.pieces, 0),
      weightKg: lines.every((l) => l.weightKg != null) ? lines.reduce((t, l) => t + Number(l.weightKg), 0).toFixed(3) : null,
    }]
  })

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
      const got = goodsFor(o.id, null)
      return { ...summarize(got), receivingNumbers: got.map((g) => g.receivingNumber) }
    })(),
    merchantOrders: o.merchantOrders.map((mo) => {
      const got = goodsFor(o.id, mo.id)
      return {
        id: mo.id, merchantOrderNumber: mo.merchantOrderNumber, description: mo.description, status: mo.status,
        stage: merchantOrderStage(mo.status), merchant: mo.merchant,
        expectedArrivalDate: mo.expectedArrivalDate?.toISOString().slice(0, 10) ?? null,
        actualArrivalDate: mo.actualArrivalDate?.toISOString().slice(0, 10) ?? null,
        received: summarize(got),
        receivingNumbers: got.map((g) => g.receivingNumber),
      }
    }),
  }))

  const shipments = await db.shipment.findMany({
    where: { customerId },
    orderBy: { createdAt: 'desc' },
    take: 100,
    select: { id: true, shipmentNumber: true, status: true, method: true, parcels: true, weightKg: true, packageBagNumber: true, createdAt: true, load: { select: { loadNumber: true } }, customerOrder: { select: { orderNumber: true } }, merchant: { select: { name: true } } },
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
    shipments: shipments.map((s) => {
      const from = goods.find((g) => g.shipments.some((x) => x.id === s.id))
      return {
        id: s.id, shipmentNumber: s.shipmentNumber, status: s.status, method: s.method, parcels: s.parcels, weightKg: num(s.weightKg),
        packageBagNumber: s.packageBagNumber, createdAt: s.createdAt.toISOString(), loadNumber: s.load?.loadNumber ?? null,
        merchant: from?.merchant?.name ?? s.merchant?.name ?? null, orderNumber: s.customerOrder?.orderNumber ?? from?.orderNumber ?? null,
        receivingNumber: from?.receivingNumber ?? null,
      }
    }),
  }
}
