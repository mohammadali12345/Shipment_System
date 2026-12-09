/**
 * Order Workspace — "where is this order, what is done, what is next, who does it".
 * Pure on purpose (like nextStep.ts for a shipment): it only reads the workspace data and the person's rights, so it
 * can be tested without a screen. It never decides a business rule; it only reports where the records are.
 */
import type { OrderWorkspace } from '../api/customerOrders'
import type { Permission } from '../auth/permissions'

export type StageKey = 'order' | 'received' | 'weighed' | 'shipment' | 'load' | 'arrived' | 'delivered' | 'paid'

export const ORDER_STAGES: Array<{ key: StageKey; label: string }> = [
  { key: 'order', label: 'Order' },
  { key: 'received', label: 'Goods received' },
  { key: 'weighed', label: 'Weight confirmed' },
  { key: 'shipment', label: 'Shipment' },
  { key: 'load', label: 'On a load' },
  { key: 'arrived', label: 'Checked in' },
  { key: 'delivered', label: 'Delivered' },
  { key: 'paid', label: 'Paid at door' },
]

export type OwnerRole = 'Turkey operations' | 'Lebanon operations' | 'Finance' | 'Lebanon operations or the driver'

export type WorkspaceAction =
  | { kind: 'add-merchant' }
  | { kind: 'open-receiving'; receivingId: string }
  | { kind: 'create-shipment'; receivingId: string; customerId: string }
  | { kind: 'add-to-load'; shipmentIds: string[]; method: 'AIR' | 'SEA' | 'LAND'; weightKg: string }
  | { kind: 'assign-driver'; deliveryIds: string[]; plannedDriverId?: string | null }
  | { kind: 'receive-goods'; customerId: string; merchantId?: string; merchantName?: string; merchantOrderId?: string; customerOrderId?: string }
  | { kind: 'link'; to: string }

export interface OrderNextStep {
  tone: 'todo' | 'waiting' | 'done' | 'problem'
  title: string
  text: string
  owner?: OwnerRole
  /** Present only when the signed-in person may do it; otherwise the screen says who it is waiting on. */
  action?: WorkspaceAction & { label: string }
}

export interface Attention {
  tone: 'warning' | 'problem' | 'info'
  text: string
  action?: WorkspaceAction & { label: string }
}

export interface OrderProgress {
  /** Index in ORDER_STAGES of the first stage not finished for every part of the order. */
  stageIndex: number
  next: OrderNextStep
  attention: Attention[]
}

type Can = (permission: Permission) => boolean

const POSITIVE = (v: string | null | undefined) => v != null && Number(v) > 0

export function orderProgress(ws: OrderWorkspace, can: Can): OrderProgress {
  const attention: Attention[] = []
  const closedOrder = ws.order.status === 'CANCELLED' || ws.order.status === 'COMPLETED'

  const step = (stageIndex: number, next: OrderNextStep): OrderProgress => ({ stageIndex, next, attention })
  const offer = (permission: Permission, owner: OwnerRole, action: WorkspaceAction & { label: string }) =>
    can(permission) ? { owner, action } : { owner }

  // Goods money that nobody has confirmed (not required before shipping today — shown as a reminder only).
  for (const mo of ws.merchantOrders) {
    for (const r of mo.receivings) {
      if (r.status !== 'INCOMPLETE' && !r.goodsConfirmed) {
        attention.push({
          tone: 'warning',
          text: `${r.receivingNumber}: who pays ${mo.merchant.name} for the goods is not confirmed yet.`,
          ...(can('receiving:write') ? { action: { kind: 'open-receiving', receivingId: r.id, label: 'Confirm' } as const } : {}),
        })
      }
    }
  }
  for (const s of ws.shipments) {
    const dl = s.delivery
    if (!dl) continue
    if (['FAILED', 'RETURNED', 'CANCELLED', 'DELAYED', 'RESCHEDULED'].includes(dl.deliveryStatus)) {
      attention.push({ tone: dl.deliveryStatus === 'DELAYED' || dl.deliveryStatus === 'RESCHEDULED' ? 'warning' : 'problem', text: `${dl.deliveryNumber} for ${s.shipmentNumber} is ${dl.deliveryStatus.toLowerCase().replace(/_/g, ' ')}${dl.failureReason ? `: ${dl.failureReason}` : ''}.` })
    }
    if (POSITIVE(dl.officeCredit)) {
      attention.push({ tone: 'info', text: `${dl.officeCredit} of ${s.shipmentNumber}'s shipping was already paid at the office. It is not collected again at the door.` })
    }
  }

  if (closedOrder) {
    return step(ws.order.status === 'COMPLETED' ? ORDER_STAGES.length : 0, {
      tone: ws.order.status === 'COMPLETED' ? 'done' : 'waiting',
      title: ws.order.status === 'COMPLETED' ? 'This order is complete' : 'This order is cancelled',
      text: ws.order.status === 'COMPLETED' ? 'Nothing more to do.' : 'Nothing more is done on a cancelled order.',
    })
  }

  // 1. Goods received
  if (ws.merchantOrders.length === 0) {
    // No merchant order is needed (owner request 9 Dec 2026): the goods are received for the order itself.
    return step(1, {
      tone: 'todo', title: 'Receive the goods for this order',
      text: 'Nothing is received yet. In Receiving Goods, choose this customer and use this order; adding a merchant order is optional.',
      ...offer('receiving:write', 'Turkey operations', { kind: 'receive-goods', customerId: ws.order.customer.id, customerOrderId: ws.order.id, label: 'Receive goods' }),
    })
  }
  const waitingMo = ws.merchantOrders.find((mo) => mo.receivings.length === 0 || mo.status === 'PENDING' || mo.status === 'PARTIALLY_RECEIVED')
  const noGoodsAtAll = ws.merchantOrders.every((mo) => mo.receivings.length === 0)
  if (waitingMo && noGoodsAtAll) {
    return step(1, {
      tone: 'todo', title: `Receive the goods from ${waitingMo.merchant.name}`,
      text: `Merchant order ${waitingMo.merchantOrderNumber} has no goods received yet. Link the receiving to this merchant order.`,
      ...offer('receiving:write', 'Turkey operations', { kind: 'receive-goods', customerId: ws.order.customer.id, merchantId: waitingMo.merchant.id, merchantName: waitingMo.merchant.name, merchantOrderId: waitingMo.id, label: 'Receive goods' }),
    })
  }
  if (waitingMo && !waitingMo.receivings.some((r) => r.status === 'INCOMPLETE')) {
    attention.push({ tone: 'warning', text: `${waitingMo.merchantOrderNumber} (${waitingMo.merchant.name}): ${waitingMo.receivings.length === 0 ? 'nothing received yet' : 'only part of the goods received so far'}.` })
  }

  const receivings = ws.merchantOrders.flatMap((mo) => mo.receivings.map((r) => ({ r, mo })))

  // 2. Weight confirmed
  const unweighed = receivings.find(({ r }) => r.status === 'INCOMPLETE')
  if (unweighed) {
    return step(2, {
      tone: 'todo', title: `Confirm the weight of ${unweighed.r.receivingNumber}`,
      text: 'A shipment can be made only after the goods are weighed.',
      ...offer('receiving:write', 'Turkey operations', { kind: 'open-receiving', receivingId: unweighed.r.id, label: 'Confirm weight' }),
    })
  }

  if (ws.hidden.shipments) {
    return step(3, { tone: 'waiting', title: 'Goods received and weighed', text: 'Shipments are not visible to your role.' })
  }

  // 3. Shipment
  const noShipment = receivings.find(({ r }) => r.lines.some((l) => !l.shipmentId))
  if (noShipment) {
    return step(3, {
      tone: 'todo', title: `Create the shipment for ${noShipment.r.receivingNumber}`,
      text: noShipment.r.shared ? 'This receiving is shared with other customers; the shipment is made for this customer\'s part.' : 'The goods are weighed and ready to ship.',
      ...offer('shipments:write', 'Turkey operations', { kind: 'create-shipment', receivingId: noShipment.r.id, customerId: ws.order.customer.id, label: 'Create shipment' }),
    })
  }
  if (ws.shipments.length === 0) {
    return step(3, { tone: 'waiting', title: 'No shipment yet', text: 'No shipment is linked to this order yet.' })
  }

  // 4. On a load
  const noLoad = ws.shipments.find((s) => !s.load && !ws.hidden.loads)
  if (noLoad) {
    // Every shipment of this order without a load and of the same method goes on the load together.
    const sameMethod = ws.shipments.filter((s) => !s.load && s.method === noLoad.method)
    const weight = sameMethod.reduce((n, s) => n + Number(s.weightKg || 0), 0)
    return step(4, {
      tone: 'todo', title: sameMethod.length > 1 ? `Put ${sameMethod.length} shipments on a load` : `Put ${noLoad.shipmentNumber} on a load`,
      text: 'The shipment is waiting in Turkey for a load.',
      ...offer('shipments:write', 'Turkey operations', { kind: 'add-to-load', shipmentIds: sameMethod.map((s) => s.id), method: (noLoad.method === 'SEA' ? 'SEA' : 'AIR'), weightKg: weight.toFixed(3), label: 'Add to load' }),
    })
  }
  if (ws.hidden.loads) {
    return step(4, { tone: 'waiting', title: 'Shipments created', text: 'Loads are not visible to your role.' })
  }

  // 5. Checked in (arrival processed)
  const notArrived = ws.shipments.find((s) => s.load && !s.load.arrivalProcessedAt)
  if (notArrived && notArrived.load) {
    const load = notArrived.load
    if (load.status === 'ARRIVED') {
      return step(5, {
        tone: 'todo', title: `Check in ${load.loadNumber}`,
        text: 'The load has arrived. Checking it in makes the deliveries and adds the shipping charges.',
        ...offer('arrival:write', 'Lebanon operations', { kind: 'link', to: `/loads/${load.id}`, label: 'Open load' }),
      })
    }
    return step(5, {
      tone: 'waiting', title: `Waiting for ${load.loadNumber}`,
      text: load.status === 'ON_THE_WAY' ? 'The load is on the way to Lebanon.' : 'The load is still being prepared in Turkey.',
      owner: load.status === 'ON_THE_WAY' ? 'Lebanon operations' : 'Turkey operations',
      action: { kind: 'link', to: `/loads/${load.id}`, label: 'Open load' },
    })
  }

  if (ws.hidden.deliveries) {
    return step(6, { tone: 'waiting', title: 'Arrived in Lebanon', text: 'Deliveries are not visible to your role.' })
  }

  // 6. Delivered
  const open = ws.shipments.find((s) => s.delivery && s.delivery.deliveryStatus !== 'DELIVERED' && s.delivery.deliveryStatus !== 'CANCELLED')
  if (open && open.delivery) {
    const dl = open.delivery
    const loadReady = open.load?.status === 'READY_FOR_DELIVERY' || open.load?.status === 'CLOSED'
    if (dl.deliveryStatus === 'READY' || dl.deliveryStatus === 'FAILED' || dl.deliveryStatus === 'RETURNED') {
      if (!loadReady) {
        return step(6, {
          tone: 'waiting', title: `Unload ${open.load?.loadNumber ?? 'the load'}`,
          text: `A driver can be given ${dl.deliveryNumber} once the load is Ready for Delivery.${dl.plannedDriver ? ` Planned driver: ${dl.plannedDriver.name}.` : ''}`,
          ...offer('arrival:write', 'Lebanon operations', { kind: 'link', to: `/loads/${open.load?.id ?? ''}`, label: 'Open load' }),
        })
      }
      return step(6, {
        tone: dl.deliveryStatus === 'READY' ? 'todo' : 'problem', title: `Give ${dl.deliveryNumber} to a driver`,
        text: dl.plannedDriver ? `Planned driver: ${dl.plannedDriver.name}.` : 'No driver is planned yet.',
        ...offer('deliveries:assign', 'Lebanon operations', { kind: 'assign-driver', deliveryIds: [dl.id], plannedDriverId: dl.plannedDriver?.id ?? null, label: dl.plannedDriver ? `Assign ${dl.plannedDriver.name}` : 'Assign driver' }),
      })
    }
    return step(6, {
      tone: 'waiting', title: `${dl.deliveryNumber} is with ${dl.driver?.name ?? 'a driver'}`,
      text: `Status: ${dl.deliveryStatus.toLowerCase().replace(/_/g, ' ')}.`,
      owner: 'Lebanon operations or the driver',
    })
  }

  // 7. Paid at the door
  const owing = ws.shipments.find((s) => s.delivery && s.delivery.deliveryStatus === 'DELIVERED' && POSITIVE(s.delivery.remainingAtDoor))
  if (owing && owing.delivery) {
    return step(7, {
      tone: 'todo', title: `Collect ${owing.delivery.remainingAtDoor} ${owing.shippingCurrency.code} for ${owing.shipmentNumber}`,
      text: 'Delivered, but shipping is still owed.',
      ...offer('collections:write', 'Lebanon operations', { kind: 'link', to: `/deliveries?q=${encodeURIComponent(owing.shipmentNumber)}`, label: 'Collect' }),
    })
  }

  return step(ORDER_STAGES.length, { tone: 'done', title: 'Everything on this order is delivered and paid', text: 'Close the order when the customer has nothing more to add.' })
}
