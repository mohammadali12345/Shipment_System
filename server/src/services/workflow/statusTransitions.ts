import type { DeliveryStatus, LoadStatus, ShipmentStatus } from '@prisma/client'
import { AppError } from '../../utils/errors.js'

const LOAD_TRANSITIONS: Record<LoadStatus, LoadStatus[]> = {
  PREPARING: ['LOADING', 'ON_THE_WAY'],
  LOADING: ['ON_THE_WAY', 'PREPARING'],
  ON_THE_WAY: ['ARRIVED'],
  ARRIVED: ['UNLOADING', 'CLOSED'],
  UNLOADING: ['READY_FOR_DELIVERY'],
  READY_FOR_DELIVERY: ['CLOSED'],
  CLOSED: [],
}

const SHIPMENT_TRANSITIONS: Record<ShipmentStatus, ShipmentStatus[]> = {
  DRAFT: ['RECEIVED', 'WAITING_FOR_LOAD'],
  RECEIVED: ['WAITING_FOR_LOAD'],
  WAITING_FOR_LOAD: ['LOADING', 'ON_THE_WAY'],
  LOADING: ['ON_THE_WAY'],
  ON_THE_WAY: ['ARRIVED'],
  ARRIVED: ['READY_FOR_DELIVERY'],
  READY_FOR_DELIVERY: ['ASSIGNED'],
  ASSIGNED: ['OUT_FOR_DELIVERY'],
  OUT_FOR_DELIVERY: ['DELIVERED'],
  DELIVERED: [],
}

/**
 * Delivery states (decision D-5). Delayed and Rescheduled keep their driver; Returned and Cancelled can be re-opened
 * to Ready; Delivered is final. No state change here ever moves money.
 */
const DELIVERY_TRANSITIONS: Record<DeliveryStatus, DeliveryStatus[]> = {
  READY: ['ASSIGNED', 'CANCELLED'],
  ASSIGNED: ['OUT_FOR_DELIVERY', 'READY', 'DELAYED', 'RESCHEDULED', 'CANCELLED'],
  OUT_FOR_DELIVERY: ['DELIVERED', 'FAILED', 'DELAYED', 'RESCHEDULED', 'RETURNED'],
  DELAYED: ['OUT_FOR_DELIVERY', 'RESCHEDULED', 'READY', 'CANCELLED', 'RETURNED'],
  RESCHEDULED: ['OUT_FOR_DELIVERY', 'DELAYED', 'READY', 'CANCELLED'],
  FAILED: ['READY', 'ASSIGNED', 'RESCHEDULED', 'RETURNED', 'CANCELLED'],
  RETURNED: ['READY', 'CANCELLED'],
  CANCELLED: ['READY'],
  DELIVERED: [],
}

/** States that always need a written reason. */
export const DELIVERY_REASON_REQUIRED: DeliveryStatus[] = ['FAILED', 'DELAYED', 'RESCHEDULED', 'CANCELLED', 'RETURNED']

/** States that only someone who dispatches (may assign deliveries) can choose. A driver may mark a delivery Delayed. */
export const DELIVERY_DISPATCH_ONLY: DeliveryStatus[] = ['READY', 'RESCHEDULED', 'CANCELLED', 'RETURNED']

/** Delivery states in which nothing more can be collected from the delivery. */
export const DELIVERY_NOT_COLLECTABLE: DeliveryStatus[] = ['CANCELLED', 'RETURNED']

export function assertLoadTransition(from: LoadStatus, to: LoadStatus) {
  if (!LOAD_TRANSITIONS[from].includes(to)) {
    throw new AppError(
      'LOAD_INVALID_STATUS_TRANSITION',
      `Load cannot move from ${from} to ${to}.`,
      422,
    )
  }
}

export function assertShipmentTransition(from: ShipmentStatus, to: ShipmentStatus) {
  if (from === to) return
  if (!SHIPMENT_TRANSITIONS[from]?.includes(to)) {
    throw new AppError(
      'SHIPMENT_INVALID_STATUS_TRANSITION',
      `Shipment cannot move from ${from} to ${to}.`,
      422,
    )
  }
}

export function assertDeliveryTransition(from: DeliveryStatus, to: DeliveryStatus, reason?: string) {
  if (from === to) return
  if (!DELIVERY_TRANSITIONS[from].includes(to)) {
    throw new AppError(
      'DELIVERY_INVALID_STATUS_TRANSITION',
      `Delivery cannot move from ${from} to ${to}.`,
      422,
    )
  }
  if (to === 'FAILED' && !reason?.trim()) {
    throw new AppError('DELIVERY_FAILURE_REASON_REQUIRED', 'Failure reason is required.', 400)
  }
  if (to !== 'FAILED' && DELIVERY_REASON_REQUIRED.includes(to) && (reason?.trim().length ?? 0) < 3) {
    throw new AppError('DELIVERY_REASON_REQUIRED', 'Write the reason (at least 3 characters).', 422)
  }
}

export function shipmentStatusForLoad(loadStatus: LoadStatus): ShipmentStatus | null {
  switch (loadStatus) {
    case 'PREPARING': return 'WAITING_FOR_LOAD'
    case 'LOADING': return 'LOADING'
    case 'ON_THE_WAY': return 'ON_THE_WAY'
    case 'ARRIVED': return 'ARRIVED'
    // Shipments already became Ready for Delivery when the arrival was checked in; these steps only gate the drivers.
    case 'UNLOADING': return null
    case 'READY_FOR_DELIVERY': return null
    case 'CLOSED': return null
    default: return null
  }
}

/** Load steps from the moment the load reaches Lebanon. Shipments can no longer be added or removed. */
export const POST_ARRIVAL_LOAD_STATUSES: LoadStatus[] = ['ARRIVED', 'UNLOADING', 'READY_FOR_DELIVERY']

/** Transit statuses that still follow the load. Later delivery statuses must not be rewound. */
export const LOAD_SYNCED_SHIPMENT_STATUSES: ShipmentStatus[] = [
  'RECEIVED',
  'WAITING_FOR_LOAD',
  'LOADING',
  'ON_THE_WAY',
]
