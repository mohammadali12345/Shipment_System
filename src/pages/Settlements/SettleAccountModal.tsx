import { useEffect, useMemo, useState } from 'react'
import { apiErrorMessage } from '../../api/client'
import type { ApiCurrency, ApiSettlementListItem } from '../../api/types'
import { useApp } from '../../app/providers/AppProvider'
import { FormField, inputClassName, textareaClassName } from '../../components/ui/FormField'
import { Modal } from '../../components/ui/Modal'
import { useCreateSettlement } from '../../hooks/queries/useSettlements'
import { readSubmitForm, resetFormIfMounted } from '../../lib/formSubmit'
import { moneyInputError, parseMoneyInput } from '../../lib/moneyInput'
import { formatMoney } from '../../lib/formatters'

export interface SettleAccountTarget {
  id: string
  name: string
  code: string
  balance: string
  currency: ApiCurrency
}

interface SettleAccountModalProps {
  open: boolean
  onClose: () => void
  account: SettleAccountTarget | null
  onSaved?: (result: ApiSettlementListItem) => void
}

function previewDifference(systemBalance: string, submittedAmount: string): string {
  const system = Number.parseFloat(systemBalance || '0')
  const submitted = Number.parseFloat(submittedAmount || '0')
  if (Number.isNaN(system) || Number.isNaN(submitted)) return '0.00'
  return (system - submitted).toFixed(2)
}

export function SettleAccountModal({ open, onClose, account, onSaved }: SettleAccountModalProps) {
  const { showToast } = useApp()
  const createSettlement = useCreateSettlement()

  const [submittedAmount, setSubmittedAmount] = useState('')

  const systemBalance = account?.balance ?? '0'
  const currencyCode = account?.currency.code ?? 'USD'
  const pending = createSettlement.isPending

  useEffect(() => {
    if (open && account) {
      setSubmittedAmount(account.balance)
    }
  }, [open, account])

  const differencePreview = useMemo(
    () => previewDifference(systemBalance, submittedAmount),
    [systemBalance, submittedAmount],
  )

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    if (!account) return
    const { form, fd } = readSubmitForm(e)
    const amountRaw = String(fd.get('submittedAmount') ?? '')
    const amountErr = moneyInputError(amountRaw)
    if (amountErr) {
      showToast(amountErr, 'error')
      return
    }
    const notes = String(fd.get('notes') ?? '').trim() || undefined

    try {
      const result = await createSettlement.mutateAsync({
        accountId: account.id,
        submittedAmount: parseMoneyInput(amountRaw)!,
        notes,
      })
      resetFormIfMounted(form)
      setSubmittedAmount('')
      onSaved?.(result)
      onClose()
    } catch (error) {
      showToast(apiErrorMessage(error, 'Could not save the balance check.'), 'error')
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Record a Count"
      description={account ? `Check ${account.name} (${account.code}) against the system. This does not move any money.` : undefined}
      footer={
        <>
          <button
            type="button"
            onClick={onClose}
            disabled={pending}
            className="rounded-[var(--radius-md)] border border-[var(--color-border)] px-4 py-2 text-[13px] font-semibold disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="submit"
            form="settle-account-form"
            disabled={pending || !account}
            className="rounded-[var(--radius-md)] bg-[var(--color-action)] px-4 py-2 text-[13px] font-semibold text-[var(--color-text-inverse)] disabled:opacity-50"
          >
            {pending ? 'Saving…' : 'Save Count'}
          </button>
        </>
      }
    >
      <form id="settle-account-form" onSubmit={handleSubmit} className="flex flex-col gap-4">
        <div className="grid grid-cols-3 gap-3 rounded-[var(--radius-md)] bg-[var(--color-surface-muted)] p-3 text-center text-[13px]">
          <div>
            <p className="text-[var(--color-text-muted)]">System Total</p>
            <p className="font-semibold">{formatMoney(systemBalance, currencyCode)}</p>
          </div>
          <div>
            <p className="text-[var(--color-text-muted)]">Counted</p>
            <p className="font-semibold">{formatMoney(submittedAmount || '0', currencyCode)}</p>
          </div>
          <div>
            <p className="text-[var(--color-text-muted)]">Difference</p>
            <p className="font-semibold">{formatMoney(differencePreview, currencyCode)}</p>
          </div>
        </div>
        <FormField label={`Amount Counted (${currencyCode})`} required>
          <input
            name="submittedAmount"
            type="text"
            inputMode="decimal"
            className={inputClassName}
            value={submittedAmount}
            onChange={(e) => setSubmittedAmount(e.target.value)}
            required
          />
        </FormField>
        <FormField label="Notes">
          <textarea name="notes" className={textareaClassName} rows={2} placeholder="Notes about this count…" />
        </FormField>
      </form>
    </Modal>
  )
}
