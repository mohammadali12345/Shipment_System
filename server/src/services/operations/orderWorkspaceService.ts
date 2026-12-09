import type { Prisma, PrismaClient } from '@prisma/client'
import { AppError } from '../../utils/errors.js'
import { d, money } from '../../utils/decimal.js'
import { allocateCustomerCredit, leftAtDoor } from '../customer/customerCredit.js'

type Db = PrismaClient | Prisma.TransactionClient

/**
 * Order Workspace (preview) — READ ONLY.
 *
 * Everything that belongs to one customer order, in one answer: its merchant orders, the goods received for them
 * (only this customer's part of a shared receiving), the shipments made from those goods, the load each shipment is
 * on and the delivery made at arrival. Nothing is changed here.
 *
 * Each part is included only when the person may read it (shipments, loads, deliveries); otherwise it is left out
 * and `hidden` says so, so the screen can say "not visible to your role" instead of guessing.
 */
export async function getOrderWorkspace(prisma: Db, orderId: string, permissions: readonly string[]) {
  const may = (p: string) => permissions.includes(p)
  const order = await prisma.customerOrder.findUnique({
    where: { id: orderId },
    select: {
      id: true, orderNumber: true, status: true, paymentStatus: true, customerId: true, createdAt: true,
      customer: { select: { id: true, code: true, name: true, paymentRule: true } },
      merchantOrders: {
        orderBy: { createdAt: 'asc' },
        select: {
          id: true, merchantOrderNumber: true, status: true, createdAt: true,
          merchant: { select: { id: true, code: true, name: true } },
          receivings: {
            orderBy: { createdAt: 'asc' },
            select: {
              id: true, receivingNumber: true, status: true, receivedAt: true, weightKg: true, parcels: true,
              goodsPaymentStatus: true, goodsResponsibility: true, goodsPostedAt: true, noGoodsValue: true,
              customerId: true,
              shipment: { select: { id: true } },
              lines: {
                orderBy: { sortOrder: 'asc' },
                select: { id: true, customerId: true, pieces: true, weightKg: true, shipment: { select: { id: true } } },
              },
            },
          },
        },
      },
      // Goods linked to the order without a merchant order (owner request 9 Dec 2026).
      receivings: {
        where: { merchantOrderId: null },
        orderBy: { createdAt: 'asc' },
        select: {
          merchant: { select: { id: true, code: true, name: true } },
          id: true, receivingNumber: true, status: true, receivedAt: true, weightKg: true, parcels: true,
          goodsPaymentStatus: true, goodsResponsibility: true, goodsPostedAt: true, noGoodsValue: true,
          customerId: true,
          shipment: { select: { id: true } },
          lines: {
            orderBy: { sortOrder: 'asc' },
            select: { id: true, customerId: true, pieces: true, weightKg: true, shipment: { select: { id: true } } },
          },
        },
      },
    },
  })
  if (!order) throw new AppError('NOT_FOUND', 'Customer order not found.', 404)

  // Shipments of this order: from its receivings (single-customer link or this customer's line) or linked directly.
  // Goods without a merchant order are shown as one group per merchant, next to the merchant orders.
  const directGroups = [...new Map(order.receivings.map((r) => [r.merchant.id, r.merchant])).values()].map((merchant) => ({
    id: `direct:${merchant.id}`, merchantOrderNumber: 'No merchant order', status: 'RECEIVED' as const,
    createdAt: order.createdAt, merchant, receivings: order.receivings.filter((r) => r.merchant.id === merchant.id),
  }))
  const groups = [...order.merchantOrders, ...directGroups]
  const receivingIds = groups.flatMap((mo) => mo.receivings.map((r) => r.id))
  const lineIds = groups.flatMap((mo) => mo.receivings.flatMap((r) => r.lines.filter((l) => l.customerId === order.customerId).map((l) => l.id)))

  const canShipments = may('shipments:read')
  const canLoads = may('loads:read')
  const canDeliveries = may('deliveries:read')

  const shipmentRows = canShipments
    ? await prisma.shipment.findMany({
        where: {
          archivedAt: null,
          OR: [
            ...(receivingIds.length ? [{ receivingId: { in: receivingIds } }] : []),
            ...(lineIds.length ? [{ receivingLineId: { in: lineIds } }] : []),
            { customerOrderId: order.id },
          ],
        },
        orderBy: { createdAt: 'asc' },
        select: {
          id: true, shipmentNumber: true, status: true, method: true, weightKg: true, parcels: true,
          finalShippingCharge: true, receivingId: true, receivingLineId: true, createdAt: true,
          shippingCurrency: { select: { code: true } },
          plannedDriver: { select: { id: true, name: true } },
          load: canLoads ? { select: { id: true, loadNumber: true, status: true, arrivalProcessedAt: true, readyForDeliveryAt: true } } : false,
          delivery: canDeliveries
            ? {
                select: {
                  id: true, deliveryNumber: true, deliveryStatus: true, paymentStatus: true, amountDue: true, amountCollected: true,
                  customerId: true, deliveredAt: true, failureReason: true,
                  driver: { select: { id: true, name: true } },
                  plannedDriver: { select: { id: true, name: true } },
                },
              }
            : false,
        },
      })
    : []

  const credit = canDeliveries ? (await allocateCustomerCredit(prisma, [order.customerId])).byDelivery : new Map<string, { office: ReturnType<typeof money>; deposit: ReturnType<typeof money> }>()

  const lineToShipment = new Map<string, string>()
  const receivingToShipment = new Map<string, string>()
  for (const s of shipmentRows) {
    if (s.receivingLineId) lineToShipment.set(s.receivingLineId, s.id)
    if (s.receivingId) receivingToShipment.set(s.receivingId, s.id)
  }

  return {
    order: {
      id: order.id, orderNumber: order.orderNumber, status: order.status, paymentStatus: order.paymentStatus,
      createdAt: order.createdAt, customer: order.customer,
    },
    merchantOrders: groups.map((mo) => ({
      id: mo.id, merchantOrderNumber: mo.merchantOrderNumber, status: mo.status, createdAt: mo.createdAt, merchant: mo.merchant,
      receivings: mo.receivings.map((r) => {
        const ownLines = r.lines.filter((l) => l.customerId === order.customerId)
        const shared = r.lines.length > 1
        return {
          id: r.id, receivingNumber: r.receivingNumber, status: r.status, receivedAt: r.receivedAt,
          weightKg: r.weightKg, parcels: r.parcels, shared,
          goodsPaymentStatus: r.goodsPaymentStatus, goodsResponsibility: r.goodsResponsibility,
          goodsConfirmed: Boolean(r.goodsPostedAt) || r.goodsResponsibility === 'CUSTOMER_DIRECT' || r.noGoodsValue,
          lines: ownLines.map((l) => ({
            id: l.id, pieces: l.pieces, weightKg: l.weightKg,
            shipmentId: lineToShipment.get(l.id) ?? l.shipment?.id ?? (shared ? null : receivingToShipment.get(r.id) ?? r.shipment?.id ?? null),
          })),
        }
      }),
    })),
    shipments: shipmentRows.map((s) => {
      const delivery = 'delivery' in s && s.delivery ? s.delivery : null
      const doorCredit = delivery ? credit.get(delivery.id) : undefined
      return {
        ...s,
        delivery: delivery
          ? {
              ...delivery,
              officeCredit: doorCredit ? doorCredit.office.toFixed(2) : '0.00',
              depositCredit: doorCredit ? doorCredit.deposit.toFixed(2) : '0.00',
              remainingAtDoor: leftAtDoor(delivery, doorCredit).toFixed(2),
            }
          : null,
      }
    }),
    hidden: {
      shipments: !canShipments,
      loads: !canLoads,
      deliveries: !canDeliveries,
    },
  }
}
