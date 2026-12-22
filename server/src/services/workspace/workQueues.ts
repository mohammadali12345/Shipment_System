import type { Prisma, PrismaClient } from '@prisma/client'
import type { Permission } from '../../auth/permissions.js'
import { businessDate, dbDateFromDay } from '../../utils/businessDay.js'
import { getOutstandingAccountIdsPaginated } from '../finance/accountBalance.js'
import { listDriverMoneyOverview } from '../finance/driverFinance.js'

/**
 * Work queues — the department workspaces' "what is waiting for us" lists. READ ONLY.
 *
 * Each queue is defined ONCE here (a Prisma `where`), and used both for its count (GET /api/work/summary) and by the
 * list endpoint that shows its rows (`?queue=<key>` on receivings, shipments, customer orders, loads, deliveries), so
 * a count can never disagree with the list it opens. Every queue needs a read permission; queues the person may not
 * read are left out entirely (a workspace is not a permission).
 */

export type WorkArea = 'turkey' | 'lebanon' | 'finance'

// ── Receivings ────────────────────────────────────────────────────────────────────────────────────────────────────
export const RECEIVING_QUEUES = {
  /** Goods received but not weighed yet. */
  'to-weigh': { status: 'INCOMPLETE' },
  /** Goods with a value whose "who pays the merchant" is not confirmed (no goods money posted yet). */
  'goods-unconfirmed': { status: { not: 'INCOMPLETE' }, goodsPostedAt: null, noGoodsValue: false, goodsInvoiceValue: { gt: 0 } },
  /** Weighed goods without a shipment yet (single-customer, or any customer line of a shared receiving). */
  'no-shipment': { status: { in: ['RECEIVED', 'WAITING_FOR_SHIPMENT'] }, shipment: { is: null } },
} satisfies Record<string, Prisma.ReceivingWhereInput>
export type ReceivingQueue = keyof typeof RECEIVING_QUEUES

// ── Shipments ─────────────────────────────────────────────────────────────────────────────────────────────────────
export const SHIPMENT_QUEUES = {
  /** Shipments waiting in Turkey for a load. */
  'no-load': { status: 'WAITING_FOR_LOAD', loadId: null, archivedAt: null },
} satisfies Record<string, Prisma.ShipmentWhereInput>
export type ShipmentQueue = keyof typeof SHIPMENT_QUEUES

// ── Customer orders ───────────────────────────────────────────────────────────────────────────────────────────────
export const ORDER_QUEUES = {
  /** Open orders where nothing has been received yet (with or without merchant orders). Every receiving of an order
   *  carries the order link, whether it came through a merchant order or not. */
  'nothing-received': {
    status: { in: ['OPEN', 'IN_PROGRESS'] },
    receivings: { none: {} },
    receivingLines: { none: {} },
  },
} satisfies Record<string, Prisma.CustomerOrderWhereInput>
export type OrderQueue = keyof typeof ORDER_QUEUES

// ── Loads ─────────────────────────────────────────────────────────────────────────────────────────────────────────
export const LOAD_QUEUES = {
  /** Being filled in Turkey. */
  preparing: { status: { in: ['PREPARING', 'LOADING'] } },
  /** Left Turkey, not arrived yet. */
  'on-the-way': { status: 'ON_THE_WAY' },
  /** Arrived in Lebanon but not checked in (no deliveries yet). */
  'to-check-in': { status: 'ARRIVED', arrivalProcessedAt: null },
  /** Checked in, still to unload / mark Ready for Delivery. */
  'to-unload': { status: { in: ['ARRIVED', 'UNLOADING'] }, arrivalProcessedAt: { not: null } },
} satisfies Record<string, Prisma.LoadWhereInput>
export type LoadQueue = keyof typeof LOAD_QUEUES

// ── Deliveries ────────────────────────────────────────────────────────────────────────────────────────────────────
export const DELIVERY_QUEUES = {
  /** Every delivery (Finance reads all of them). */
  all: {},
  /** A driver's own list: still to do, and finished. */
  todo: { deliveryStatus: { notIn: ['DELIVERED', 'CANCELLED', 'RETURNED'] } },
  done: { deliveryStatus: { in: ['DELIVERED', 'CANCELLED', 'RETURNED'] } },
  /** At the depot, load ready, no driver yet. */
  'no-driver': { deliveryStatus: 'READY', driverId: null, load: { is: { status: { in: ['READY_FOR_DELIVERY', 'CLOSED'] } } } },
  /** With a driver now. */
  out: { deliveryStatus: { in: ['ASSIGNED', 'OUT_FOR_DELIVERY'] } },
  /** Need a new plan or a decision. */
  exceptions: { deliveryStatus: { in: ['FAILED', 'DELAYED', 'RESCHEDULED', 'RETURNED'] } },
  /** Delivery monitoring (depot page): where every delivery stands. */
  pending: { deliveryStatus: { in: ['READY', 'ASSIGNED', 'DELAYED', 'RESCHEDULED'] } },
  dispatched: { deliveryStatus: 'OUT_FOR_DELIVERY' },
  delivered: { deliveryStatus: 'DELIVERED' },
  failed: { deliveryStatus: 'FAILED' },
  returned: { deliveryStatus: { in: ['RETURNED', 'CANCELLED'] } },
  /** Delivered with money still owed on the delivery (office payments are shown per row). */
  'delivered-unpaid': { deliveryStatus: 'DELIVERED', paymentStatus: { in: ['UNPAID', 'PARTIAL'] } },
} satisfies Record<string, Prisma.DeliveryWhereInput>
export type DeliveryQueue = keyof typeof DELIVERY_QUEUES

/** Delayed, past the planned (or rescheduled) day, or out for more than a day. Worked out at the moment it is asked. */
export function lateDeliveries(now = new Date()): Prisma.DeliveryWhereInput {
  const today = dbDateFromDay(businessDate(now))
  return {
    OR: [
      { deliveryStatus: 'DELAYED' },
      { deliveryStatus: 'OUT_FOR_DELIVERY', outForDeliveryAt: { lt: new Date(now.getTime() - 86400000) } },
      { deliveryStatus: 'RESCHEDULED', rescheduledFor: { lt: today } },
      { deliveryStatus: { in: ['READY', 'ASSIGNED'] }, plannedDeliveryDate: { lt: today } },
    ],
  }
}

export interface QueueSummary {
  key: string
  label: string
  hint: string
  count: number
  /** The list that shows exactly these records. */
  to: string
  tone: 'todo' | 'waiting' | 'problem'
}

const isKey = <T extends object>(obj: T, key: string | undefined): key is Extract<keyof T, string> =>
  Boolean(key) && Object.prototype.hasOwnProperty.call(obj, key!)

export const receivingQueueWhere = (q?: string) => (isKey(RECEIVING_QUEUES, q) ? (RECEIVING_QUEUES[q] as Prisma.ReceivingWhereInput) : undefined)
export const shipmentQueueWhere = (q?: string) => (isKey(SHIPMENT_QUEUES, q) ? (SHIPMENT_QUEUES[q] as Prisma.ShipmentWhereInput) : undefined)
export const orderQueueWhere = (q?: string) => (isKey(ORDER_QUEUES, q) ? (ORDER_QUEUES[q] as Prisma.CustomerOrderWhereInput) : undefined)
export const loadQueueWhere = (q?: string) => (isKey(LOAD_QUEUES, q) ? (LOAD_QUEUES[q] as Prisma.LoadWhereInput) : undefined)
export const deliveryQueueWhere = (q?: string) => (q === 'late' ? lateDeliveries() : isKey(DELIVERY_QUEUES, q) ? (DELIVERY_QUEUES[q] as Prisma.DeliveryWhereInput) : undefined)

/** Counts for one area's queues, only those the person may read. */
export async function getWorkSummary(prisma: PrismaClient, area: WorkArea, permissions: readonly Permission[], role?: string): Promise<QueueSummary[]> {
  const can = (p: Permission) => permissions.includes(p)
  const jobs: Array<Promise<QueueSummary>> = []
  const add = (permission: Permission, s: Omit<QueueSummary, 'count'>, count: () => Promise<number>) => {
    if (can(permission)) jobs.push(count().then((n) => ({ ...s, count: n })))
  }

  if (area === 'turkey') {
    add('orders:read', { key: 'orders-nothing-received', label: 'Orders with nothing received', hint: 'Waiting for goods from the merchant', to: 'orders:nothing-received', tone: 'waiting' },
      () => prisma.customerOrder.count({ where: ORDER_QUEUES['nothing-received'] }))
    add('receiving:read', { key: 'to-weigh', label: 'Goods to weigh', hint: 'Received but not weighed', to: 'receivings:to-weigh', tone: 'todo' },
      () => prisma.receiving.count({ where: RECEIVING_QUEUES['to-weigh'] }))
    add('receiving:read', { key: 'goods-unconfirmed', label: 'Goods money to confirm', hint: 'Who pays the merchant', to: 'receivings:goods-unconfirmed', tone: 'todo' },
      () => prisma.receiving.count({ where: RECEIVING_QUEUES['goods-unconfirmed'] }))
    add('receiving:read', { key: 'no-shipment', label: 'Ready to ship', hint: 'Weighed, no shipment yet', to: 'receivings:no-shipment', tone: 'todo' },
      () => prisma.receiving.count({ where: RECEIVING_QUEUES['no-shipment'] }))
    add('shipments:read', { key: 'no-load', label: 'Shipments without a load', hint: 'Put them on a load', to: 'shipments:no-load', tone: 'todo' },
      () => prisma.shipment.count({ where: SHIPMENT_QUEUES['no-load'] }))
    add('loads:read', { key: 'preparing', label: 'Loads being prepared', hint: 'Dispatch when full', to: 'loads:preparing', tone: 'waiting' },
      () => prisma.load.count({ where: LOAD_QUEUES.preparing }))
  }

  if (area === 'lebanon') {
    add('loads:read', { key: 'on-the-way', label: 'Loads on the way', hint: 'Coming to Lebanon', to: 'loads:on-the-way', tone: 'waiting' },
      () => prisma.load.count({ where: LOAD_QUEUES['on-the-way'] }))
    add('arrival:read', { key: 'to-check-in', label: 'Loads to check in', hint: 'Arrived, no deliveries yet', to: 'loads:to-check-in', tone: 'todo' },
      () => prisma.load.count({ where: LOAD_QUEUES['to-check-in'] }))
    add('arrival:read', { key: 'to-unload', label: 'Loads to unload', hint: 'Then mark Ready for Delivery', to: 'loads:to-unload', tone: 'todo' },
      () => prisma.load.count({ where: LOAD_QUEUES['to-unload'] }))
    add('deliveries:read', { key: 'no-driver', label: 'Deliveries without a driver', hint: 'Load ready, give to a driver', to: 'deliveries:no-driver', tone: 'todo' },
      () => prisma.delivery.count({ where: DELIVERY_QUEUES['no-driver'] }))
    add('deliveries:read', { key: 'out', label: 'With drivers', hint: 'Assigned or out for delivery', to: 'deliveries:out', tone: 'waiting' },
      () => prisma.delivery.count({ where: DELIVERY_QUEUES.out }))
    add('deliveries:read', { key: 'exceptions', label: 'Exceptions', hint: 'Failed, delayed, rescheduled, returned', to: 'deliveries:exceptions', tone: 'problem' },
      () => prisma.delivery.count({ where: DELIVERY_QUEUES.exceptions }))
    add('collections:read', { key: 'delivered-unpaid', label: 'Delivered, money owed', hint: 'Collect or follow up', to: 'deliveries:delivered-unpaid', tone: 'todo' },
      () => prisma.delivery.count({ where: DELIVERY_QUEUES['delivered-unpaid'] }))
  }

  if (area === 'finance') {
    // Same definitions as the finance lists these queues open (accounts list "outstanding", cash counts, hand over).
    add('finance:read', { key: 'counts-to-approve', label: 'Cash counts to approve', hint: 'A count differs from the system', to: 'counts:PENDING_APPROVAL', tone: 'todo' },
      () => prisma.cashCount.count({ where: { status: 'PENDING_APPROVAL' } }))
    add('accounts:read', { key: 'merchants-to-pay', label: 'Merchants we owe', hint: 'Pay from the merchant’s line', to: 'accounts:MERCHANT', tone: 'todo' },
      async () => (await getOutstandingAccountIdsPaginated(prisma, { type: 'MERCHANT', outstanding: true, skip: 0, take: 1 })).total)
    add('accounts:read', { key: 'customers-owing', label: 'Customers who owe', hint: 'Record a payment or send a statement', to: 'accounts:CUSTOMER', tone: 'waiting' },
      async () => (await getOutstandingAccountIdsPaginated(prisma, { type: 'CUSTOMER', outstanding: true, skip: 0, take: 1 })).total)
    add('handovers:read', { key: 'drivers-holding-cash', label: 'Drivers holding cash', hint: 'Hand over to a cashbox', to: 'drivers:holding', tone: 'todo' },
      async () => (await listDriverMoneyOverview(prisma)).data.filter((r) => Number(r.money.cashHeld) > 0).length)
    add('collections:read', { key: 'delivered-unpaid', label: 'Delivered, money owed', hint: 'Collect or follow up', to: 'deliveries:delivered-unpaid', tone: 'todo' },
      () => prisma.delivery.count({ where: DELIVERY_QUEUES['delivered-unpaid'] }))
    if (can('deliveries:read')) {
      add('accounts:read', { key: 'all-deliveries', label: 'All deliveries', hint: 'Goods, driver and money of each delivery', to: 'deliveries:all', tone: 'waiting' },
        () => prisma.delivery.count())
    }
    // Goods-return refunds (owner decisions 26 Nov 2026): Finance records what the merchant actually refunded once a
    // refund is approved; the Admin/Owner approve refunds waiting for a decision.
    add('finance:read', { key: 'refunds-to-collect', label: 'Merchant refunds to collect', hint: 'Approved refunds the merchant has not settled', to: 'refunds:open', tone: 'todo' },
      () => prisma.goodsReturn.count({ where: { refundStatus: { in: ['APPROVED', 'PARTLY_SETTLED'] } } }))
    if (role === 'ADMIN' || role === 'OWNER') {
      add('finance:read', { key: 'refunds-to-approve', label: 'Refunds to approve', hint: 'Goods returned; decide the refund', to: 'refunds:pending', tone: 'todo' },
        () => prisma.goodsReturn.count({ where: { refundStatus: 'PENDING_APPROVAL', physicalStatus: { not: 'CANCELLED' } } }))
    }
    add('finance:read', { key: 'recent-reversals', label: 'Reversals this week', hint: 'Who reversed what, and why', to: 'reversals:recent', tone: 'waiting' },
      () => prisma.financialReversal.count({ where: { createdAt: { gte: new Date(Date.now() - 7 * 24 * 3600 * 1000) } } }))
  }

  return Promise.all(jobs)
}
