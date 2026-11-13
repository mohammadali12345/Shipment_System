import { StatusBadge } from '../../components/ui/StatusBadge'
import type { CustomerOrderStatus, MerchantOrderStatus } from '../../api/customerOrders'

const customerOrderStatusConfig: Record<CustomerOrderStatus, { label: string; variant: 'neutral' | 'info' | 'warning' | 'partial' | 'success' | 'danger' }> = {
  OPEN:              { label: 'Open',              variant: 'info' },
  IN_PROGRESS:       { label: 'In Progress',       variant: 'warning' },
  FULLY_RECEIVED:    { label: 'Fully Received',    variant: 'partial' },
  PARTIALLY_SHIPPED: { label: 'Partially Shipped', variant: 'partial' },
  SHIPPED:           { label: 'Shipped',           variant: 'success' },
  COMPLETED:         { label: 'Completed',         variant: 'success' },
  CANCELLED:         { label: 'Cancelled',         variant: 'danger' },
}

const merchantOrderStatusConfig: Record<MerchantOrderStatus, { label: string; variant: 'neutral' | 'info' | 'warning' | 'partial' | 'success' | 'danger' }> = {
  PENDING:              { label: 'Pending',              variant: 'neutral' },
  PARTIALLY_RECEIVED:   { label: 'Partially Received',   variant: 'warning' },
  RECEIVED:             { label: 'Received',             variant: 'partial' },
  ASSIGNED_TO_SHIPMENT: { label: 'In Shipment',          variant: 'info' },
  SHIPPED:              { label: 'Shipped',              variant: 'success' },
}

export function CustomerOrderStatusBadge({ status }: { status: CustomerOrderStatus }) {
  const cfg = customerOrderStatusConfig[status] ?? { label: status, variant: 'neutral' as const }
  return <StatusBadge label={cfg.label} variant={cfg.variant} />
}

export function MerchantOrderStatusBadge({ status }: { status: MerchantOrderStatus }) {
  const cfg = merchantOrderStatusConfig[status] ?? { label: status, variant: 'neutral' as const }
  return <StatusBadge label={cfg.label} variant={cfg.variant} />
}
