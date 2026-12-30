import { customerLabel } from '../../lib/customerLabel'
import { useEffect, useState } from 'react'
import { apiErrorMessage } from '../../api/client'
import type { BulkConfirmResult } from '../../api/receivings'
import type { ApiReceivingListItem } from '../../api/types'
import { useApp } from '../../app/providers/AppProvider'
import { FormField, inputClassName } from '../../components/ui/FormField'
import { Modal } from '../../components/ui/Modal'
import { ModalFooter } from '../../components/ui/ModalFooter'
import { useGoodsCommission, useTransferFee } from '../../hooks/queries/useMasterData'
import { useBulkConfirmReceivings } from '../../hooks/queries/useReceivings'
import { parseWeightInput, weightInputError } from '../../lib/weightInput'

export type BulkConfirmMode = 'weight' | 'goods'

/** An entry still needs its weight confirmed. */
export const needsWeight = (r: ApiReceivingListItem) => r.status === 'INCOMPLETE'
/** An entry still needs "who pays the merchant" confirmed (its goods money is not posted yet). */
export const needsGoodsConfirmation = (r: ApiReceivingListItem) => !r.goodsPostedAt && !r.noGoodsValue && Number(r.goodsInvoiceValue) > 0

/**
 * Confirms several goods entries together. Each entry keeps its own values, is checked on its own by the server,
 * and the result is shown per entry: confirmed ones are saved even if others are refused. Nothing is merged.
 */
export function BulkConfirmModal({
  mode,
  rows,
  onClose,
  onDone,
}: {
  mode: BulkConfirmMode | null
  rows: ApiReceivingListItem[]
  onClose: () => void
  /** Called with the ids that were confirmed, so the page can unselect them. */
  onDone: (confirmedIds: string[]) => void
}) {
  const { showToast } = useApp()
  const { weight, goods } = useBulkConfirmReceivings()
  const commission = useGoodsCommission()
  const fee = useTransferFee()
  const [weights, setWeights] = useState<Record<string, string>>({})
  const [weightErrors, setWeightErrors] = useState<Record<string, string>>({})
  const [responsibility, setResponsibility] = useState<'CUSTOMER_DIRECT' | 'COMPANY_ADVANCES' | ''>('')
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<BulkConfirmResult | null>(null)
  // The rows as they were when the modal opened: the selection and the list change once entries are confirmed.
  const [snapshot, setSnapshot] = useState<ApiReceivingListItem[]>([])

  useEffect(() => {
    if (mode) {
      setSnapshot(rows)
      setWeights({})
      setWeightErrors({})
      setResponsibility('')
      setError(null)
      setResult(null)
    }
  }, [mode]) // only when it opens: `rows` changes as entries get confirmed

  const entries = snapshot.filter(mode === 'weight' ? needsWeight : needsGoodsConfirmation)
  const busy = weight.isPending || goods.isPending
  const label = (id: string) => {
    const r = snapshot.find((x) => x.id === id)
    return r ? `${r.receivingNumber} · ${customerLabel(r.customer)}` : id
  }

  const finish = (res: BulkConfirmResult) => {
    setResult(res)
    onDone(res.results.filter((r) => r.ok).map((r) => r.id))
    if (res.failed === 0) {
      showToast(`${res.confirmed} goods ${res.confirmed === 1 ? 'entry' : 'entries'} confirmed.`, 'success')
      onClose()
    } else {
      showToast(`${res.confirmed} confirmed, ${res.failed} not confirmed. See the reasons below.`, 'info')
    }
  }

  const submit = async () => {
    setError(null)
    try {
      if (mode === 'weight') {
        const errs: Record<string, string> = {}
        for (const r of entries) {
          const e = weightInputError(weights[r.id])
          if (e) errs[r.id] = e
        }
        setWeightErrors(errs)
        if (Object.keys(errs).length > 0) return setError('Enter a valid weight for every selected entry.')
        finish(await weight.mutateAsync(entries.map((r) => ({ id: r.id, weightKg: parseWeightInput(weights[r.id])! }))))
      } else {
        if (!responsibility) return setError('Choose who deals with the merchant.')
        if (responsibility === 'COMPANY_ADVANCES' && (commission.data?.percent == null || fee.data?.percent == null)) return setError('The standard commission and transfer fee are still loading. Try again in a moment.')
        // Acceptance audit D8: send the standard commission the screen announces; the API treats a missing percent
        // as 0%, so bulk "We pay the merchant" used to charge no commission at all.
        finish(await goods.mutateAsync({ ids: entries.map((r) => r.id), responsibility, ...(responsibility === 'COMPANY_ADVANCES' ? { commissionPercent: commission.data?.percent, transferFeePercent: fee.data?.percent } : {}) }))
      }
    } catch (err) {
      setError(apiErrorMessage(err, 'Could not confirm the selected entries.'))
    }
  }

  const choice = (value: 'CUSTOMER_DIRECT' | 'COMPANY_ADVANCES', title: string, text: string) => (
    <button
      type="button"
      onClick={() => setResponsibility(value)}
      className={`rounded-[var(--radius-md)] border p-3 text-left text-[13px] ${responsibility === value ? 'border-[var(--color-brand-link)] bg-[var(--color-info-bg)]' : 'border-[var(--color-border)]'}`}
    >
      <span className="block font-semibold">{title}</span>
      <span className="text-[var(--color-text-secondary)]">{text}</span>
    </button>
  )

  return (
    <Modal
      open={mode !== null}
      onClose={busy ? () => {} : onClose}
      title={mode === 'weight' ? `Confirm weight · ${entries.length} selected` : `Confirm who pays the merchant · ${entries.length} selected`}
      description="Each entry is checked and saved on its own. Entries that cannot be confirmed are listed with the reason."
      footer={result ? (
        <ModalFooter onCancel={onClose} onConfirm={onClose} cancelLabel="Close" confirmLabel="Done" />
      ) : (
        <ModalFooter onCancel={onClose} onConfirm={submit} loading={busy} confirmLabel={`Confirm ${entries.length} selected`} />
      )}
    >
      {entries.length === 0 ? (
        <p className="text-[13px] text-[var(--color-text-secondary)]">None of the selected entries need this confirmation.</p>
      ) : result ? (
        <ul className="flex flex-col gap-1.5 text-[13px]">
          {result.results.map((r) => (
            <li key={r.id} className="flex items-start justify-between gap-3 border-b border-[var(--color-border)] py-1.5">
              <span className="font-medium">{label(r.id)}</span>
              <span className={r.ok ? 'text-[var(--color-success-text)]' : 'text-[var(--color-danger-text)]'}>
                {r.ok ? 'Confirmed' : r.message ?? 'Not confirmed'}
              </span>
            </li>
          ))}
        </ul>
      ) : mode === 'weight' ? (
        <div className="flex max-h-[50vh] flex-col gap-2 overflow-y-auto">
          {entries.map((r) => (
            <FormField key={r.id} label={`${label(r.id)} · ${r.parcels} parcel${r.parcels === 1 ? '' : 's'}`} required error={weightErrors[r.id]}>
              <input
                className={inputClassName}
                inputMode="decimal"
                placeholder="Weight (kg)"
                aria-label={`Weight in kg for ${r.receivingNumber}`}
                value={weights[r.id] ?? ''}
                onChange={(e) => setWeights((w) => ({ ...w, [r.id]: e.target.value }))}
              />
            </FormField>
          ))}
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          <div className="grid gap-2 sm:grid-cols-2">
            {choice('CUSTOMER_DIRECT', 'Customer pays the merchant', 'Nothing is charged to the customer for the goods.')}
            {choice('COMPANY_ADVANCES', 'We pay the merchant', `We fund the full goods value of each entry and charge the standard ${commission.data?.percent ?? '…'}% commission${fee.data?.percent ? ` and ${fee.data.percent}% money transfer fee` : ''}.`)}
          </div>
          <p className="text-[12px] text-[var(--color-text-secondary)]">
            To fund only part of the value, use another commission, or record cash paid to the merchant, confirm that entry on its own.
          </p>
          <ul className="max-h-[30vh] overflow-y-auto text-[13px]">
            {entries.map((r) => (
              <li key={r.id} className="flex justify-between border-b border-[var(--color-border)] py-1">
                <span>{label(r.id)}</span>
                <span className="tabular-nums">{r.goodsInvoiceValue} {r.goodsCurrency?.code ?? ''}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {error ? <p className="mt-3 text-[13px] text-[var(--color-danger-text)]">{error}</p> : null}
    </Modal>
  )
}
