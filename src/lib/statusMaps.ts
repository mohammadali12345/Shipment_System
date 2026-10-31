import type { StatusBadgeVariant } from '../components/ui/StatusBadge'
import type { CustomerStatus, LoadStatus, ReceivingStatus, ShipmentStatus } from '../data/types/entities'

export const customerStatusMap: Record<
  CustomerStatus,
  { label: string; variant: StatusBadgeVariant }
> = {
  active: { label: 'Active', variant: 'success' },
  inactive: { label: 'Archived', variant: 'neutral' },
  outstanding: { label: 'Outstanding', variant: 'warning' },
  'on-hold': { label: 'On Hold', variant: 'warning' },
  blocked: { label: 'Blocked', variant: 'danger' },
}

export const shipmentStatusMap: Record<
  ShipmentStatus,
  { label: string; variant: StatusBadgeVariant }
> = {
  received: { label: 'Received', variant: 'info' },
  'waiting-for-load': { label: 'Waiting for Load', variant: 'warning' },
  loading: { label: 'Loading', variant: 'warning' },
  'on-the-way': { label: 'On the Way', variant: 'info' },
  arrived: { label: 'Arrived', variant: 'success' },
}

export const loadStatusMap: Record<
  LoadStatus,
  { label: string; variant: StatusBadgeVariant }
> = {
  preparing: { label: 'Preparing', variant: 'partial' },
  loading: { label: 'Loading', variant: 'warning' },
  'on-the-way': { label: 'On the Way', variant: 'info' },
  arrived: { label: 'Arrived', variant: 'success' },
  unloading: { label: 'Unloading', variant: 'warning' },
  'ready-for-delivery': { label: 'Ready for Delivery', variant: 'success' },
  closed: { label: 'Closed', variant: 'success' },
}

export const receivingStatusMap: Record<
  ReceivingStatus,
  { label: string; variant: StatusBadgeVariant }
> = {
  incomplete: { label: 'Incomplete', variant: 'warning' },
  received: { label: 'Received', variant: 'info' },
  'waiting-for-shipment': { label: 'Waiting for Shipment', variant: 'warning' },
  'shipment-created': { label: 'Shipment Created', variant: 'success' },
  'assigned-to-load': { label: 'Assigned to Load', variant: 'info' },
}

export function formatCurrency(amount: number): string {
  return `${amount < 0 ? '-' : ''}$${Math.abs(amount).toLocaleString()}`
}
