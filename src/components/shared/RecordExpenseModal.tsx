import { Modal } from '../../components/ui/Modal'
import { FormField, inputClassName, textareaClassName } from '../../components/ui/FormField'
import { useExpenseCategories } from '../../hooks/queries/useMasterData'
import type { ApiCurrency } from '../../api/types'

export interface RecordExpenseFormData {
  categoryId: string
  currencyId: string
  amount: string
  expenseDate: string
  description: string
  reference?: string
  notes?: string
}

interface RecordExpenseModalProps {
  open: boolean
  onClose: () => void
  currencies: ApiCurrency[]
  defaultCurrencyId?: string
  submitting?: boolean
  onSubmit: (data: RecordExpenseFormData) => void
}

export function RecordExpenseModal({
  open,
  onClose,
  currencies,
  defaultCurrencyId,
  submitting = false,
  onSubmit,
}: RecordExpenseModalProps) {
  const { data: categoryRows = [] } = useExpenseCategories()
  const activeCategories = categoryRows.filter((c) => c.active)
  const today = new Date().toISOString().slice(0, 10)
  const presetCurrency = defaultCurrencyId ?? currencies.find((c) => c.code === 'USD')?.id ?? currencies[0]?.id ?? ''

  const handleSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const fd = new FormData(e.currentTarget)
    onSubmit({
      categoryId: String(fd.get('categoryId')),
      currencyId: String(fd.get('currencyId')),
      amount: String(fd.get('amount')),
      expenseDate: String(fd.get('expenseDate')),
      description: String(fd.get('description') ?? '').trim(),
      reference: String(fd.get('reference') ?? '').trim() || undefined,
      notes: String(fd.get('notes') ?? '').trim() || undefined,
    })
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Record Expense"
      description="Add an expense to this load."
      footer={
        <>
          <button type="button" onClick={onClose} disabled={submitting} className="rounded-[var(--radius-md)] border border-[var(--color-border)] px-4 py-2 text-[13px] font-semibold">
            Cancel
          </button>
          <button type="submit" form="record-expense-form" disabled={submitting} className="rounded-[var(--radius-md)] bg-[var(--color-action)] px-4 py-2 text-[13px] font-semibold text-[var(--color-text-inverse)] disabled:opacity-50">
            {submitting ? 'Saving…' : 'Record'}
          </button>
        </>
      }
    >
      <form id="record-expense-form" onSubmit={handleSubmit} className="flex flex-col gap-4">
        <FormField label="Category" required>
          <select
            name="categoryId"
            className={inputClassName}
            required
            defaultValue={activeCategories.find((c) => c.key === 'CUSTOMS')?.id}
            key={activeCategories.length}
          >
            {activeCategories.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>
        </FormField>
        <FormField label="Currency" required>
          <select name="currencyId" className={inputClassName} required defaultValue={presetCurrency}>
            {currencies.map((c) => (
              <option key={c.id} value={c.id}>{c.code} — {c.name}</option>
            ))}
          </select>
        </FormField>
        <FormField label="Amount" required>
          <input name="amount" type="text" inputMode="decimal" className={inputClassName} placeholder="0.00" required />
        </FormField>
        <FormField label="Expense Date" required>
          <input name="expenseDate" type="date" className={inputClassName} required defaultValue={today} />
        </FormField>
        <FormField label="Description" hint="Optional">
          <input name="description" className={inputClassName} placeholder="e.g. Customs duty" />
        </FormField>
        <FormField label="Reference">
          <input name="reference" className={inputClassName} placeholder="Invoice or receipt #" />
        </FormField>
        <FormField label="Notes">
          <textarea name="notes" className={textareaClassName} rows={2} placeholder="Optional details…" />
        </FormField>
      </form>
    </Modal>
  )
}
