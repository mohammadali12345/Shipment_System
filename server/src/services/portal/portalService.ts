/**
 * The customer's own page. Everything here is read for ONE customer, the one linked to the signed-in login, and
 * returns only what a customer may see: their goods, where they are, what they owe and what they paid.
 * Never: costs, profit, merchant money, internal notes, staff names other than the driver's first name.
 */
import type { DeliveryStatus, LoadStatus, PrismaClient, ShipmentMethod, ShipmentStatus } from '@prisma/client'
import { AppError } from '../../utils/errors.js'
import { d, money } from '../../utils/decimal.js'
import { customerMoneySummary } from '../customer/moneySummary.js'
import { collectionViews } from '../finance/collectionPlan.js'
import { getCustomerStatementData } from '../export/exportService.js'

export const NOTICE_METHODS = ['Bank transfer', 'Money transfer (OMT, Whish...)', 'Cash at the office', 'Other'] as const

/** The steps a customer follows, in order. */
export const STAGES = ['TURKEY', 'ON_THE_WAY', 'ARRIVED', 'AT_DEPOT', 'OUT_FOR_DELIVERY', 'DELIVERED'] as const
type Stage = (typeof STAGES)[number] | 'PROBLEM'

const ARRIVED_AT: Record<ShipmentMethod, string> = { AIR: 'Arrived at the airport in Lebanon', SEA: 'Arrived at the port in Lebanon', LAND: 'Arrived in Lebanon' }

/** Where the goods are, in words a customer understands. */
export function shipmentStage(s: { status: ShipmentStatus; method: ShipmentMethod }, load: { status: LoadStatus } | null, delivery: { deliveryStatus: DeliveryStatus; goodsHandedOverAt: Date | null } | null): { stage: Stage; text: string } {
  if (delivery) {
    switch (delivery.deliveryStatus) {
      case 'DELIVERED': return { stage: 'DELIVERED', text: 'Delivered' }
      case 'OUT_FOR_DELIVERY': return { stage: 'OUT_FOR_DELIVERY', text: 'Out for delivery: the driver is on the way to you' }
      case 'ASSIGNED': return delivery.goodsHandedOverAt ? { stage: 'OUT_FOR_DELIVERY', text: 'With the driver, delivery soon' } : { stage: 'AT_DEPOT', text: 'At our Lebanon depot, a driver is assigned' }
      case 'DELAYED': return { stage: 'AT_DEPOT', text: 'Delivery delayed: we will contact you' }
      case 'RESCHEDULED': return { stage: 'AT_DEPOT', text: 'Delivery moved to a new day' }
      case 'FAILED': return { stage: 'PROBLEM', text: 'We could not deliver: we will contact you' }
      case 'RETURNED': return { stage: 'AT_DEPOT', text: 'Back at our Lebanon depot' }
      case 'CANCELLED': return { stage: 'PROBLEM', text: 'Delivery cancelled: please contact us' }
      case 'READY': break
    }
  }
  const status = load?.status
  if (status === 'READY_FOR_DELIVERY' || status === 'CLOSED' || delivery?.deliveryStatus === 'READY') return { stage: 'AT_DEPOT', text: 'At our Lebanon depot, ready for delivery' }
  if (status === 'ARRIVED' || status === 'UNLOADING' || s.status === 'ARRIVED') return { stage: 'ARRIVED', text: ARRIVED_AT[s.method] }
  if (status === 'ON_THE_WAY' || s.status === 'ON_THE_WAY') return { stage: 'ON_THE_WAY', text: 'On the way to Lebanon' }
  if (status === 'LOADING' || s.status === 'LOADING') return { stage: 'TURKEY', text: 'Being loaded in Turkey' }
  return { stage: 'TURKEY', text: 'At our Turkey warehouse, waiting to be shipped' }
}

async function customerOf(db: PrismaClient, customerId: string | null | undefined) {
  if (!customerId) throw new AppError('FORBIDDEN', 'This account is not linked to a customer.', 403)
  const c = await db.customer.findFirst({
    where: { id: customerId, deletedAt: null },
    select: { id: true, code: true, name: true, phone: true, address: true, city: true, area: { select: { name: true } }, account: { select: { id: true, currency: { select: { id: true, code: true } } } } },
  })
  if (!c) throw new AppError('FORBIDDEN', 'This customer account is closed.', 403)
  return c
}

export async function portalSummary(db: PrismaClient, customerId: string | null | undefined) {
  const c = await customerOf(db, customerId)
  const [summary, counts, pending] = await Promise.all([
    customerMoneySummary(db, c.id),
    db.shipment.groupBy({ by: ['status'], where: { customerId: c.id, archivedAt: null }, _count: true }),
    db.paymentNotice.findMany({ where: { customerId: c.id, status: 'PENDING' }, select: { amount: true, currency: { select: { code: true } } } }),
  ])
  const waiting = await db.receiving.count({ where: { customerId: c.id, shipment: { is: null }, status: { in: ['INCOMPLETE', 'RECEIVED', 'WAITING_FOR_SHIPMENT'] } } })
  const n = (statuses: ShipmentStatus[]) => counts.filter((x) => statuses.includes(x.status)).reduce((sum, x) => sum + x._count, 0)
  const { account, ...customer } = c
  return {
    customer,
    money: summary.currencies.map((m) => ({
      currency: m.currency,
      // Positive: the customer owes this. Negative balance: we hold their money.
      owes: money(d(m.balance).gt(0) ? m.balance : 0).toFixed(2),
      credit: money(d(m.balance).lt(0) ? d(m.balance).neg() : 0).toFixed(2),
      dueAtDelivery: m.shippingAtDoor,
      goodsOwed: m.goodsOwed,
    })),
    currencies: account ? [account.currency.code] : [],
    goods: {
      inTurkey: waiting + n(['DRAFT', 'RECEIVED', 'WAITING_FOR_LOAD', 'LOADING']),
      onTheWay: n(['ON_THE_WAY']),
      inLebanon: n(['ARRIVED', 'READY_FOR_DELIVERY', 'ASSIGNED', 'OUT_FOR_DELIVERY']),
      delivered: n(['DELIVERED']),
    },
    pendingNotices: pending.map((p) => ({ amount: money(p.amount.toString()).toFixed(2), currency: p.currency.code })),
  }
}

export async function portalShipments(db: PrismaClient, customerId: string | null | undefined) {
  const c = await customerOf(db, customerId)
  const [shipments, waiting] = await Promise.all([
    db.shipment.findMany({
      where: { customerId: c.id, archivedAt: null },
      orderBy: { createdAt: 'desc' },
      take: 300,
      select: {
        id: true, shipmentNumber: true, method: true, status: true, description: true, parcels: true, pieces: true, weightKg: true, receivedAt: true,
        finalShippingCharge: true, shippingCurrency: { select: { code: true } }, goodsType: { select: { name: true } },
        load: { select: { loadNumber: true, status: true, departureDate: true, estimatedArrivalDate: true, actualArrivalDate: true, airportPort: { select: { name: true } } } },
        delivery: { select: { id: true, deliveryStatus: true, goodsHandedOverAt: true, deliveredAt: true, plannedDeliveryDate: true, rescheduledFor: true, driver: { select: { name: true, phone: true } } } },
      },
    }),
    db.receiving.findMany({
      where: { customerId: c.id, shipment: { is: null }, status: { in: ['INCOMPLETE', 'RECEIVED', 'WAITING_FOR_SHIPMENT'] } },
      orderBy: { createdAt: 'desc' }, take: 100,
      select: { id: true, receivingNumber: true, description: true, parcels: true, pieces: true, weightKg: true, receivedAt: true, status: true, goodsType: { select: { name: true } } },
    }),
  ])
  const views = await collectionViews(db, shipments.flatMap((s) => (s.delivery ? [s.delivery.id] : [])))
  return {
    data: [
      ...waiting.map((r) => ({
        id: r.id, number: r.receivingNumber, method: null, description: r.description, goodsType: r.goodsType.name, parcels: r.parcels, pieces: r.pieces,
        weightKg: r.weightKg?.toString() ?? null, receivedAt: r.receivedAt, stage: 'TURKEY' as Stage, stageText: r.status === 'INCOMPLETE' ? 'At our Turkey warehouse, being weighed and checked' : 'Received at our Turkey warehouse',
        load: null, delivery: null, shippingCharge: null, toPayAtDelivery: null, currency: null,
      })),
      ...shipments.map((s) => {
        const { stage, text } = shipmentStage(s, s.load, s.delivery)
        const v = s.delivery ? views.get(s.delivery.id) : undefined
        const delivered = s.delivery?.deliveryStatus === 'DELIVERED'
        return {
          id: s.id, number: s.shipmentNumber, method: s.method, description: s.description, goodsType: s.goodsType.name, parcels: s.parcels, pieces: s.pieces,
          weightKg: s.weightKg.toString(), receivedAt: s.receivedAt, stage, stageText: text,
          load: s.load ? { number: s.load.loadNumber, departed: s.load.departureDate, expected: s.load.estimatedArrivalDate, arrived: s.load.actualArrivalDate, place: s.load.airportPort?.name ?? null } : null,
          delivery: s.delivery ? {
            status: s.delivery.deliveryStatus, deliveredAt: s.delivery.deliveredAt, plannedFor: s.delivery.rescheduledFor ?? s.delivery.plannedDeliveryDate,
            // The driver's first name and phone only while the delivery is on its way.
            driver: s.delivery.driver && ['ASSIGNED', 'OUT_FOR_DELIVERY'].includes(s.delivery.deliveryStatus) ? { name: s.delivery.driver.name.split(/\s+/)[0], phone: s.delivery.deliveryStatus === 'OUT_FOR_DELIVERY' ? s.delivery.driver.phone : null } : null,
          } : null,
          shippingCharge: money(s.finalShippingCharge.toString()).toFixed(2),
          toPayAtDelivery: delivered || !v ? null : v.toCollectNow,
          currency: s.shippingCurrency.code,
        }
      }),
    ],
  }
}

export async function portalOrders(db: PrismaClient, customerId: string | null | undefined) {
  const c = await customerOf(db, customerId)
  const orders = await db.customerOrder.findMany({
    where: { customerId: c.id }, orderBy: { createdAt: 'desc' }, take: 200,
    select: {
      id: true, orderNumber: true, description: true, status: true, paymentStatus: true, estimatedGoodsValue: true, confirmedGoodsValue: true,
      depositCollected: true, expectedCompletionDate: true, notes: true, createdAt: true, goodsCurrency: { select: { code: true } },
      _count: { select: { receivings: true, merchantOrders: true } },
    },
  })
  return { data: orders.map(({ _count, goodsCurrency, ...o }) => ({ ...o, currency: goodsCurrency?.code ?? null, receivedParts: _count.receivings, merchants: _count.merchantOrders })) }
}

export async function portalStatement(db: PrismaClient, customerId: string | null | undefined) {
  const c = await customerOf(db, customerId)
  const { sections } = await getCustomerStatementData(db, c.id, {})
  return {
    data: sections.map((s) => ({
      currency: s.code,
      balance: s.closingBalance,
      entries: (s.entries as Array<{ id: string; occurredAt: Date; description: string; debit: string; credit: string; runningBalance: string }>).slice(0, 300).map((e) => ({
        id: e.id, date: e.occurredAt, description: e.description, charge: e.debit, paid: e.credit, balance: e.runningBalance,
      })),
    })),
  }
}

export async function portalNotices(db: PrismaClient, customerId: string | null | undefined) {
  const c = await customerOf(db, customerId)
  const rows = await db.paymentNotice.findMany({
    where: { customerId: c.id }, orderBy: { createdAt: 'desc' }, take: 100,
    select: { id: true, amount: true, method: true, reference: true, note: true, paidOn: true, status: true, reviewNote: true, reviewedAt: true, createdAt: true, currency: { select: { code: true } } },
  })
  return { data: rows.map(({ currency, amount, ...r }) => ({ ...r, amount: money(amount.toString()).toFixed(2), currency: currency.code })) }
}

export async function sendPaymentNotice(db: PrismaClient, input: { customerId: string | null | undefined; userId: string; amount: string; method: string; reference?: string; note?: string; paidOn: Date }) {
  const c = await customerOf(db, input.customerId)
  if (!c.account) throw new AppError('NO_ACCOUNT', 'Your account is not ready yet. Please contact the office.', 422)
  const open = await db.paymentNotice.count({ where: { customerId: c.id, status: 'PENDING' } })
  if (open >= 5) throw new AppError('TOO_MANY_NOTICES', 'You already have 5 payments waiting to be checked. Please wait until the office checks them.', 422)
  const row = await db.paymentNotice.create({
    data: { customerId: c.id, currencyId: c.account.currency.id, amount: input.amount, method: input.method, reference: input.reference, note: input.note, paidOn: input.paidOn, sentById: input.userId },
    select: { id: true },
  })
  await db.auditLog.create({ data: { userId: input.userId, action: 'CREATE', entityType: 'PaymentNotice', entityId: row.id, afterJson: { amount: input.amount, currency: c.account.currency.code, method: input.method } } })
  return row
}
