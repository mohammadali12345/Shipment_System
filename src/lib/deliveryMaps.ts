import type { StatusBadgeVariant } from '../components/ui/StatusBadge'
import type { DeliveryStatus, PaymentStatus } from '../data/types/entities'
import { computePaymentStatus } from '../data/utils/payment'

export { computePaymentStatus }

export const deliveryStatusMap: Record<
  DeliveryStatus,
  { label: string; variant: StatusBadgeVariant }
> = {
  ready: { label: 'Ready', variant: 'success' },
  assigned: { label: 'Assigned', variant: 'info' },
  'out-for-delivery': { label: 'Out for Delivery', variant: 'info' },
  delivered: { label: 'Delivered', variant: 'success' },
  failed: { label: 'Failed', variant: 'danger' },
}

export const paymentStatusMap: Record<
  PaymentStatus,
  { label: string; variant: StatusBadgeVariant }
> = {
  unpaid: { label: 'Unpaid', variant: 'danger' },
  partial: { label: 'Partial', variant: 'partial' },
  paid: { label: 'Paid', variant: 'success' },
}

