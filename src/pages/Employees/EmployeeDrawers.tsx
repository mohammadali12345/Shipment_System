import { useEffect, useState } from 'react'
import { apiErrorMessage } from '../../api/client'
import type { ApiEmployeeListItem } from '../../api/types'
import { useApp } from '../../app/providers/AppProvider'
import { RightDrawer } from '../../components/ui/RightDrawer'
import { FormField, inputClassName, textareaClassName } from '../../components/ui/FormField'
import { useRecordAdvance, useRecordRepayment } from '../../hooks/queries/useEmployees'
import { compareDecimalStrings, formatMoney } from '../../lib/formatters'
import { readSubmitForm, resetFormIfMounted } from '../../lib/formSubmit'
import { moneyInputError, parseMoneyInput } from '../../lib/moneyInput'
import { CashboxSelect } from '../../components/finance/CashboxSelect'
import { useAccounts } from '../../hooks/queries/useAccounts'

export type EmployeeFinancialTarget = Pick<
  ApiEmployeeListItem,
  'id' | 'name' | 'code' | 'accountId' | 'outstanding' | 'currency'
>

interface NewAdvanceDrawerProps {
  open: boolean
  onClose: () => void
  employee: EmployeeFinancialTarget | null
  onSuccess?: () => void
}

export function NewAdvanceDrawer({ open, onClose, employee, onSuccess }: NewAdvanceDrawerProps) {
  const { showToast } = useApp()
  const recordAdvance = useRecordAdvance()
  const { data: cashboxes } = useAccounts({ type: 'INTERNAL', page: 1, pageSize: 50 })
  const [cashboxId, setCashboxId] = useState('')
  const currencyCode = employee?.currency?.code ?? 'USD'
  const currencyId = employee?.currency?.id
  const outstanding = employee?.outstanding ?? '0'

  useEffect(() => {
    if (!open || !currencyId) return
    const turkey =
      cashboxes?.data.find(
        (a) => a.currency.id === currencyId && a.name.toLowerCase().includes('turkey'),
      ) ?? cashboxes?.data.find((a) => a.currency.id === currencyId)
    setCashboxId(turkey?.id ?? '')
  }, [open, currencyId, cashboxes?.data])

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    if (!employee?.accountId) {
      showToast('This employee has no money account yet.', 'error')
      return
    }

    const { form, fd } = readSubmitForm(e)
    const amountRaw = String(fd.get('amount') ?? '')
    const amountErr = moneyInputError(amountRaw)
    const description = String(fd.get('description') ?? '').trim()
    const cashboxAccountId = String(fd.get('cashboxAccountId') ?? cashboxId)

    if (amountErr) {
      showToast(amountErr, 'error')
      return
    }
    if (!cashboxAccountId) {
      showToast('Choose the cashbox the advance is paid from.', 'error')
      return
    }

    const amount = parseMoneyInput(amountRaw)!
    try {
      await recordAdvance.mutateAsync({
        employeeAccountId: employee.accountId,
        amount,
        description: description || 'Salary advance',
        cashboxAccountId,
      })
      showToast(`Advance of ${formatMoney(amount, currencyCode)} recorded.`, 'success')
      resetFormIfMounted(form)
      onSuccess?.()
      onClose()
    } catch (error) {
      showToast(apiErrorMessage(error, 'Could not save the advance.'), 'error')
    }
  }

  return (
    <RightDrawer open={open} onClose={onClose} title="Give Advance" subtitle={employee ? `${employee.name} · ${employee.code}` : undefined}
      footer={
        <>
          <button type="button" onClick={onClose} disabled={recordAdvance.isPending} className="rounded-[var(--radius-md)] border border-[var(--color-border)] px-4 py-2 text-[13px] font-semibold">Cancel</button>
          <button type="submit" form="new-advance-form" disabled={recordAdvance.isPending} className="rounded-[var(--radius-md)] bg-[var(--color-action)] px-4 py-2 text-[13px] font-semibold text-[var(--color-text-inverse)] disabled:opacity-60">
            {recordAdvance.isPending ? 'Saving…' : 'Give Advance'}
          </button>
        </>
      }
    >
      <form id="new-advance-form" onSubmit={handleSubmit} className="flex flex-col gap-4 p-5">
        {employee && (
          <div className="rounded-[var(--radius-md)] bg-[var(--color-surface-muted)] p-3 text-[13px]">
            <p className="text-[var(--color-text-muted)]">Advance not paid back</p>
            <p className="font-semibold">{formatMoney(outstanding, currencyCode)}</p>
          </div>
        )}
        <FormField label={`Amount (${currencyCode})`} required>
          <input name="amount" type="number" min="0.01" step="0.01" className={inputClassName} required />
        </FormField>
        <CashboxSelect
          currencyId={currencyId}
          value={cashboxId}
          onChange={setCashboxId}
          required
          label="Cash is paid from"
          hint="The cashbox the money comes out of."
        />
        <FormField label="Description">
          <textarea name="description" className={textareaClassName} rows={2} placeholder="Purpose of advance…" defaultValue="Salary advance" />
        </FormField>
      </form>
    </RightDrawer>
  )
}

interface RepaymentModalProps {
  open: boolean
  onClose: () => void
  employee: EmployeeFinancialTarget | null
  onSuccess?: () => void
}

export function RepaymentModal({ open, onClose, employee, onSuccess }: RepaymentModalProps) {
  const { showToast } = useApp()
  const recordRepayment = useRecordRepayment()
  const { data: cashboxes } = useAccounts({ type: 'INTERNAL', page: 1, pageSize: 50 })
  const [amountError, setAmountError] = useState('')
  const [cashboxId, setCashboxId] = useState('')
  const currencyCode = employee?.currency?.code ?? 'USD'
  const currencyId = employee?.currency?.id
  const outstanding = employee?.outstanding ?? '0'

  useEffect(() => {
    if (!open || !currencyId) return
    const turkey =
      cashboxes?.data.find(
        (a) => a.currency.id === currencyId && a.name.toLowerCase().includes('turkey'),
      ) ?? cashboxes?.data.find((a) => a.currency.id === currencyId)
    setCashboxId(turkey?.id ?? '')
  }, [open, currencyId, cashboxes?.data])

  if (!open) return null

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    setAmountError('')

    if (!employee?.accountId) {
      showToast('This employee has no money account yet.', 'error')
      return
    }

    const { fd } = readSubmitForm(e)
    const amountRaw = String(fd.get('amount') ?? '')
    const err = moneyInputError(amountRaw)
    const cashboxAccountId = String(fd.get('cashboxAccountId') ?? cashboxId)

    if (err) {
      setAmountError(err)
      return
    }
    const amount = parseMoneyInput(amountRaw)!

    if (compareDecimalStrings(amount, outstanding) > 0) {
      setAmountError(`Amount cannot be more than the advance left to pay (${formatMoney(outstanding, currencyCode)}).`)
      return
    }
    if (!cashboxAccountId) {
      showToast('Choose the cashbox that receives the money.', 'error')
      return
    }

    try {
      await recordRepayment.mutateAsync({
        employeeAccountId: employee.accountId,
        amount,
        description: 'Advance repayment',
        cashboxAccountId,
      })
      showToast(`Repayment of ${formatMoney(amount, currencyCode)} recorded.`, 'success')
      onSuccess?.()
      onClose()
    } catch (error) {
      showToast(apiErrorMessage(error, 'Could not save the repayment.'), 'error')
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <button type="button" className="absolute inset-0 bg-black/40" aria-label="Close" onClick={onClose} />
      <div className="relative z-10 w-full max-w-md rounded-[var(--radius-lg)] border border-[var(--color-border)] bg-[var(--color-surface)] p-6 shadow-[var(--shadow-card)]">
        <h3 className="text-lg font-semibold">Advance Paid Back</h3>
        {employee && (
          <p className="mt-1 text-[13px] text-[var(--color-text-muted)]">
            {employee.name} · Outstanding: {formatMoney(outstanding, currencyCode)}
          </p>
        )}
        <form onSubmit={handleSubmit} className="mt-4 flex flex-col gap-4">
          <FormField label={`Amount Paid Back (${currencyCode})`} required error={amountError}>
            <input name="amount" type="number" min="0.01" step="0.01" className={inputClassName} required />
          </FormField>
          <CashboxSelect
            currencyId={currencyId}
            value={cashboxId}
            onChange={setCashboxId}
            required
            label="Cash goes into"
          />
          <div className="flex justify-end gap-2">
            <button type="button" onClick={onClose} disabled={recordRepayment.isPending} className="rounded-[var(--radius-md)] border border-[var(--color-border)] px-4 py-2 text-[13px] font-semibold">Cancel</button>
            <button type="submit" disabled={recordRepayment.isPending} className="rounded-[var(--radius-md)] bg-[var(--color-action)] px-4 py-2 text-[13px] font-semibold text-[var(--color-text-inverse)] disabled:opacity-60">
              {recordRepayment.isPending ? 'Saving…' : 'Save'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
