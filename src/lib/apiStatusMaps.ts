import type { StatusBadgeVariant } from '../components/ui/StatusBadge'

type StatusDisplay = { label: string; variant: StatusBadgeVariant }

export const apiCustomerStatusMap: Record<string, StatusDisplay> = {
  ACTIVE: { label: 'Active', variant: 'success' },
  INACTIVE: { label: 'Archived', variant: 'danger' },
  ON_HOLD: { label: 'On Hold', variant: 'warning' },
  BLOCKED: { label: 'Blocked', variant: 'danger' },
}

export const apiMerchantStatusMap: Record<string, StatusDisplay> = {
  ACTIVE: { label: 'Active', variant: 'success' },
  INACTIVE: { label: 'Archived', variant: 'neutral' },
}

export const apiReceivingStatusMap: Record<string, StatusDisplay> = {
  INCOMPLETE: { label: 'Incomplete', variant: 'warning' },
  RECEIVED: { label: 'Received', variant: 'info' },
  WAITING_FOR_SHIPMENT: { label: 'Waiting for Shipment', variant: 'warning' },
  SHIPMENT_CREATED: { label: 'Shipment Created', variant: 'success' },
  ASSIGNED_TO_LOAD: { label: 'Assigned to Load', variant: 'info' },
}

export const apiShipmentStatusMap: Record<string, StatusDisplay> = {
  DRAFT: { label: 'Draft', variant: 'partial' },
  RECEIVED: { label: 'Received', variant: 'info' },
  WAITING_FOR_LOAD: { label: 'Waiting for Load', variant: 'warning' },
  LOADING: { label: 'Loading', variant: 'warning' },
  ON_THE_WAY: { label: 'On the Way', variant: 'info' },
  ARRIVED: { label: 'Arrived', variant: 'success' },
  READY_FOR_DELIVERY: { label: 'Ready for Delivery', variant: 'success' },
  ASSIGNED: { label: 'Assigned', variant: 'info' },
  OUT_FOR_DELIVERY: { label: 'Out for Delivery', variant: 'info' },
  DELIVERED: { label: 'Delivered', variant: 'success' },
}

export const apiLoadStatusMap: Record<string, StatusDisplay> = {
  PREPARING: { label: 'Preparing', variant: 'partial' },
  LOADING: { label: 'Loading', variant: 'warning' },
  ON_THE_WAY: { label: 'On the Way', variant: 'info' },
  ARRIVED: { label: 'Arrived', variant: 'success' },
  UNLOADING: { label: 'Unloading', variant: 'warning' },
  READY_FOR_DELIVERY: { label: 'Ready for Delivery', variant: 'success' },
  CLOSED: { label: 'Closed', variant: 'success' },
}

export const apiDeliveryStatusMap: Record<string, StatusDisplay> = {
  READY: { label: 'Ready', variant: 'success' },
  ASSIGNED: { label: 'Assigned', variant: 'info' },
  OUT_FOR_DELIVERY: { label: 'Out for Delivery', variant: 'info' },
  DELIVERED: { label: 'Delivered', variant: 'success' },
  FAILED: { label: 'Failed', variant: 'danger' },
  DELAYED: { label: 'Delayed', variant: 'warning' },
  RESCHEDULED: { label: 'Rescheduled', variant: 'warning' },
  CANCELLED: { label: 'Cancelled', variant: 'danger' },
  RETURNED: { label: 'Returned', variant: 'danger' },
}

export const apiPaymentStatusMap: Record<string, StatusDisplay> = {
  UNPAID: { label: 'Unpaid', variant: 'danger' },
  PARTIAL: { label: 'Partial', variant: 'partial' },
  PAID: { label: 'Paid', variant: 'success' },
}

export function mapApiStatus(
  map: Record<string, StatusDisplay>,
  status: string,
): StatusDisplay {
  return map[status] ?? { label: status.replace(/_/g, ' '), variant: 'partial' }
}

export function mapMethodLabel(method: string): string {
  return method === 'AIR' ? 'Air' : method === 'SEA' ? 'Sea' : method === 'LAND' ? 'Land' : method
}

export function mapMethodToApi(method: string): 'AIR' | 'SEA' | 'LAND' | undefined {
  if (method === 'all') return undefined
  if (method === 'Air' || method === 'AIR') return 'AIR'
  if (method === 'Sea' || method === 'SEA') return 'SEA'
  if (method === 'Land' || method === 'LAND') return 'LAND'
  return undefined
}

export function mapReceivingStatusToApi(status: string): string | undefined {
  if (status === 'all') return undefined
  const map: Record<string, string> = {
    received: 'RECEIVED',
    'waiting-for-shipment': 'WAITING_FOR_SHIPMENT',
    'shipment-created': 'SHIPMENT_CREATED',
    'assigned-to-load': 'ASSIGNED_TO_LOAD',
  }
  return map[status] ?? status.toUpperCase().replace(/-/g, '_')
}

export function mapShipmentStatusToApi(status: string): string | undefined {
  if (status === 'all') return undefined
  const map: Record<string, string> = {
    received: 'RECEIVED',
    'waiting-for-load': 'WAITING_FOR_LOAD',
    loading: 'LOADING',
    'on-the-way': 'ON_THE_WAY',
    arrived: 'ARRIVED',
    'ready-for-delivery': 'READY_FOR_DELIVERY',
    assigned: 'ASSIGNED',
    'out-for-delivery': 'OUT_FOR_DELIVERY',
    delivered: 'DELIVERED',
  }
  return map[status] ?? status.toUpperCase().replace(/-/g, '_')
}

export function mapLoadStatusToApi(status: string): string | undefined {
  if (status === 'all') return undefined
  const map: Record<string, string> = {
    preparing: 'PREPARING',
    loading: 'LOADING',
    'on-the-way': 'ON_THE_WAY',
    arrived: 'ARRIVED',
    unloading: 'UNLOADING',
    'ready-for-delivery': 'READY_FOR_DELIVERY',
    closed: 'CLOSED',
  }
  return map[status] ?? status.toUpperCase().replace(/-/g, '_')
}

export function mapLoadStatusFromApi(status: string): string {
  return status.toLowerCase().replace(/_/g, '-')
}

export const apiDriverStatusMap: Record<string, StatusDisplay> = {
  ACTIVE: { label: 'Active', variant: 'success' },
  UNAVAILABLE: { label: 'Inactive', variant: 'neutral' },
  OFF_DUTY: { label: 'Off duty', variant: 'partial' },
}

export function mapDriverStatusToApi(status: string): string | undefined {
  if (status === 'all') return undefined
  const map: Record<string, string> = {
    active: 'ACTIVE',
    unavailable: 'UNAVAILABLE',
    'off-duty': 'OFF_DUTY',
  }
  return map[status] ?? status.toUpperCase().replace(/-/g, '_')
}

export function mapDeliveryStatusToApi(status: string): string | undefined {
  if (status === 'all') return undefined
  const map: Record<string, string> = {
    ready: 'READY',
    assigned: 'ASSIGNED',
    'out-for-delivery': 'OUT_FOR_DELIVERY',
    delivered: 'DELIVERED',
    failed: 'FAILED',
    delayed: 'DELAYED',
    rescheduled: 'RESCHEDULED',
    cancelled: 'CANCELLED',
    returned: 'RETURNED',
  }
  return map[status] ?? status.toUpperCase().replace(/-/g, '_')
}

export function mapPaymentStatusToApi(status: string): string | undefined {
  if (status === 'all') return undefined
  const map: Record<string, string> = {
    unpaid: 'UNPAID',
    partial: 'PARTIAL',
    paid: 'PAID',
  }
  return map[status] ?? status.toUpperCase().replace(/-/g, '_')
}

export function mapDeliveryStatusFromApi(status: string): string {
  return status.toLowerCase().replace(/_/g, '-')
}

export function mapPaymentStatusFromApi(status: string): string {
  return status.toLowerCase()
}
