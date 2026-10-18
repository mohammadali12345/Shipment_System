import { useEffect, useState } from 'react'
import type { ApiAccountListItem } from '../../api/types'
import { Modal } from '../../components/ui/Modal'
import { FormField, inputClassName, textareaClassName } from '../../components/ui/FormField'
import { readSubmitForm, resetFormIfMounted } from '../../lib/formSubmit'
import { moneyInputError, parseMoneyInput } from '../../lib/moneyInput'

interface AddChargeModalProps {
  open: boolean
  onClose: () => void
  account: ApiAccountListItem | null
  submitting?: boolean
  onSubmit: (data: { amount: string; description: string; reference: string; notes: string }) => Promise<void>
}

export function AddChargeModal({ open, onClose, account, submitting = false, onSubmit }: AddChargeModalProps) {
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (open) setError(null)
  }, [open, account?.id])

  const currencyCode = account?.currency.code ?? 'USD'

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    const { form, fd } = readSubmitForm(e)
    setError(null)
    const amountRaw = String(fd.get('amount') ?? '')
    const amountErr = moneyInputError(amountRaw)
    const description = String(fd.get('description') ?? '').trim()
    if (amountErr) {
      setError(amountErr)
      return
    }
    try {
      await onSubmit({
        amount: parseMoneyInput(amountRaw)!,
        description,
        reference: String(fd.get('reference') ?? '').trim(),
        notes: String(fd.get('notes') ?? '').trim(),
      })
      resetFormIfMounted(form)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not add the charge.')
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Add Charge"
      description={account ? `Add a charge to ${account.name}'s account.` : undefined}
      footer={
        <>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            className="rounded-[var(--radius-md)] border border-[var(--color-border)] px-4 py-2 text-[13px] font-semibold disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="submit"
            form="add-charge-form"
            disabled={submitting}
            className="rounded-[var(--radius-md)] bg-[var(--color-action)] px-4 py-2 text-[13px] font-semibold text-[var(--color-text-inverse)] disabled:opacity-50"
          >
            {submitting ? 'Adding…' : 'Add Charge'}
          </button>
        </>
      }
    >
      <form id="add-charge-form" onSubmit={handleSubmit} className="flex flex-col gap-4">
        <FormField label="Description" hint="Optional">
          <input
            name="description"
            className={inputClassName}
            placeholder="e.g. Additional handling fee"
            required
            disabled={submitting}
          />
        </FormField>
        <FormField label="Reference">
          <input
            name="reference"
            className={inputClassName}
            placeholder="Shipment # or invoice ref"
            disabled={submitting}
          />
        </FormField>
        <FormField label={`Amount (${currencyCode})`} required error={error ?? undefined}>
          <input
            name="amount"
            type="text"
            inputMode="decimal"
            className={inputClassName}
            required
            disabled={submitting}
          />
        </FormField>
        <FormField label="Notes">
          <textarea name="notes" className={textareaClassName} rows={2} placeholder="Optional…" disabled={submitting} />
        </FormField>
      </form>
    </Modal>
  )
}
