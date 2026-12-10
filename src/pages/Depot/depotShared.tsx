import { CustomerText } from '../../components/shared/CustomerText'
import { useQueryClient } from '@tanstack/react-query'
import { Fragment, useState } from 'react'
import { Link } from 'react-router-dom'
import type { DepotCollection, DepotCustomer, DepotIssueKind } from '../../api/operationsFlow'
import { Button } from '../../components/ui/Button'
import { textareaClassName } from '../../components/ui/FormField'
import { Modal } from '../../components/ui/Modal'
import { StatusBadge, type StatusBadgeVariant } from '../../components/ui/StatusBadge'
import { formatMoney } from '../../lib/formatters'

export const CHECK_LABEL: Record<string, { label: string; variant: StatusBadgeVariant }> = {
  RECEIVED: { label: 'All here', variant: 'success' },
  PARTIAL: { label: 'Some missing', variant: 'warning' },
  MISSING: { label: 'Missing', variant: 'danger' },
  DAMAGED: { label: 'Damaged', variant: 'danger' },
}

export const ISSUE_KINDS: Array<{ value: DepotIssueKind; label: string }> = [
  { value: 'MISSING', label: 'Missing goods' },
  { value: 'DAMAGED', label: 'Damaged goods' },
  { value: 'UNEXPECTED', label: 'Extra / unexpected goods' },
  { value: 'MISMATCH', label: 'Incorrect goods (do not match the record)' },
]

export function useDepotRefresh() {
  const qc = useQueryClient()
  return () => {
    for (const key of ['depot', 'deliveries', 'warehouse-distribution', 'alerts']) void qc.invalidateQueries({ queryKey: [key] })
  }
}

/** Name, code, phone and address of a customer, each one a direct link. */
export function CustomerContact({ customer, phone, address }: { customer: DepotCustomer; phone?: string | null; address?: string | null }) {
  const tel = phone || customer.phone
  const where = [address || customer.address, customer.city, customer.area?.name].filter(Boolean).join(', ')
  return (
    <div className="min-w-0">
      <Link className="font-semibold hover:underline" to={`/customers/${customer.id}`}><CustomerText customer={customer} /></Link>
      <div className="text-xs text-[var(--color-text-muted)]">
        {tel ? <a className="hover:underline" href={`tel:${tel}`}>{tel}</a> : 'No phone'}
        {customer.secondaryPhone ? <> · <a className="hover:underline" href={`tel:${customer.secondaryPhone}`}>{customer.secondaryPhone}</a></> : null}
        {' · '}{where || 'No address'}{customer.locationNotes ? ` (${customer.locationNotes})` : ''}
      </div>
    </div>
  )
}

/** "Ahmad (C-001), Sara (C-002) +3 more": who is inside, without opening it. */
export function CustomerNames({ customers, show = 3, total = customers.length }: { customers: Array<{ id: string; name: string; code: string }>; show?: number; total?: number }) {
  if (!customers.length) return null
  return <span>{customers.slice(0, show).map((c, i) => <Fragment key={`${c.id}-${i}`}>{i ? ', ' : ''}<CustomerText customer={c} /></Fragment>)}{total > show ? ` +${total - show} more` : ''}</span>
}

const RULES: Record<DepotCollection['rule'], { label: string; variant: StatusBadgeVariant }> = {
  REQUIRED: { label: 'Required', variant: 'warning' },
  PARTIAL: { label: 'Partial allowed', variant: 'partial' },
  WAIVED_NOW: { label: 'Waived for now', variant: 'neutral' },
  NOTHING_DUE: { label: 'Nothing to collect', variant: 'success' },
}

/** What the driver collects from this customer. Read only: the depot never changes it. */
export function CollectAmount({ collection }: { collection: DepotCollection }) {
  const r = RULES[collection.rule]
  return (
    <div className="flex items-center gap-2 text-sm">
      {Number(collection.amount) > 0 ? <span className="tabular-nums">Collect <b>{formatMoney(collection.amount, collection.currency)}</b></span> : null}
      <StatusBadge label={r.label} variant={r.variant} />
    </div>
  )
}

export function ReasonModal({ title, label, min, onClose, onSubmit }: { title: string; label: string; min: number; onClose: () => void; onSubmit: (reason: string) => void }) {
  const [reason, setReason] = useState('')
  return (
    <Modal open onClose={onClose} title={title}
      footer={<div className="flex justify-end gap-2"><Button variant="secondary" onClick={onClose}>Cancel</Button><Button disabled={reason.trim().length < min} onClick={() => onSubmit(reason.trim())}>Confirm</Button></div>}>
      <label className="flex flex-col gap-1 text-sm">{label}<textarea className={textareaClassName} rows={3} value={reason} onChange={(e) => setReason(e.target.value)} /></label>
    </Modal>
  )
}
