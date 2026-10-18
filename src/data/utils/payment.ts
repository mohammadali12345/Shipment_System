import type { PaymentStatus } from '../types/entities'

export function computePaymentStatus(
  amountDue: number,
  amountCollected: number,
): PaymentStatus {
  const remaining = amountDue - amountCollected
  if (remaining <= 0) return 'paid'
  if (amountCollected > 0) return 'partial'
  return 'unpaid'
}
