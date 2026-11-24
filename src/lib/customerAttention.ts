/**
 * Customer Workspace — "what needs doing for this customer", from data the profile already loaded.
 * Pure (testable without a screen). It reports where records are; it never decides a business rule.
 */
import type { Permission } from '../auth/permissions'

export type CustomerAttentionAction =
  | { kind: 'open-receiving'; receivingId: string }
  | { kind: 'create-shipment'; receivingId: string }
  | { kind: 'tab'; tab: string }
  | { kind: 'link'; to: string }

export interface CustomerAttentionItem {
  id: string
  tone: 'problem' | 'warning' | 'info'
  text: string
  action?: CustomerAttentionAction & { label: string }
}

export interface CustomerAttentionInput {
  customerId: string
  status: string
  creditLimit?: string | null
  /** Positive = the customer owes us (only when the person may see balances). */
  balances: Array<{ code: string; balance: string }>
  receivings: Array<{ id: string; receivingNumber: string; status: string }>
  pendingReceivings: Array<{ id: string; receivingNumber: string; lines?: Array<{ customerId: string; shipment: { id: string } | null }> }>
  deliveries: Array<{ id: string; deliveryNumber?: string | null; deliveryStatus: string; remainingAtDoor?: string; remaining: string; currency: { code: string }; shipment?: { shipmentNumber: string } | null }>
  orders?: Array<{ id: string; orderNumber: string; status: string; merchantOrderCount?: number }>
}

const STATUS_TEXT: Record<string, string> = {
  ON_HOLD: 'This customer is On Hold: new shipments and releases need a manager’s approval.',
  BLOCKED: 'This customer is Blocked: new shipments and releases need a manager’s approval.',
  INACTIVE: 'This customer is archived (inactive): make them Active before new work.',
}

export function customerAttention(input: CustomerAttentionInput, can: (p: Permission) => boolean): CustomerAttentionItem[] {
  const out: CustomerAttentionItem[] = []

  if (STATUS_TEXT[input.status]) out.push({ id: 'status', tone: 'problem', text: STATUS_TEXT[input.status] })

  const limit = input.creditLimit != null ? Number(input.creditLimit) : null
  for (const b of input.balances) {
    if (limit != null && Number(b.balance) > limit) {
      out.push({ id: `limit-${b.code}`, tone: 'warning', text: `Owes ${b.balance} ${b.code}, above the credit limit of ${limit.toFixed(2)}.` })
    }
  }

  const unweighed = input.receivings.filter((r) => r.status === 'INCOMPLETE')
  if (unweighed.length > 0) {
    out.push({
      id: 'unweighed',
      tone: 'warning',
      text: unweighed.length === 1 ? `${unweighed[0].receivingNumber} is not weighed yet.` : `${unweighed.length} goods entries are not weighed yet.`,
      ...(can('receiving:write') ? { action: unweighed.length === 1
        ? { kind: 'open-receiving', receivingId: unweighed[0].id, label: 'Confirm weight' } as const
        : { kind: 'tab', tab: 'receivings', label: 'Show them' } as const } : {}),
    })
  }

  // Goods weighed but without a shipment for THIS customer (a shared receiving counts only this customer's line).
  const waiting = input.pendingReceivings.filter((r) => {
    if (!r.lines || r.lines.length <= 1) return true
    return r.lines.some((l) => l.customerId === input.customerId && !l.shipment)
  })
  if (waiting.length > 0) {
    out.push({
      id: 'no-shipment',
      tone: 'info',
      text: waiting.length === 1 ? `${waiting[0].receivingNumber} is weighed and waiting for a shipment.` : `${waiting.length} goods entries are waiting for a shipment.`,
      ...(can('shipments:write') ? { action: { kind: 'create-shipment', receivingId: waiting[0].id, label: 'Create shipment' } as const } : {}),
    })
  }

  for (const d of input.deliveries) {
    const label = d.shipment?.shipmentNumber ?? d.deliveryNumber ?? 'A delivery'
    if (['FAILED', 'RETURNED'].includes(d.deliveryStatus)) {
      out.push({ id: `dl-${d.id}`, tone: 'problem', text: `${label}: delivery ${d.deliveryStatus.toLowerCase()} and needs a new plan.`, action: { kind: 'link', to: `/deliveries?q=${encodeURIComponent(label)}`, label: 'Open' } })
    } else if (['DELAYED', 'RESCHEDULED'].includes(d.deliveryStatus)) {
      out.push({ id: `dl-${d.id}`, tone: 'warning', text: `${label}: delivery ${d.deliveryStatus.toLowerCase()}.`, action: { kind: 'link', to: `/deliveries?q=${encodeURIComponent(label)}`, label: 'Open' } })
    }
  }

  const owing = input.deliveries.filter((d) => d.deliveryStatus === 'DELIVERED' && Number(d.remainingAtDoor ?? d.remaining) > 0)
  if (owing.length > 0) {
    const byCode = new Map<string, number>()
    for (const d of owing) byCode.set(d.currency.code, (byCode.get(d.currency.code) ?? 0) + Number(d.remainingAtDoor ?? d.remaining))
    out.push({
      id: 'owing',
      tone: 'warning',
      text: `Delivered but not fully paid: ${[...byCode].map(([c, v]) => `${v.toFixed(2)} ${c}`).join(' · ')} still to collect.`,
      action: { kind: 'tab', tab: 'deliveries', label: 'Show deliveries' },
    })
  }

  for (const o of input.orders ?? []) {
    if (o.status === 'OPEN' && (o.merchantOrderCount ?? 0) === 0) {
      out.push({ id: `order-${o.id}`, tone: 'info', text: `Order ${o.orderNumber} has no merchant yet.`, action: { kind: 'link', to: `/customer-orders/${o.id}/workspace`, label: 'Open order' } })
    }
  }

  return out
}
