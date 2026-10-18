import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { FileText, Plus } from 'lucide-react'
import { apiErrorMessage } from '../../api/client'
import { invoicesApi, type ApiInvoiceDraft, type ApiInvoiceListItem } from '../../api/invoices'
import { useApp } from '../../app/providers/AppProvider'
import { useAuth } from '../../app/providers/AuthProvider'
import { Button } from '../../components/ui/Button'
import { Card } from '../../components/ui/Card'
import { DataTable } from '../../components/ui/DataTable'
import { EmptyState } from '../../components/ui/EmptyState'
import { FormField, inputClassName } from '../../components/ui/FormField'
import { RightDrawer } from '../../components/ui/RightDrawer'
import { useAsyncAction } from '../../hooks/useAsyncAction'
import { formatDate, formatMoney } from '../../lib/formatters'
import { addAmounts } from '../../lib/decimalMath'
import { Modal } from '../../components/ui/Modal'
import { textareaClassName } from '../../components/ui/FormField'
import { mapApiStatus, apiShipmentStatusMap } from '../../lib/apiStatusMaps'

const key = (customerId: string) => ['invoices', customerId] as const

function newMutationId() {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `inv-${Date.now()}-${Math.random()}`
}

/** What the customer would see, in plain words. Shown before the invoice is saved. */
function DraftSummary({ draft }: { draft: ApiInvoiceDraft }) {
  const c = draft.currency
  const t = draft.totals
  const row = (label: string, value: string, bold = false) => (
    <div className={`flex justify-between gap-3 py-1 text-[13px] ${bold ? 'font-bold' : ''}`}>
      <span className="text-[var(--color-text-secondary)]">{label}</span>
      <span className="tabular-nums">{value}</span>
    </div>
  )
  const estimated = addAmounts(t.paidEstimatedShipping, t.paidEstimatedGoods)
  return (
    <div className="flex flex-col gap-3">
      <ul className="flex flex-col gap-2">
        {draft.shipments.map((s) => (
          <li key={s.shipmentId} className="rounded-[var(--radius-md)] border border-[var(--color-border)] p-3 text-[13px]">
            <div className="flex justify-between gap-3 font-semibold">
              <span>{s.shipmentNumber}{s.charged ? '' : ' (not charged yet)'}</span>
              <span className="tabular-nums">{formatMoney(s.total, c)}</span>
            </div>
            <p className="mt-0.5 text-[12px] text-[var(--color-text-muted)]">
              {s.method === 'AIR' ? 'Air' : 'Sea'} · {s.parcels} {s.parcels === 1 ? 'parcel' : 'parcels'} · {s.weightKg} kg × {s.ratePerKg} · {s.goodsType}
            </p>
            {s.goods ? (
              <p className="mt-1 text-[12px]">
                {s.goods.state === 'COMPANY_FUNDED'
                  ? `Goods ${s.goods.currency} ${s.goods.value}: customer paid ${s.goods.paidByCustomer}, we paid ${s.goods.fundedByCompany}, commission ${s.goods.commission} (${s.goods.commissionPercent}%). Customer owes ${formatMoney(s.goods.owed, c)} for goods.`
                  : s.goods.state === 'CUSTOMER_PAID_DIRECT'
                    ? `Goods ${s.goods.currency} ${s.goods.value}: paid by the customer to the merchant. Nothing owed to us.`
                    : `Goods ${s.goods.currency} ${s.goods.value}: goods payment not confirmed yet, not counted.`}
              </p>
            ) : null}
          </li>
        ))}
      </ul>
      <div className="rounded-[var(--radius-md)] bg-[var(--color-surface-muted)] p-3">
        {row('Shipping total', formatMoney(t.shippingTotal, c))}
        {Number(t.goodsOwed) > 0 ? row('Goods total (we paid + commission)', formatMoney(t.goodsOwed, c)) : null}
        {row('Invoice total', formatMoney(t.grandTotal, c), true)}
        {Number(t.paidRecorded) > 0 ? row('Payments recorded on these shipments', `-${formatMoney(t.paidRecorded, c)}`) : null}
        {estimated !== '0.00' ? row('Estimated from payments on the account (display only)', `-${formatMoney(estimated, c)}`) : null}
        {row('Remaining to collect', formatMoney(t.remaining, c), true)}
      </div>
      {draft.remarks.map((r) => (
        <p key={r} className="text-[12px] text-[var(--color-text-muted)]">{r}</p>
      ))}
    </div>
  )
}

function NewInvoiceDrawer({ open, onClose, customerId, replaces }: { open: boolean; onClose: () => void; customerId: string; replaces?: { id: string; invoiceNumber: string; shipmentIds: string[] } | null }) {
  const { showToast } = useApp()
  const queryClient = useQueryClient()
  const [selected, setSelected] = useState<string[]>([])
  const [notes, setNotes] = useState('')
  const [draft, setDraft] = useState<ApiInvoiceDraft | null>(null)
  const [mutationId, setMutationId] = useState(newMutationId)
  const shipments = useQuery({ queryKey: ['invoice-shipments', customerId], queryFn: ({ signal }) => invoicesApi.shipments(customerId, signal), enabled: open })

  useEffect(() => {
    if (open) {
      setSelected(replaces?.shipmentIds ?? [])
      setNotes('')
      setDraft(null)
      setMutationId(newMutationId())
    }
  }, [open, replaces])

  const preview = useMutation({
    mutationFn: () => invoicesApi.preview({ customerId, shipmentIds: selected, notes: notes.trim() || undefined }),
    onSuccess: setDraft,
    onError: (e) => showToast(apiErrorMessage(e, 'Could not prepare the invoice.'), 'error'),
  })
  const issue = useMutation({
    mutationFn: () => invoicesApi.issue({ customerId, shipmentIds: selected, notes: notes.trim() || undefined, clientMutationId: mutationId, replacesInvoiceId: replaces?.id }),
    onSuccess: async (saved) => {
      await queryClient.invalidateQueries({ queryKey: key(customerId) })
      showToast(`Invoice ${saved.invoiceNumber} saved.`, 'success')
      onClose()
    },
    onError: (e) => showToast(apiErrorMessage(e, 'Could not save the invoice.'), 'error'),
  })

  const toggle = (id: string) => {
    setDraft(null)
    setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]))
  }
  const rows = shipments.data ?? []

  return (
    <RightDrawer
      open={open}
      onClose={onClose}
      title={replaces ? `Replace ${replaces.invoiceNumber}` : 'New Invoice'}
      subtitle={replaces ? 'The same shipments are selected. Check the invoice, then save it as the replacement.' : 'Choose the shipments, check the invoice, then save it.'}
      width="wide"
      footer={
        <div className="flex w-full flex-wrap items-center justify-end gap-2">
          <Button variant="secondary" onClick={onClose} disabled={issue.isPending}>Cancel</Button>
          <Button variant="secondary" disabled={selected.length === 0 || preview.isPending} loading={preview.isPending} onClick={() => preview.mutate()}>
            Check Invoice
          </Button>
          <Button disabled={!draft || issue.isPending} loading={issue.isPending} onClick={() => issue.mutate()}>
            Save Invoice
          </Button>
        </div>
      }
    >
      <div className="flex flex-col gap-4">
        {shipments.isLoading ? <p className="text-[13px] text-[var(--color-text-muted)]">Loading shipments…</p> : null}
        {shipments.isError ? <p className="text-[13px] text-[var(--color-danger-text)]">{apiErrorMessage(shipments.error, 'Could not load shipments.')}</p> : null}
        {!shipments.isLoading && rows.length === 0 ? <p className="text-[13px] text-[var(--color-text-muted)]">This customer has no shipments to invoice yet.</p> : null}
        <ul className="flex flex-col gap-1.5">
          {rows.map((s) => (
            <li key={s.id}>
              <label className="flex cursor-pointer items-start gap-3 rounded-[var(--radius-md)] border border-[var(--color-border)] p-3 text-[13px] hover:bg-[var(--color-surface-muted)]">
                <input type="checkbox" className="mt-0.5 size-4 shrink-0" style={{ width: 16, minWidth: 16 }} checked={selected.includes(s.id)} onChange={() => toggle(s.id)} />
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap justify-between gap-2 font-semibold">
                    <span>{s.shipmentNumber}</span>
                    <span className="tabular-nums">{formatMoney(s.finalShippingCharge, s.shippingCurrency.code)}</span>
                  </span>
                  <span className="block text-[12px] text-[var(--color-text-muted)]">
                    {formatDate(s.createdAt)} · {s.method === 'AIR' ? 'Air' : 'Sea'} · {s.parcels} {s.parcels === 1 ? 'parcel' : 'parcels'} · {mapApiStatus(apiShipmentStatusMap, s.status).label}
                    {s.onInvoices.length ? ` · already on ${s.onInvoices.join(', ')}` : ''}
                    {s.onVoidInvoices?.length ? ` · was on ${s.onVoidInvoices.join(', ')} (void)` : ''}
                  </span>
                </span>
              </label>
            </li>
          ))}
        </ul>
        <FormField label="Note on the invoice" hint="Optional">
          <input className={inputClassName} value={notes} maxLength={500} onChange={(e) => { setNotes(e.target.value); setDraft(null) }} />
        </FormField>
        {draft ? <DraftSummary draft={draft} /> : selected.length > 0 ? <p className="text-[12px] text-[var(--color-text-muted)]">Press "Check Invoice" to see the invoice before saving it.</p> : null}
        <p className="text-[12px] text-[var(--color-text-muted)]">
          A saved invoice cannot be changed. Saving it does not add or remove any money.
        </p>
      </div>
    </RightDrawer>
  )
}

function VoidInvoiceModal({ invoice, customerId, onClose, onVoided }: { invoice: ApiInvoiceListItem | null; customerId: string; onClose: () => void; onVoided: (invoice: ApiInvoiceListItem) => void }) {
  const { showToast } = useApp()
  const queryClient = useQueryClient()
  const [reason, setReason] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [replace, setReplace] = useState(true)
  useEffect(() => {
    if (invoice) {
      setReason('')
      setError(null)
      setReplace(true)
    }
  }, [invoice])
  const voidIt = useMutation({
    mutationFn: () => invoicesApi.voidInvoice(invoice!.id, reason.trim()),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: key(customerId) })
      await queryClient.invalidateQueries({ queryKey: ['invoice-shipments', customerId] })
      showToast(`Invoice ${invoice!.invoiceNumber} is now void.`, 'success')
      if (replace) onVoided(invoice!)
      onClose()
    },
    onError: (e) => setError(apiErrorMessage(e, 'Could not void the invoice.')),
  })
  if (!invoice) return null
  return (
    <Modal
      open
      onClose={onClose}
      title={`Void ${invoice.invoiceNumber}?`}
      description="The invoice stays in the list marked VOID and its saved copy is not changed. No payment or balance is changed. A void cannot be undone."
      mobileSheet
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={voidIt.isPending}>Keep it</Button>
          <Button
            variant="danger"
            disabled={voidIt.isPending}
            onClick={() => {
              if (reason.trim().length < 5) return setError('Write why it is being voided (at least 5 characters).')
              setError(null)
              voidIt.mutate()
            }}
          >
            {voidIt.isPending ? 'Voiding…' : 'Void invoice'}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <FormField label="Why is it being voided?" required error={error ?? undefined}>
          <textarea className={textareaClassName} rows={3} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} disabled={voidIt.isPending} autoFocus />
        </FormField>
        <label className="flex items-center gap-2 text-[13px]">
          <input type="checkbox" checked={replace} onChange={(e) => setReplace(e.target.checked)} />
          Then prepare a replacement invoice for the same shipments
        </label>
      </div>
    </Modal>
  )
}

export function InvoicesPanel({ customerId }: { customerId: string }) {
  const { can } = useAuth()
  const { run } = useAsyncAction()
  const [open, setOpen] = useState(false)
  const [voidTarget, setVoidTarget] = useState<ApiInvoiceListItem | null>(null)
  const [replaces, setReplaces] = useState<ApiInvoiceListItem | null>(null)
  const list = useQuery({ queryKey: key(customerId), queryFn: ({ signal }) => invoicesApi.list(customerId, signal) })
  const rows = list.data ?? []

  return (
    <section className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-[15px] font-bold">Invoices</h2>
        {can('invoices:write') ? (
          <Button icon={<Plus className="size-4" />} onClick={() => setOpen(true)}>New Invoice</Button>
        ) : null}
      </div>
      {list.isError ? <p className="text-[13px] text-[var(--color-danger-text)]">{apiErrorMessage(list.error, 'Could not load invoices.')}</p> : null}
      {!list.isLoading && rows.length === 0 && !list.isError ? (
        <EmptyState icon={FileText} title="No invoices yet" message="Saved invoices for this customer show here. You can download them or print them any time." accent="ops" className="py-10" />
      ) : null}
      {rows.length > 0 ? (
        <Card accent="ops" className="overflow-hidden">
          <DataTable>
            <table className="ui-table min-w-[640px]">
              <thead>
                <tr>
                  <th className="text-left">Invoice</th>
                  <th className="text-left">Date</th>
                  <th className="text-right">Shipments</th>
                  <th className="text-right">Total</th>
                  <th className="text-right">Remaining when saved</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {rows.map((i) => (
                  <tr key={i.id}>
                    <td className="font-semibold">
                      {i.invoiceNumber}
                      {i.status === 'VOID' ? (
                        <span className="ml-2 rounded-[var(--radius-xs)] bg-[var(--color-danger-bg)] px-1.5 py-0.5 text-[11px] font-bold text-[var(--color-danger-text)]">VOID</span>
                      ) : null}
                      {i.replacedBy ? <span className="block text-[11px] font-normal text-[var(--color-text-muted)]">Replaced by {i.replacedBy.invoiceNumber}</span> : null}
                      {i.replaces ? <span className="block text-[11px] font-normal text-[var(--color-text-muted)]">Replaces {i.replaces.invoiceNumber}</span> : null}
                      {i.status === 'VOID' && i.voidReason ? <span className="block max-w-[260px] text-[11px] font-normal text-[var(--color-text-muted)]">Void: {i.voidReason}</span> : null}
                    </td>
                    <td>{formatDate(i.issuedAt)}</td>
                    <td className="text-right tabular-nums">{i.shipmentCount}</td>
                    <td className="text-right tabular-nums">{formatMoney(i.totalAmount, i.currencyCode)}</td>
                    <td className="text-right tabular-nums">{formatMoney(i.remainingAmount, i.currencyCode)}</td>
                    <td>
                      <div className="flex justify-end gap-2">
                        <Button size="sm" variant="secondary" onClick={() => run(() => invoicesApi.downloadPdf(i.id, i.invoiceNumber), 'Invoice PDF downloaded.')}>Download PDF</Button>
                        <Button size="sm" variant="secondary" onClick={() => run(() => invoicesApi.printPdf(i.id, i.invoiceNumber), 'Invoice opened for print.')}>Print</Button>
                        {i.status === 'ISSUED' && can('invoices:void') ? (
                          <Button size="sm" variant="secondary" onClick={() => setVoidTarget(i)}>Void…</Button>
                        ) : null}
                        {i.status === 'VOID' && !i.replacedBy && can('invoices:write') ? (
                          <Button size="sm" variant="secondary" onClick={() => setReplaces(i)}>Replace…</Button>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </DataTable>
        </Card>
      ) : null}
      <NewInvoiceDrawer open={open || replaces !== null} onClose={() => { setOpen(false); setReplaces(null) }} customerId={customerId} replaces={replaces} />
      <VoidInvoiceModal invoice={voidTarget} customerId={customerId} onClose={() => setVoidTarget(null)} onVoided={(v) => setReplaces(v)} />
    </section>
  )
}
