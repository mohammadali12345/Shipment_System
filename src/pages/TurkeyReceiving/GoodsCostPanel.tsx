import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { opsApi } from '../../api/operationsFlow'
import type { ApiReceivingDetail } from '../../api/types'
import { useAuth } from '../../app/providers/AuthProvider'
import { Button } from '../../components/ui/Button'
import { inputClassName, selectClassName, textareaClassName } from '../../components/ui/FormField'
import { Modal } from '../../components/ui/Modal'
import { useAsyncAction } from '../../hooks/useAsyncAction'
import { formatDate, formatMoney } from '../../lib/formatters'
import { newClientMutationId } from '../../api/client'

/**
 * Additional goods cost on goods the company funds: the merchant charged more than recorded. Charged to the customer
 * of the chosen line only (no cross-charging on a shared carton), owed to the merchant, no commission added. Finance
 * reverses it from the ledger if it was a mistake.
 */
export function GoodsCostPanel({ receiving }: { receiving: ApiReceivingDetail }) {
  const { can } = useAuth()
  const qc = useQueryClient()
  const [open, setOpen] = useState(false)
  const funded = Boolean(receiving.goodsPostedAt) && receiving.goodsResponsibility === 'COMPANY_ADVANCES'
  const { data } = useQuery({ queryKey: ['goods-costs', receiving.id], queryFn: ({ signal }) => opsApi.goodsCosts(receiving.id, signal), enabled: funded })
  if (!funded) return null
  const rows = data?.data ?? []
  const code = receiving.goodsCurrency?.code ?? ''
  const lineLabel = (id: string | null) => {
    const l = receiving.lines?.find((x) => x.id === id)
    return l ? `${l.customer.code} ${l.customer.name}` : receiving.customer.name
  }
  return (
    <div className="flex flex-col gap-1.5 border-b border-[var(--color-border)] py-2.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-semibold tracking-wide text-[var(--color-text-muted)] uppercase">Additional goods costs</span>
        {can('receiving:write') ? <Button size="sm" variant="secondary" onClick={() => setOpen(true)}>Add cost</Button> : null}
      </div>
      {rows.length === 0 ? <p className="text-[12.5px] text-[var(--color-text-muted)]">None. Add one when the merchant's real price is higher than recorded.</p> : (
        <ul className="flex flex-col gap-1 text-[12.5px]">
          {rows.map((r) => (
            <li key={r.id} className={r.reversedAt ? 'line-through opacity-60' : ''}>
              <b>{r.adjustmentNumber}</b> · {formatMoney(r.amount, code)} · {lineLabel(r.receivingLineId)} · {r.reason}{r.reference ? ` · ref ${r.reference}` : ''} · {formatDate(r.createdAt)}{r.reversedAt ? ' (reversed)' : ''}
            </li>
          ))}
        </ul>
      )}
      {open ? <AddCostModal receiving={receiving} onClose={() => setOpen(false)} onDone={() => { setOpen(false); for (const k of [['goods-costs', receiving.id], ['receiving'], ['receivings'], ['customer'], ['customer-money']]) void qc.invalidateQueries({ queryKey: k }) }} /> : null}
    </div>
  )
}

function AddCostModal({ receiving, onClose, onDone }: { receiving: ApiReceivingDetail; onClose: () => void; onDone: () => void }) {
  const { run, loading } = useAsyncAction()
  const lines = receiving.lines ?? []
  const shared = new Set(lines.map((l) => l.customerId)).size > 1
  const [lineId, setLineId] = useState(shared ? '' : (lines[0]?.id ?? ''))
  const [amount, setAmount] = useState('')
  const [reason, setReason] = useState('')
  const [reference, setReference] = useState('')
  const [key] = useState(() => newClientMutationId())
  const code = receiving.goodsCurrency?.code ?? ''
  const invalid = !(Number(amount) > 0) || reason.trim().length < 3 || (shared && !lineId)
  return (
    <Modal open onClose={onClose} title={`Additional goods cost — ${receiving.receivingNumber}`} description={`Merchant: ${receiving.merchant.name}. Charged to the customer as goods (no commission) and owed to the merchant.`}
      footer={<div className="flex justify-end gap-2"><Button variant="secondary" onClick={onClose}>Cancel</Button><Button disabled={invalid || loading} onClick={() => run(() => opsApi.addGoodsCost(receiving.id, { amount, reason: reason.trim(), reference: reference.trim() || null, receivingLineId: lineId || null, clientMutationId: key }), 'Additional cost recorded.').then(onDone).catch(() => undefined)}>Record cost</Button></div>}>
      <div className="grid gap-3 sm:grid-cols-2">
        {shared ? (
          <label className="flex flex-col gap-1 text-[13px] sm:col-span-2">Whose goods (shared carton)
            <select className={selectClassName} value={lineId} onChange={(e) => setLineId(e.target.value)}>
              <option value="">Choose the line…</option>
              {lines.map((l) => <option key={l.id} value={l.id}>{l.customer.code} {l.customer.name}{l.description ? ` — ${l.description}` : ''}</option>)}
            </select>
          </label>
        ) : null}
        <label className="flex flex-col gap-1 text-[13px]">Extra amount ({code})<input className={inputClassName} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} /></label>
        <label className="flex flex-col gap-1 text-[13px]">Merchant invoice / reference<input className={inputClassName} value={reference} onChange={(e) => setReference(e.target.value)} /></label>
        <label className="flex flex-col gap-1 text-[13px] sm:col-span-2">Reason<textarea className={textareaClassName} rows={2} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. the merchant's final invoice was higher" /></label>
      </div>
    </Modal>
  )
}
