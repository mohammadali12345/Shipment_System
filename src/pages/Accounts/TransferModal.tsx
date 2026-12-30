import { useEffect, useState } from 'react'
import { ArrowRight, ArrowLeftRight, CircleDollarSign, FileText, Landmark, Wallet } from 'lucide-react'
import type { ApiAccountListItem } from '../../api/types'
import { Modal } from '../../components/ui/Modal'
import { Button } from '../../components/ui/Button'
import { IconChip } from '../../components/ui/IconChip'
import { FormField, FormSection, inputClassName, textareaClassName } from '../../components/ui/FormField'
import { RemotePicker } from '../../components/forms/RemotePicker'
import { useAccountSearch, useAccountSearchIn } from '../../hooks/queries/usePickerOptions'
import { percentOf, readPercent } from '../../components/finance/TransferFeeField'
import { cn } from '../../lib/cn'
import { readSubmitForm, resetFormIfMounted } from '../../lib/formSubmit'
import { moneyInputError, parseMoneyInput } from '../../lib/moneyInput'

interface TransferModalProps {
  open: boolean
  onClose: () => void
  /** The account the money is moved from when the modal opens from an account row. */
  defaultFromAccount?: ApiAccountListItem | null
  submitting?: boolean
  onSubmit: (data: {
    fromAccountId: string
    toAccountId: string
    amount: string
    feeAmount?: string
    feeDescription?: string
    transferredAt?: string
    reference: string
    notes: string
  }) => Promise<void>
}

function accountLabel(a: ApiAccountListItem) {
  return `${a.name} (${a.code}) · ${a.currency.code}`
}

/**
 * One end of the transfer route. Renders a placeholder outline until the
 * matching select has a value, so the direction reads before submitting.
 */
function RouteEndpoint({
  role,
  account,
  placeholder,
}: {
  role: 'from' | 'to'
  account?: ApiAccountListItem
  placeholder: string
}) {
  const family = role === 'from' ? 'warning' : 'finance'
  return (
    <div
      className={
        account
          ? 'ui-card flex min-w-0 flex-1 items-center gap-2.5 p-2.5'
          : 'flex min-w-0 flex-1 items-center gap-2.5 rounded-[var(--radius-md)] border border-dashed border-[var(--color-border)] p-2.5'
      }
    >
      <IconChip
        icon={role === 'from' ? Wallet : Landmark}
        family={account ? family : 'neutral'}
        size="md"
        motion="none"
      />
      <div className="min-w-0">
        {account ? (
          <>
            <p className="cell-primary truncate text-[12.5px]">{account.name}</p>
            <p className="flex min-w-0 items-center gap-1.5">
              <span className="cell-secondary truncate">{account.code}</span>
              <span className="currency-chip">{account.currency.code}</span>
            </p>
          </>
        ) : (
          <p className="text-[12px] text-[var(--color-text-faint)]">{placeholder}</p>
        )}
      </div>
    </div>
  )
}

export function TransferModal({
  open,
  onClose,
  defaultFromAccount,
  submitting = false,
  onSubmit,
}: TransferModalProps) {
  const [error, setError] = useState<string | null>(null)
  const [fromAccountId, setFromAccountId] = useState('')
  const [toAccountId, setToAccountId] = useState('')
  const [amountRaw, setAmountRaw] = useState('')
  const [feeRaw, setFeeRaw] = useState('')

  const [fromAccount, setFromAccount] = useState<ApiAccountListItem | undefined>()
  const [toAccount, setToAccount] = useState<ApiAccountListItem | undefined>()

  useEffect(() => {
    if (!open) return
    setError(null)
    setFromAccountId(defaultFromAccount?.id ?? '')
    setFromAccount(defaultFromAccount ?? undefined)
    setToAccountId('')
    setToAccount(undefined)
    setAmountRaw('')
    setFeeRaw('')
  }, [open, defaultFromAccount])

  const routeReady = Boolean(fromAccount && toAccount)


  const feeNum = parseFloat(feeRaw.replace(/,/g, '')) || 0
  const amountNum = parseFloat(amountRaw.replace(/,/g, '')) || 0
  const receivedAmount = amountNum - feeNum

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    const { form, fd } = readSubmitForm(e)
    setError(null)
    const amount = String(fd.get('amount') ?? '').trim()
    const feeAmountRaw = String(fd.get('feeAmount') ?? '').trim()
    const feeDescription = String(fd.get('feeDescription') ?? '').trim()
    const reference = String(fd.get('reference') ?? '').trim()
    const notes = String(fd.get('notes') ?? '').trim()
    const dateRaw = String(fd.get('transferredAt') ?? '').trim()

    if (!fromAccountId || !toAccountId) {
      setError('Choose where the money comes from and where it goes.')
      return
    }
    if (fromAccountId === toAccountId) {
      setError('Choose two different accounts.')
      return
    }
    const amountErr = moneyInputError(amount)
    if (amountErr) {
      setError(amountErr)
      return
    }
    const normalizedAmount = parseMoneyInput(amount)!

    let normalizedFee: string | undefined
    if (feeAmountRaw) {
      const feeErr = moneyInputError(feeAmountRaw)
      if (feeErr) { setError(`Fee: ${feeErr}`); return }
      normalizedFee = parseMoneyInput(feeAmountRaw)!
    }

    let transferredAt: string | undefined
    if (dateRaw) {
      const d = new Date(`${dateRaw}T12:00:00`)
      if (Number.isNaN(d.getTime())) {
        setError('Enter a valid date.')
        return
      }
      transferredAt = d.toISOString()
    }

    try {
      await onSubmit({
        fromAccountId,
        toAccountId,
        amount: normalizedAmount,
        feeAmount: normalizedFee,
        feeDescription: feeDescription || undefined,
        transferredAt,
        reference,
        notes,
      })
      resetFormIfMounted(form)
      setFromAccountId(defaultFromAccount?.id ?? '')
      setFromAccount(defaultFromAccount ?? undefined)
      setToAccountId('')
      setToAccount(undefined)
      setAmountRaw('')
      setFeeRaw('')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not move the money.')
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Move Money Between Accounts"
      description="Move money from one account to another. Both must use the same currency."
      className="sm:max-w-lg"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={submitting}>
            Cancel
          </Button>
          <Button
            type="submit"
            form="transfer-form"
            loading={submitting}
            disabled={submitting}
          >
            {submitting ? 'Moving…' : 'Move Money'}
          </Button>
        </>
      }
    >
      <form id="transfer-form" onSubmit={handleSubmit} className="flex flex-col gap-4">
        {/* Directional summary of the route the funds take. */}
        <div className="ui-well flex flex-col items-stretch gap-2 p-3 sm:flex-row sm:items-center">
          <RouteEndpoint role="from" account={fromAccount} placeholder="Source account" />
          <span
            className={cn(
              'mx-auto inline-flex size-7 shrink-0 rotate-90 items-center justify-center rounded-full border shadow-[var(--shadow-xs)] sm:mx-0 sm:rotate-0',
              'transition-[background-color,border-color,color] duration-[var(--motion-base)] ease-[var(--ease-hover)]',
              routeReady
                ? 'border-[var(--accent-finance-border)] bg-[var(--accent-finance-bg)] text-[var(--accent-finance-fg)]'
                : 'border-[var(--color-border)] bg-[var(--color-surface)] text-[var(--color-text-faint)]',
            )}
            aria-hidden
          >
            <ArrowRight className="size-3.5" strokeWidth={2.5} />
          </span>
          <RouteEndpoint role="to" account={toAccount} placeholder="Destination account" />
        </div>

        <FormSection title="Route" icon={ArrowLeftRight} accent="finance">
          <RemotePicker
            label="From account"
            required
            placeholder="Type a name, code or phone…"
            value={fromAccountId}
            valueLabel={fromAccount ? accountLabel(fromAccount) : undefined}
            disabled={submitting}
            useOptions={useAccountSearch}
            onChange={(id, option) => {
              setFromAccountId(id)
              setFromAccount(option?.data as ApiAccountListItem | undefined)
              setToAccountId('')
              setToAccount(undefined)
            }}
          />
          <RemotePicker
            label="To account"
            required
            placeholder={fromAccountId ? 'Type a name, code or phone…' : 'Choose the source account first'}
            hint={fromAccount ? `Only ${fromAccount.type === 'INTERNAL' ? 'cashboxes' : 'accounts of the same kind'} in ${fromAccount.currency.code}.` : undefined}
            value={toAccountId}
            valueLabel={toAccount ? accountLabel(toAccount) : undefined}
            disabled={submitting || !fromAccountId}
            useOptions={useAccountSearchIn}
            filters={{ currencyId: fromAccount?.currency.id, type: fromAccount?.type }}
            onChange={(id, option) => {
              setToAccountId(id)
              setToAccount(option?.data as ApiAccountListItem | undefined)
            }}
          />
        </FormSection>

        <FormSection title="Amount" icon={CircleDollarSign} accent="finance">
          <FormField
            label={`Amount sent${fromAccount ? ` (${fromAccount.currency.code})` : ''}`}
            required
            error={error ?? undefined}
          >
            <input
              name="amount"
              type="text"
              inputMode="decimal"
              className={cn(inputClassName, 'text-[15px] font-bold tabular-nums')}
              required
              disabled={submitting}
              value={amountRaw}
              onChange={(e) => setAmountRaw(e.target.value)}
            />
          </FormField>
          <FormField
            label="Transfer fee / commission (optional)"
            hint="Deducted from the sender only. Destination receives less."
          >
            <input
              name="feeAmount"
              type="text"
              inputMode="decimal"
              className={cn(inputClassName, 'tabular-nums')}
              placeholder="0.00"
              disabled={submitting}
              value={feeRaw}
              onChange={(e) => setFeeRaw(e.target.value)}
            />
          </FormField>
          <FormField label="Or work it out from a percentage" hint="Fills the fee above.">
            <input
              name="feePercentHelper"
              type="text"
              inputMode="decimal"
              className={cn(inputClassName, 'tabular-nums')}
              placeholder="e.g. 2"
              disabled={submitting || !(amountNum > 0)}
              onChange={(e) => { const p = readPercent(e.target.value); if (p !== null && e.target.value.trim()) setFeeRaw(percentOf(amountNum, p).toFixed(2)) }}
            />
          </FormField>
          {feeNum > 0 && amountNum > 0 && (
            <div className="rounded-[var(--radius-sm)] bg-[var(--accent-finance-bg)] px-3 py-2 text-sm">
              <span className="text-[var(--color-text-muted)]">Destination receives: </span>
              <span className="font-semibold tabular-nums text-[var(--accent-finance-fg)]">
                {receivedAmount.toFixed(2)} {fromAccount?.currency.code ?? ''}
              </span>
            </div>
          )}
          <FormField label="Fee description (optional)" hint="Appears on the expense record.">
            <input name="feeDescription" type="text" className={inputClassName} disabled={submitting} placeholder="e.g. Wire transfer fee" />
          </FormField>
          <FormField label="Date">
            <input name="transferredAt" type="date" className={inputClassName} disabled={submitting} />
          </FormField>
        </FormSection>

        <FormSection title="Reference & notes" icon={FileText} accent="finance">
          <FormField label="Reference">
            <input name="reference" type="text" className={inputClassName} disabled={submitting} />
          </FormField>
          <FormField label="Notes">
            <textarea name="notes" className={textareaClassName} rows={2} disabled={submitting} />
          </FormField>
        </FormSection>
      </form>
    </Modal>
  )
}
