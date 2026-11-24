import { useState } from 'react'
import { apiErrorMessage } from '../../api/client'
import type { OrderDeposit } from '../../api/customerOrders'
import { useApp } from '../../app/providers/AppProvider'
import { useOrderDeposits, useReverseOrderDeposit } from '../../hooks/queries/useCustomerOrders'
import { formatDateTime } from '../../lib/formatters'
import { Button } from '../ui/Button'
import { FormField, textareaClassName } from '../ui/FormField'
import { Modal } from '../ui/Modal'

/**
 * The deposits recorded on an order. The Admin and the Owner can reverse one with a written reason (P0-6): the
 * original stays in the history, cancelling entries are added to the customer and the cashbox, and the order's
 * deposit figure is put back. Everyone else sees the list and who reversed what.
 */
export function OrderDepositsList({ orderId }: { orderId: string }) {
  const { showToast } = useApp()
  const { data } = useOrderDeposits(orderId)
  const reverse = useReverseOrderDeposit(orderId)
  const [target, setTarget] = useState<OrderDeposit | null>(null)
  const [reason, setReason] = useState('')
  const [error, setError] = useState<string | null>(null)

  const deposits = data?.data ?? []
  if (deposits.length === 0) return null

  const close = () => { setTarget(null); setReason(''); setError(null) }
  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!target) return
    if (reason.trim().length < 5) { setError('Write why this deposit is being reversed (at least 5 characters).'); return }
    try {
      const result = await reverse.mutateAsync({ entryId: target.id, reason: reason.trim() })
      showToast(`Deposit reversed (${result.reversalNumber}). The original stays in the history.`, 'success')
      close()
    } catch (err) {
      setError(apiErrorMessage(err, 'Could not reverse this deposit.'))
    }
  }

  return (
    <div className="border-t border-[var(--color-border)] pt-3">
      <p className="text-xs font-medium text-[var(--color-text-muted)] mb-2">Deposits on this order</p>
      <ul className="flex flex-col gap-1.5">
        {deposits.map((dep) => (
          <li key={dep.id} className="flex flex-wrap items-center justify-between gap-2 text-[13px]">
            <span className={dep.reversalId ? 'text-[var(--color-text-muted)] line-through' : 'text-[var(--color-text)]'}>
              <span className="tabular-nums font-semibold">{Number(dep.amount).toFixed(2)} {dep.currency.code}</span>
              <span className="text-[var(--color-text-muted)]"> · {formatDateTime(dep.occurredAt)}{dep.createdBy ? ` · ${dep.createdBy.name}` : ''} · {dep.entryNumber}</span>
            </span>
            {dep.reversal ? (
              <span className="text-[12px] text-[var(--color-text-muted)]">
                Reversed {dep.reversal.reversalNumber}{dep.reversal.createdBy ? ` by ${dep.reversal.createdBy.name}` : ''}: “{dep.reversal.reason}”
              </span>
            ) : data?.canReverse ? (
              <button
                type="button"
                className="text-[12px] font-semibold text-[var(--color-danger-text)] hover:underline"
                onClick={() => setTarget(dep)}
              >
                Reverse…
              </button>
            ) : null}
          </li>
        ))}
      </ul>

      <Modal
        open={target !== null}
        onClose={close}
        title="Reverse this order deposit?"
        description={target ? `${Number(target.amount).toFixed(2)} ${target.currency.code} · ${target.entryNumber}` : undefined}
        mobileSheet
        footer={
          <>
            <Button variant="secondary" onClick={close} disabled={reverse.isPending}>Keep it</Button>
            <Button variant="danger" type="submit" form="reverse-deposit-form" disabled={reverse.isPending}>
              {reverse.isPending ? 'Reversing…' : 'Reverse deposit'}
            </Button>
          </>
        }
      >
        <form id="reverse-deposit-form" onSubmit={submit} className="flex flex-col gap-3">
          <p className="text-[13px] text-[var(--color-text-muted)]">
            The deposit stays in the history. Cancelling entries are added to the customer account and the cashbox, and the
            order&apos;s deposit figure goes down by this amount. It is refused if the cashbox no longer holds the money.
          </p>
          <FormField label="Why is it being reversed?" required error={error ?? undefined}>
            <textarea className={textareaClassName} rows={3} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} />
          </FormField>
        </form>
      </Modal>
    </div>
  )
}
