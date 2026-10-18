import { useEffect, useState } from 'react'
import { apiErrorMessage } from '../../api/client'
import type { ReversalKind } from '../../api/cashControl'
import { useApp } from '../../app/providers/AppProvider'
import { useReverse } from '../../hooks/queries/useCashControl'
import { REVERSAL_KIND_LABEL } from '../../lib/reversal'
import { Button } from '../ui/Button'
import { FormField, textareaClassName } from '../ui/FormField'
import { Modal } from '../ui/Modal'

export interface ReverseTarget {
  kind: ReversalKind
  id: string
  /** Short description shown to the person, e.g. "Collection COL-0007 · 60.00 USD". */
  label: string
}

interface ReverseModalProps {
  target: ReverseTarget | null
  onClose: () => void
}

/**
 * Reverse a money record with a written reason. The original stays in the history; the system adds cancelling
 * entries. It is refused when later records depend on it and says which ones to deal with first.
 */
export function ReverseModal({ target, onClose }: ReverseModalProps) {
  const { showToast } = useApp()
  const reverse = useReverse()
  const [reason, setReason] = useState('')
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (target) {
      setReason('')
      setError(null)
    }
  }, [target])

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!target) return
    if (reason.trim().length < 5) {
      setError('Write why this is being reversed (at least 5 characters).')
      return
    }
    setError(null)
    try {
      const result = await reverse.mutateAsync({ kind: target.kind, id: target.id, reason: reason.trim() })
      showToast(`Reversed (${result.reversalNumber}). The original stays in the history.`, 'success')
      onClose()
    } catch (err) {
      setError(apiErrorMessage(err, 'Could not reverse this.'))
    }
  }

  return (
    <Modal
      open={target !== null}
      onClose={onClose}
      title={target ? `Reverse this ${REVERSAL_KIND_LABEL[target.kind]}?` : 'Reverse'}
      description={target?.label}
      mobileSheet
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={reverse.isPending}>
            Keep it
          </Button>
          <Button variant="danger" type="submit" form="reverse-form" disabled={reverse.isPending}>
            {reverse.isPending ? 'Reversing…' : 'Reverse it'}
          </Button>
        </>
      }
    >
      <form id="reverse-form" onSubmit={submit} className="flex flex-col gap-3">
        <p className="text-[13px] text-[var(--color-text-secondary)]">
          Nothing is deleted. The system adds entries that cancel this one, records who did it and why, and puts the balances back.
          A reversal cannot be undone — if it was a mistake, record the entry again.
        </p>
        <FormField label="Why is it being reversed?" required error={error ?? undefined}>
          <textarea
            className={textareaClassName}
            rows={3}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            maxLength={500}
            disabled={reverse.isPending}
            autoFocus
          />
        </FormField>
      </form>
    </Modal>
  )
}
