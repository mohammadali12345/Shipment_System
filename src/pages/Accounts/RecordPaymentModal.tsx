import { useEffect, useState } from 'react'
import type { ApiAccountListItem } from '../../api/types'
import { Modal } from '../../components/ui/Modal'
import { FormField, inputClassName, textareaClassName } from '../../components/ui/FormField'
import { CashboxSelect } from '../../components/finance/CashboxSelect'
import { percentOf, readPercent, TransferFeeField } from '../../components/finance/TransferFeeField'
import { useAuth } from '../../app/providers/AuthProvider'
import { useTransferFee } from '../../hooks/queries/useMasterData'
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
    transferFee?: string
    feeBorneBy?: 'CUSTOMER' | 'COMPANY'
    addFeePercent?: number
  }) => Promise<void>
}

export function RecordPaymentModal({ open, onClose, account, submitting = false, onSubmit }: RecordPaymentModalProps) {
  const [error, setError] = useState<string | null>(null)
  const [method, setMethod] = useState('Cash')
  const [cashboxId, setCashboxId] = useState('')
  const [appliesTo, setAppliesTo] = useState<'SHIPPING' | 'GOODS' | ''>('')
  const [needCredit, setNeedCredit] = useState(false)
  const [keepCredit, setKeepCredit] = useState(false)
  const [fee, setFee] = useState('')
  const [feeBorneBy, setFeeBorneBy] = useState<'CUSTOMER' | 'COMPANY' | ''>('')
  const customerPays = account?.type !== 'MERCHANT'
  const { data: cashboxList } = useCashboxes({ enabled: open, purpose: customerPays ? 'CUSTOMER_PAYS' : 'MERCHANT_PAID' })
  const cashboxes = cashboxList?.data
  const { can } = useAuth()
  const [amountText, setAmountText] = useState('')
  // Fee added on top for sending the customer's money outside. Empty until someone asks for it.
  const [addFee, setAddFee] = useState('')
  const standardFee = useTransferFee(open && customerPays).data?.percent ?? 0
  const canChooseFee = can('settings:write')
  const addPercent = readPercent(addFee)
  const typed = Number(parseMoneyInput(amountText) ?? 0)
  const addedFee = customerPays && typed > 0 ? percentOf(typed, addPercent ?? 0) : 0
  const chosenBox = cashboxes?.find((b) => b.id === cashboxId)
  const boxShort = !customerPays && typed > 0 && chosenBox?.balance != null && Number(chosenBox.balance) < typed

  useEffect(() => {
    if (open) {
      setError(null)
      setAppliesTo('')
      setNeedCredit(false)
      setKeepCredit(false)
      setAddFee('')
      setAmountText('')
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
    const isTransfer = method === 'Money Transfer'
    const feeAmount = customerPays && isTransfer && fee.trim() ? parseMoneyInput(fee.trim()) : null
    if (customerPays && isTransfer && fee.trim() && (!feeAmount || compareDecimalStrings(feeAmount, amount) >= 0)) {
      setError('The transfer fee must be a positive amount, less than the amount sent.')
      return
    }
    if (feeAmount && compareDecimalStrings(feeAmount, '0') > 0 && !feeBorneBy) {
      setError('Choose who bore the transfer fee.')
      return
    }
    // A fee the customer bears is charged too, so it counts in what they owe.
    const baseOwed = account && isPositiveDecimal(account.balance) ? account.balance : '0.00'
    const owed = feeAmount && feeBorneBy === 'CUSTOMER' ? (Number(baseOwed) + Number(feeAmount)).toFixed(2) : baseOwed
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
      if (!cashboxAccountId) {
        setError(customerPays ? 'Choose the Lebanon cashbox.' : 'Choose the Turkey cashbox.')
        return
      }
      if (customerPays && !isTransfer && addPercent == null) {
        setError('Enter a transfer fee from 0 to 100.')
        return
      }
      await onSubmit({
        amount,
        method: payMethod,
        notes: String(fd.get('notes') ?? '').trim(),
        cashboxAccountId: cashboxAccountId,
        appliesTo: customerPays ? (appliesTo as 'SHIPPING' | 'GOODS') : undefined,
        allowCredit: customerPays && over ? true : undefined,
        ...(feeAmount && compareDecimalStrings(feeAmount, '0') > 0 ? { transferFee: feeAmount, feeBorneBy: feeBorneBy as 'CUSTOMER' | 'COMPANY' } : {}),
        ...(customerPays && !isTransfer && addPercent ? { addFeePercent: addPercent } : {}),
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
            value={amountText}
            onChange={(e) => setAmountText(e.target.value)}
          />
        </FormField>
        {boxShort ? (
          <p role="status" className="rounded-[var(--radius-md)] bg-[var(--color-warning-bg)] p-3 text-[13px] text-[var(--color-warning-text)]">
            The Turkey cashbox has {formatMoney(chosenBox!.balance!, currencyCode)}. Move money from the Lebanon cashbox first (Money Accounts, Transfer).
          </p>
        ) : null}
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
            {customerPays ? <option value="Money Transfer">Money transfer (with fee)</option> : null}
            <option value="Check">Check</option>
            <option value="Card">Card</option>
          </select>
        </FormField>
        {customerPays && method === 'Money Transfer' ? (
          <div className="grid gap-3 rounded-[var(--radius-md)] border border-[var(--color-border)] p-3 sm:grid-cols-2">
            <FormField label={`Transfer fee (${currencyCode})`} hint="What the transfer service kept. The cashbox receives the amount minus the fee.">
              <input type="text" inputMode="decimal" className={inputClassName} value={fee} onChange={(e) => setFee(e.target.value)} disabled={submitting} />
            </FormField>
            <FormField label="Who bore the fee?" hint="From what really happened. Counted once only.">
              <select className={inputClassName} value={feeBorneBy} onChange={(e) => setFeeBorneBy(e.target.value as 'CUSTOMER' | 'COMPANY' | '')} disabled={submitting}>
                <option value="">Choose…</option>
                <option value="CUSTOMER">The customer (charged as a transfer fee)</option>
                <option value="COMPANY">The company (recorded as an expense)</option>
              </select>
            </FormField>
          </div>
        ) : null}
        {customerPays && method !== 'Money Transfer' ? (
          <div className="flex flex-col gap-3 rounded-[var(--radius-md)] border border-[var(--color-border)] p-3">
            {canChooseFee ? (
              <TransferFeeField value={addFee} onChange={setAddFee} disabled={submitting} hint={`For sending this money outside, added on top. Leave empty if the fee was already charged with the goods.${standardFee ? ` Standard: ${standardFee}%.` : ''}`} />
            ) : standardFee > 0 ? (
              <label className="flex items-start gap-2 text-[13px]">
                <input type="checkbox" className="mt-0.5" checked={addFee !== ''} onChange={(e) => setAddFee(e.target.checked ? String(standardFee) : '')} disabled={submitting} />
                <span>Add the <strong>{standardFee}% money transfer fee</strong>. Not needed if it was already charged with the goods.</span>
              </label>
            ) : <p className="text-[12.5px] text-[var(--color-text-muted)]">No money transfer fee is set. The Admin sets it in Settings &gt; Pricing.</p>}
            {typed > 0 ? (
              <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 text-[13px] tabular-nums" data-testid="must-pay">
                {addedFee > 0 ? <><dt className="text-[var(--color-text-secondary)]">Payment</dt><dd className="text-right">{formatMoney(typed.toFixed(2), currencyCode)}</dd>
                  <dt className="text-[var(--color-text-secondary)]">Money transfer fee {addPercent}%</dt><dd className="text-right">{formatMoney(addedFee.toFixed(2), currencyCode)}</dd></> : null}
                <dt className="font-semibold">The customer must pay now</dt><dd className="text-right font-bold">{formatMoney((typed + addedFee).toFixed(2), currencyCode)}</dd>
              </dl>
            ) : null}
          </div>
        ) : null}
        <CashboxSelect
          currencyId={account?.currency.id}
          value={cashboxId}
          onChange={setCashboxId}
          required
          purpose={customerPays ? 'CUSTOMER_PAYS' : 'MERCHANT_PAID'}
          label={customerPays ? 'Money goes into' : 'Money is paid from'}
          hint={customerPays ? 'Customers always pay into the Lebanon cashbox.' : 'Merchants are always paid from the Turkey cashbox.'}
        />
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
