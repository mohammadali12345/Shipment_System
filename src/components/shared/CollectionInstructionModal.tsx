import { customerLabel } from '../../lib/customerLabel'
import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { opsApi } from '../../api/operationsFlow'
import type { ApiDeliveryListItem, CollectionInstruction } from '../../api/types'
import { useAuth } from '../../app/providers/AuthProvider'
import { useAsyncAction } from '../../hooks/useAsyncAction'
import { formatMoney } from '../../lib/formatters'
import { Button } from '../ui/Button'
import { inputClassName, textareaClassName } from '../ui/FormField'
import { Modal } from '../ui/Modal'

const OPTIONS: Array<{ value: CollectionInstruction | 'DEFAULT'; label: string; hint: string; reducing: boolean }> = [
  { value: 'DEFAULT', label: 'Shipping only (default)', hint: 'The driver collects the shipping still due; goods money stays on the account.', reducing: false },
  { value: 'FULL', label: 'Collect everything due', hint: 'Shipping and this shipment’s goods money. Must be collected before Delivered.', reducing: false },
  { value: 'PARTIAL_ALLOWED', label: 'Partial payment allowed', hint: 'The driver asks for everything due; the customer may pay part. The rest stays owed.', reducing: true },
  { value: 'SPECIAL_AMOUNT', label: 'Special amount', hint: 'An approved amount (not more than everything due). The rest stays owed.', reducing: true },
  { value: 'NONE_ON_ACCOUNT', label: 'Nothing now (on account)', hint: 'Deliver without collecting. Nothing is waived: the amount stays on the customer account.', reducing: true },
]

/**
 * What the driver collects at the door. Finance, Admin and dispatch see the full breakdown; the driver sees one amount.
 * Anything less than the full amount needs the customer-exceptions right and a reason (audited). The customer's debt
 * never changes here — only what is asked at the door.
 */
export function CollectionInstructionModal({ delivery, onClose }: { delivery: ApiDeliveryListItem; onClose: () => void }) {
  const { can } = useAuth()
  const qc = useQueryClient()
  const { run, loading } = useAsyncAction()
  const view = delivery.collection
  const [choice, setChoice] = useState<CollectionInstruction | 'DEFAULT'>(view?.instruction ?? 'DEFAULT')
  const [amount, setAmount] = useState(view?.instruction === 'SPECIAL_AMOUNT' ? view.toCollectNow : '')
  const [reason, setReason] = useState(view?.reason ?? '')
  const code = delivery.currency.code
  const canReduce = can('customers:override')
  const selected = OPTIONS.find((o) => o.value === choice)!
  const needsReason = selected.reducing
  const invalid = (needsReason && reason.trim().length < 3) || (choice === 'SPECIAL_AMOUNT' && !(Number(amount) > 0)) || (selected.reducing && !canReduce)

  const save = () => run(
    () => opsApi.setCollectionInstruction(delivery.id, { instruction: choice === 'DEFAULT' ? null : choice, amount: choice === 'SPECIAL_AMOUNT' ? amount : undefined, reason: reason.trim() || undefined }),
    'Collection instruction saved.',
  ).then(() => { void qc.invalidateQueries({ queryKey: ['deliveries'] }); onClose() }).catch(() => undefined)

  return (
    <Modal open onClose={onClose} title={`What the driver collects — ${delivery.deliveryNumber ?? ''}`} description={`${customerLabel(delivery.customer, '')} · ${delivery.shipment?.shipmentNumber ?? ''}`}
      footer={<div className="flex justify-end gap-2"><Button variant="secondary" onClick={onClose}>Cancel</Button><Button disabled={invalid || loading} onClick={save}>Save</Button></div>}>
      {view ? (
        <dl className="mb-3 grid grid-cols-2 gap-x-4 gap-y-1 rounded-[var(--radius-md)] bg-[var(--color-surface-muted)] p-3 text-[13px]" aria-label="Amounts due">
          <dt>Shipping still due</dt><dd className="text-right tabular-nums">{formatMoney(view.shippingLeft, code)}</dd>
          <dt>Goods money still owed (this shipment)</dt><dd className="text-right tabular-nums">{formatMoney(view.goodsLeft, code)}</dd>
          <dt className="font-semibold">Everything due now</dt><dd className="text-right font-semibold tabular-nums">{formatMoney(view.fullAmount, code)}</dd>
          <dt className="font-semibold">Driver is asked now</dt><dd className="text-right font-semibold tabular-nums">{formatMoney(view.toCollectNow, code)}</dd>
        </dl>
      ) : null}
      <div className="flex flex-col gap-2" role="radiogroup" aria-label="Collection instruction">
        {OPTIONS.map((o) => {
          const disabled = o.reducing && !canReduce
          return (
            <label key={o.value} className={`flex gap-2 rounded-[var(--radius-md)] border p-2.5 text-[13px] ${choice === o.value ? 'border-[var(--color-brand-link)] bg-[var(--color-info-bg)]' : 'border-[var(--color-border)]'} ${disabled ? 'opacity-50' : ''}`}>
              <input type="radio" name="instruction" disabled={disabled} checked={choice === o.value} onChange={() => setChoice(o.value)} />
              <span><b>{o.label}</b><span className="block text-[12px] text-[var(--color-text-muted)]">{o.hint}{disabled ? ' Needs a manager (customer exceptions right).' : ''}</span></span>
            </label>
          )
        })}
      </div>
      {choice === 'SPECIAL_AMOUNT' ? (
        <label className="mt-3 flex flex-col gap-1 text-[13px]">Approved amount ({code})
          <input className={inputClassName} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
        </label>
      ) : null}
      <label className="mt-3 flex flex-col gap-1 text-[13px]">Reason {needsReason ? '(required)' : '(optional)'}
        <textarea className={textareaClassName} rows={2} value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} />
      </label>
    </Modal>
  )
}
