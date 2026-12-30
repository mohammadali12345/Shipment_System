import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { apiErrorMessage } from '../../api/client'
import { portalAdminApi, type PaymentNotice } from '../../api/portal'
import { useApp } from '../../app/providers/AppProvider'
import { useAuth } from '../../app/providers/AuthProvider'
import { CustomerText } from '../../components/shared/CustomerText'
import { Button } from '../../components/ui/Button'
import { EmptyState } from '../../components/ui/EmptyState'
import { FormField, inputClassName } from '../../components/ui/FormField'
import { Modal } from '../../components/ui/Modal'
import { Segmented } from '../../components/ui/Segmented'
import { TableSkeleton } from '../../components/ui/Skeleton'
import { StatusBadge } from '../../components/ui/StatusBadge'
import { useCashboxes } from '../../hooks/queries/useCashboxes'
import { formatDate, formatDateTime, formatMoney } from '../../lib/formatters'

type Status = 'PENDING' | 'CONFIRMED' | 'REJECTED'

/** Payments customers told us about on their page. Confirming records the real payment; nothing moves before. */
export function PaymentNoticesPage() {
  const [status, setStatus] = useState<Status>('PENDING')
  const [confirming, setConfirming] = useState<PaymentNotice | null>(null)
  const [rejecting, setRejecting] = useState<PaymentNotice | null>(null)
  const { can } = useAuth()
  const q = useQuery({ queryKey: ['payment-notices', status], queryFn: ({ signal }) => portalAdminApi.notices({ status }, signal), refetchInterval: 60_000 })
  const rows = q.data?.data ?? []
  return (
    <div className="flex flex-col gap-4">
      <Segmented label="Show" value={status} onChange={setStatus} options={[{ value: 'PENDING', label: 'To check', count: q.data?.pending }, { value: 'CONFIRMED', label: 'Confirmed' }, { value: 'REJECTED', label: 'Rejected' }]} />
      {q.isLoading ? <TableSkeleton rows={4} /> : rows.length === 0 ? <EmptyState title="Nothing here" message={status === 'PENDING' ? 'No payment waits to be checked.' : 'No payments.'} accent="finance" /> : (
        <div className="ui-card overflow-x-auto">
          <table className="w-full min-w-[760px] text-sm">
            <thead className="text-left text-[11.5px] uppercase text-[var(--color-text-muted)]"><tr><th className="p-3">Customer</th><th className="p-3">Amount</th><th className="p-3">How</th><th className="p-3">Paid on</th><th className="p-3">Sent</th><th className="p-3">{status === 'PENDING' ? '' : 'Checked'}</th></tr></thead>
            <tbody>{rows.map((n) => (
              <tr key={n.id} className="border-t border-[var(--color-border)]">
                <td className="p-3">{n.customer ? <Link className="font-semibold hover:underline" to={`/customers/${n.customer.id}`}><CustomerText customer={n.customer} /></Link> : '—'}</td>
                <td className="p-3 font-bold">{formatMoney(n.amount, n.currency)}</td>
                <td className="p-3">{n.method}{n.reference ? <span className="block text-xs text-[var(--color-text-muted)]">Ref: {n.reference}</span> : null}{n.note ? <span className="block text-xs text-[var(--color-text-muted)]">{n.note}</span> : null}</td>
                <td className="p-3">{formatDate(n.paidOn)}</td>
                <td className="p-3 text-xs">{formatDateTime(n.createdAt)}</td>
                <td className="p-3">{status === 'PENDING' ? (can('finance:write') ? <span className="flex justify-end gap-2"><Button size="sm" onClick={() => setConfirming(n)}>Money received</Button><Button size="sm" variant="secondary" onClick={() => setRejecting(n)}>Not received</Button></span> : null)
                  : <span className="text-xs"><StatusBadge label={n.status === 'CONFIRMED' ? 'Confirmed' : 'Rejected'} variant={n.status === 'CONFIRMED' ? 'success' : 'danger'} /> {n.reviewedBy} · {formatDateTime(n.reviewedAt)}{n.reviewNote ? ` · ${n.reviewNote}` : ''}</span>}</td>
              </tr>))}</tbody>
          </table>
        </div>
      )}
      {confirming ? <ConfirmNotice notice={confirming} onClose={() => setConfirming(null)} /> : null}
      {rejecting ? <RejectNotice notice={rejecting} onClose={() => setRejecting(null)} /> : null}
    </div>
  )
}

function ConfirmNotice({ notice: n, onClose }: { notice: PaymentNotice; onClose: () => void }) {
  const { showToast } = useApp()
  const qc = useQueryClient()
  const boxes = (useCashboxes({ purpose: 'CUSTOMER_PAYS' }).data?.data ?? []).filter((b) => b.currency.code === n.currency)
  const [form, setForm] = useState({ amount: n.amount, appliesTo: 'SHIPPING' as 'SHIPPING' | 'GOODS', cashboxAccountId: '', note: '' })
  const boxId = form.cashboxAccountId || boxes[0]?.id
  const save = useMutation({
    mutationFn: () => portalAdminApi.confirm(n.id, { appliesTo: form.appliesTo, amount: form.amount, cashboxAccountId: boxId, note: form.note || undefined }),
    onSuccess: () => { showToast('Payment recorded on the customer account.', 'success'); void qc.invalidateQueries({ queryKey: ['payment-notices'] }); void qc.invalidateQueries({ queryKey: ['customers'] }); onClose() },
    onError: (e) => showToast(apiErrorMessage(e, 'The payment could not be recorded.'), 'error'),
  })
  return (
    <Modal open onClose={onClose} title={`Money received from ${n.customer?.name ?? 'the customer'}?`} description="This records the payment on the customer account, exactly like Record Payment."
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={save.isPending} onClick={() => save.mutate()}>Record payment</Button></>}>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <FormField label={`Amount received (${n.currency})`} required hint={`The customer said ${formatMoney(n.amount, n.currency)}`}><input className={inputClassName} value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} inputMode="decimal" /></FormField>
        <FormField label="For" required><select className={inputClassName} value={form.appliesTo} onChange={(e) => setForm({ ...form, appliesTo: e.target.value as 'SHIPPING' | 'GOODS' })}><option value="SHIPPING">Shipping</option><option value="GOODS">Goods</option></select></FormField>
        <FormField label="Into cashbox" hint="Customers always pay into the Lebanon cashbox." className="sm:col-span-2"><select className={inputClassName} value={boxId ?? ''} onChange={(e) => setForm({ ...form, cashboxAccountId: e.target.value })}>{boxes.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></FormField>
        <FormField label="Note" className="sm:col-span-2"><input className={inputClassName} value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} maxLength={300} /></FormField>
      </div>
    </Modal>
  )
}

function RejectNotice({ notice: n, onClose }: { notice: PaymentNotice; onClose: () => void }) {
  const { showToast } = useApp()
  const qc = useQueryClient()
  const [reason, setReason] = useState('')
  const save = useMutation({
    mutationFn: () => portalAdminApi.reject(n.id, reason),
    onSuccess: () => { showToast('The customer will see that the payment was not found.', 'success'); void qc.invalidateQueries({ queryKey: ['payment-notices'] }); onClose() },
    onError: (e) => showToast(apiErrorMessage(e, 'Could not save.'), 'error'),
  })
  return (
    <Modal open onClose={onClose} title="Payment not received" description="The customer sees this reason on their page."
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button variant="danger" disabled={reason.trim().length < 3} loading={save.isPending} onClick={() => save.mutate()}>Save</Button></>}>
      <FormField label="Reason" required><input className={inputClassName} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. No transfer with this reference" maxLength={300} /></FormField>
    </Modal>
  )
}
