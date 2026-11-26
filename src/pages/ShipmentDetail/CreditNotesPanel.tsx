import { useQueryClient } from '@tanstack/react-query'
import { useCallback, useEffect, useState } from 'react'
import { apiErrorMessage } from '../../api/client'
import { creditNotesApi, type ApiCreditNote } from '../../api/creditNotes'
import { useApp } from '../../app/providers/AppProvider'
import { useAuth } from '../../app/providers/AuthProvider'
import { Button } from '../../components/ui/Button'
import { SectionHeading } from '../../components/ui/Card'
import { Modal } from '../../components/ui/Modal'
import { DetailCard } from '../../components/forms/SelectedEntityPreview'
import { formatDateTime, formatMoney } from '../../lib/formatters'

const CATEGORY: Record<string, string> = {
  CANCELLED: 'Cancelled parcel',
  RETURNED: 'Returned parcel',
  EXCEPTIONAL_DELIVERED: 'Delivered parcel (exception)',
}

/**
 * Shipping credit notes on one shipment (owner decisions 25 Nov 2026): Admin and Owner issue them on a cancelled or
 * returned parcel, or as an exception on a delivered one, with a reason; each is its own document (CN-…) linked to the
 * original invoice, and can be reversed only as a mistake, with a reason. Driver compensation for a cancelled /
 * returned delivery is also granted here (Admin/Owner, once).
 */
export function CreditNotesPanel({ shipmentId, delivery, onChanged }: {
  shipmentId: string
  delivery: { id: string; deliveryStatus: string; amountDue?: string; driverId?: string | null } | null
  onChanged?: () => void
}) {
  const { role } = useAuth()
  const { showToast } = useApp()
  // Money changed: refresh every balance, door amount, order and cashbox shown anywhere (not just this panel).
  const queryClient = useQueryClient()
  const canIssue = role === 'ADMIN' || role === 'OWNER'
  const [notes, setNotes] = useState<ApiCreditNote[]>([])
  const [open, setOpen] = useState<null | 'issue' | 'reverse' | 'compensation'>(null)
  const [target, setTarget] = useState<ApiCreditNote | null>(null)
  const [amount, setAmount] = useState('')
  const [reason, setReason] = useState('')
  const [exceptional, setExceptional] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    try { setNotes((await creditNotesApi.list(shipmentId)).data) } catch { setNotes([]) }
  }, [shipmentId])
  useEffect(() => { void load() }, [load])

  const status = delivery?.deliveryStatus ?? ''
  const eligible = status === 'CANCELLED' || status === 'RETURNED' || status === 'DELIVERED'
  const closed = status === 'CANCELLED' || status === 'RETURNED'
  if (!delivery || (!eligible && notes.length === 0)) return null

  const reset = () => { setOpen(null); setTarget(null); setAmount(''); setReason(''); setExceptional(false); setError(null) }
  const run = async (fn: () => Promise<unknown>, done: string) => {
    setBusy(true); setError(null)
    try { await fn(); showToast(done, 'success'); reset(); await load(); void queryClient.invalidateQueries(); onChanged?.() } catch (e) { setError(apiErrorMessage(e, 'That was refused.')) } finally { setBusy(false) }
  }

  return (
    <DetailCard>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <SectionHeading label="Credit notes (shipping)" accent="finance" />
        {canIssue && eligible ? (
          <div className="flex gap-2">
            <Button size="sm" variant="secondary" onClick={() => { reset(); setOpen('issue') }}>Issue credit note</Button>
            {closed && delivery.driverId ? <Button size="sm" variant="secondary" onClick={() => { reset(); setOpen('compensation') }}>Driver compensation</Button> : null}
          </div>
        ) : null}
      </div>
      {notes.length === 0 ? (
        <p className="mt-2 text-[13px] text-[var(--color-text-muted)]">No credit note on this shipment.</p>
      ) : (
        <ul className="mt-3 flex flex-col gap-2">
          {notes.map((n) => (
            <li key={n.id} className="rounded-[var(--radius-md)] border border-[var(--color-border)] p-3 text-[13px]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold">{n.number} · {formatMoney(n.amount, n.currencyCode)}{n.reversed ? ' · cancelled' : ''}</span>
                <span className="flex gap-2">
                  <Button size="sm" variant="secondary" onClick={() => void creditNotesApi.downloadPdf(n.id, n.number)}>PDF</Button>
                  {canIssue && !n.reversed ? <Button size="sm" variant="secondary" onClick={() => { reset(); setTarget(n); setOpen('reverse') }}>Reverse</Button> : null}
                </span>
              </div>
              <p className="mt-1 text-[12px] text-[var(--color-text-secondary)]">
                {CATEGORY[n.category ?? ''] ?? ''} · {n.reason} · {n.invoiceNumber ? `invoice ${n.invoiceNumber}` : 'not invoiced yet'} · {n.issuedBy?.name ?? ''}, {formatDateTime(n.issuedAt)}
              </p>
              {n.reversal ? <p className="mt-0.5 text-[12px] text-[var(--color-text-muted)]">Reversed: {n.reversal.reason}</p> : null}
            </li>
          ))}
        </ul>
      )}

      <Modal
        open={open !== null}
        onClose={reset}
        title={open === 'issue' ? 'Issue a shipping credit note' : open === 'reverse' ? `Reverse ${target?.number ?? ''}` : 'Driver compensation'}
        description={open === 'issue'
          ? 'Lowers the shipping charged on this shipment. If it was already paid, the amount stays on the customer account as credit (no cash is paid out).'
          : open === 'reverse' ? 'Only for a credit note entered by mistake. The shipping charge becomes owed again.'
          : 'A cancelled or returned delivery earns the driver nothing automatically. Grant a compensation only as an exception.'}
        footer={(
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={reset} disabled={busy}>Cancel</Button>
            <Button
              disabled={busy}
              onClick={() => {
                if (open === 'issue') void run(() => creditNotesApi.issue(shipmentId, { amount, reason, exceptional: status === 'DELIVERED' ? exceptional : undefined }), 'Credit note issued.')
                else if (open === 'reverse' && target) void run(() => creditNotesApi.reverse(shipmentId, target.id, reason), 'Credit note reversed.')
                else if (open === 'compensation') void run(() => creditNotesApi.driverCompensation(delivery.id, { amount, reason }), 'Driver compensation recorded.')
              }}
            >
              {open === 'issue' ? 'Issue credit note' : open === 'reverse' ? 'Reverse' : 'Grant compensation'}
            </Button>
          </div>
        )}
      >
        <div className="flex flex-col gap-3 text-[13px]">
          {open !== 'reverse' ? (
            <label className="flex flex-col gap-1">
              <span className="font-semibold">Amount</span>
              <input name="amount" value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="decimal" placeholder="0.00" className="rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2" />
            </label>
          ) : null}
          <label className="flex flex-col gap-1">
            <span className="font-semibold">Reason</span>
            <textarea name="reason" value={reason} onChange={(e) => setReason(e.target.value)} rows={2} className="rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2" />
          </label>
          {open === 'issue' && status === 'DELIVERED' ? (
            <label className="flex items-start gap-2">
              <input type="checkbox" checked={exceptional} onChange={(e) => setExceptional(e.target.checked)} className="mt-0.5" />
              <span>This parcel was delivered: I confirm this is an exceptional credit (Admin/Owner approval).</span>
            </label>
          ) : null}
          {error ? <p role="alert" className="text-[var(--color-danger-text)]">{error}</p> : null}
        </div>
      </Modal>
    </DetailCard>
  )
}
