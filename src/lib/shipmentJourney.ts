import type { ApiShipmentListItem } from '../api/types'

export type JourneyStepId =
  | 'received'
  | 'shipment_created'
  | 'assigned_load'
  | 'on_the_way'
  | 'arrival'
  | 'delivery'
  | 'completed'

export interface JourneyStep {
  id: JourneyStepId
  label: string
}

export const SHIPMENT_JOURNEY_STEPS: JourneyStep[] = [
  { id: 'received', label: 'Received' },
  { id: 'shipment_created', label: 'Shipment created' },
  { id: 'assigned_load', label: 'Assigned to load' },
  { id: 'on_the_way', label: 'On the way' },
  { id: 'arrival', label: 'Lebanon arrival' },
  { id: 'delivery', label: 'Delivery' },
  { id: 'completed', label: 'Completed' },
]

/** Maps backend status to the active journey step index (0-based). */
export function shipmentJourneyIndex(status: string, hasReceiving: boolean, hasLoad: boolean, hasDelivery: boolean): number {
  switch (status) {
    case 'RECEIVED':
      return hasReceiving ? 0 : 1
    case 'WAITING_FOR_LOAD':
      return 1
    case 'LOADING':
      return hasLoad ? 2 : 1
    case 'ON_THE_WAY':
      return 3
    case 'ARRIVED':
      return 4
    case 'READY_FOR_DELIVERY':
    case 'ASSIGNED':
    case 'OUT_FOR_DELIVERY':
      return hasDelivery ? 5 : 4
    case 'DELIVERED':
      return 6
    default:
      return 1
  }
}

export function journeyForShipment(shipment: Pick<ApiShipmentListItem, 'status'> & {
  receiving?: unknown
  load?: unknown
  delivery?: unknown
}): { steps: JourneyStep[]; activeIndex: number } {
  const activeIndex = shipmentJourneyIndex(
    shipment.status,
    Boolean(shipment.receiving),
    Boolean(shipment.load),
    Boolean(shipment.delivery),
  )
  return { steps: SHIPMENT_JOURNEY_STEPS, activeIndex }
}
