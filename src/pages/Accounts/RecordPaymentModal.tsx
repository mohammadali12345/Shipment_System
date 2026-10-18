import { useEffect, useState } from 'react'
import type { ApiAccountListItem } from '../../api/types'
import { Modal } from '../../components/ui/Modal'
import { FormField, inputClassName, textareaClassName } from '../../components/ui/FormField'
import { CashboxSelect } from '../../components/finance/CashboxSelect'
import { useCashboxes } from '../../hooks/queries/useCashboxes'
import { readSubmitForm, resetFormIfMounted } from '../../lib/formSubmit'
import { moneyInputError, parseMoneyInput } from '../../lib/moneyInput'
import { compareDecimalStrings, formatMoney, isPositiveDecimal } from '../../lib/formatters'

interface RecordPaymentModalProps {
  open: boolean
  onClose: () => void
  account: ApiAccountListItem | null
  submitting?: boolean
  onSubmit: (data: {
    amount: string
    method: string
    notes: string
    cashboxAccountId?: string
    appliesTo?: 'SHIPPING' | 'GOODS'
    allowCredit?: boolean
  }) => Promise<void>
}

export function RecordPaymentModal({ open, onClose, account, submitting = false, onSubmit }: RecordPaymentModalProps) {
  const [error, setError] = useState<string | null>(null)
  const [method, setMethod] = useState('Cash')
  const [cashboxId, setCashboxId] = useState('')
  const [appliesTo, setAppliesTo] = useState<'SHIPPING' | 'GOODS' | ''>('')
  const [needCredit, setNeedCredit] = useState(false)
  const [keepCredit, setKeepCredit] = useState(false)
  const { data: cashboxList } = useCashboxes()
  const cashboxes = cashboxList?.data
  const customerPays = account?.type !== 'MERCHANT'

  useEffect(() => {
    if (open) {
      setError(null)
      setAppliesTo('')
      setNeedCredit(false)
      setKeepCredit(false)
    }
  }, [open, account?.id])

  useEffect(() => {
    if (!open || !account?.currency.id) return
    const match = cashboxes?.find((a) => a.currency.id === account.currency.id) ?? null
    setCashboxId(match?.id ?? '')
  }, [open, account?.currency.id, cashboxes])

  const currencyCode = account?.currency.code ?? 'USD'

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    const { form, fd } = readSubmitForm(e)
    setError(null)
    const amountRaw = String(fd.get('amount') ?? '')
    const amountErr = moneyInputError(amountRaw)
    if (amountErr) {
      setError(amountErr)
      return
    }
    const amount = parseMoneyInput(amountRaw)!
    // Money limits: a merchant is never paid more than we owe; a customer pays more only as confirmed credit.
    const owed = account && isPositiveDecimal(account.balance) ? account.balance : '0.00'
    const over = compareDecimalStrings(amount, owed) > 0
    if (over && !customerPays) {
      setError(`We owe this merchant ${formatMoney(owed, currencyCode)}. A payment cannot be more than that.`)
      return
    }
    if (over && customerPays && !keepCredit) {
      setNeedCredit(true)
      setError(`This is more than the customer owes (${formatMoney(owed, currencyCode)}). Tick the box below to keep the extra as customer credit, or enter the amount owed.`)
      return
    }
    if (customerPays && !appliesTo) {
      setError('Say whether this payment is for Shipping or for Goods.')
      return
    }
    try {
      const payMethod = String(fd.get('method') ?? 'Cash')
      const cashboxAccountId = String(fd.get('cashboxAccountId') ?? cashboxId)
      if (payMethod.toLowerCase().includes('cash') && !cashboxAccountId) {
        setError('Choose the cashbox for this payment.')
        return
      }
      await onSubmit({
        amount,
        method: payMethod,
        notes: String(fd.get('notes') ?? '').trim(),
        cashboxAccountId: payMethod.toLowerCase().includes('cash') ? cashboxAccountId : undefined,
        appliesTo: customerPays ? (appliesTo as 'SHIPPING' | 'GOODS') : undefined,
        allowCredit: customerPays && over ? true : undefined,
      })
      resetFormIfMounted(form)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to record payment.')
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={customerPays ? 'Customer Pays Us' : 'Pay Merchant'}
      description={
        account
          ? `${account.name} · ${customerPays ? 'Owes us' : 'We owe'}: ${formatMoney(account.balance, currencyCode)}`
          : undefined
      }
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
            form="record-payment-form"
            disabled={submitting}
            className="rounded-[var(--radius-md)] bg-[var(--color-action)] px-4 py-2 text-[13px] font-semibold text-[var(--color-text-inverse)] disabled:opacity-50"
          >
            {submitting ? 'Saving…' : customerPays ? 'Save Payment' : 'Pay Merchant'}
          </button>
        </>
      }
    >
      <form id="record-payment-form" onSubmit={handleSubmit} className="flex flex-col gap-4">
        {account && (
          <div className="rounded-[var(--radius-md)] bg-[var(--color-surface-muted)] p-3 text-[13px]">
            <p className="text-[var(--color-text-muted)]">{customerPays ? 'Customer owes us' : 'We owe this merchant'}</p>
            <p className="text-lg font-semibold">{formatMoney(account.balance, currencyCode)}</p>
          </div>
        )}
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
        {customerPays ? (
          <FormField label="What is this payment for?" required hint="Shipping is the company's income. Goods money belongs to the merchant.">
            <div className="grid grid-cols-2 gap-2">
              {([['SHIPPING', 'Shipping'], ['GOODS', 'Goods']] as const).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  disabled={submitting}
                  onClick={() => setAppliesTo(value)}
                  className={`rounded-[var(--radius-md)] border px-3 py-2 text-[13px] font-semibold ${
                    appliesTo === value
                      ? 'border-[var(--color-brand-link)] bg-[var(--color-info-bg)]'
                      : 'border-[var(--color-border)] hover:bg-[var(--color-surface-muted)]'
                  }`}
                  aria-pressed={appliesTo === value}
                >
                  {label}
                </button>
              ))}
            </div>
          </FormField>
        ) : null}
        {needCredit && customerPays ? (
          <label className="flex items-start gap-2 rounded-[var(--radius-md)] border border-[var(--color-warning-border,var(--color-border))] bg-[var(--color-warning-bg)] p-3 text-[13px]">
            <input type="checkbox" className="mt-0.5" checked={keepCredit} onChange={(e) => setKeepCredit(e.target.checked)} disabled={submitting} />
            <span>Keep the extra as <strong>customer credit</strong>. It is written on the payment and shown as credit, not as money owed to us.</span>
          </label>
        ) : null}
        <FormField label="Payment Method">
          <select
            name="method"
            className={inputClassName}
            value={method}
            onChange={(e) => setMethod(e.target.value)}
            disabled={submitting}
          >
            <option value="Cash">Cash</option>
            <option value="Bank Transfer">Bank Transfer</option>
            <option value="Check">Check</option>
            <option value="Card">Card</option>
          </select>
        </FormField>
        {method.toLowerCase().includes('cash') && (
          <CashboxSelect
            currencyId={account?.currency.id}
            value={cashboxId}
            onChange={setCashboxId}
            required
            label={customerPays ? 'Cash goes into' : 'Cash is paid from'}
          />
        )}
        <FormField label="Notes">
          <textarea
            name="notes"
            className={textareaClassName}
            rows={2}
            placeholder="Optional payment notes…"
            disabled={submitting}
          />
        </FormField>
      </form>
    </Modal>
  )
}
