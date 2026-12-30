import { useEffect, useMemo, useState } from 'react'
import type { ApiDeliveryListItem } from '../../api/types'
import { Modal } from '../ui/Modal'
import { FormField, inputClassName, selectClassName } from '../ui/FormField'
import { StatusBadge } from '../ui/StatusBadge'
import { useCashboxes } from '../../hooks/queries/useCashboxes'
import {
  apiPaymentStatusMap,
  mapApiStatus,
} from '../../lib/apiStatusMaps'
import { collectionAmounts, splitCollection } from '../../lib/collectionAmounts'
import { compareDecimalStrings, formatMoney, isPositiveDecimal } from '../../lib/formatters'
import { moneyInputError, parseMoneyInput } from '../../lib/moneyInput'

interface RecordCollectionModalProps {
  open: boolean
  onClose: () => void
  delivery: ApiDeliveryListItem | null
  customerName?: string
  shipmentNumber?: string
  submitting?: boolean
  driverMode?: boolean
  onSubmit: (
    amount: string,
    paymentMethod?: string,
    notes?: string,
    cashboxAccountId?: string,
    /** True only when the person ticked "keep the extra as the customer's advance". */
    confirmAdvance?: boolean,
  ) => Promise<void>
}

function subtractDecimalStrings(a: string, b: string): string {
  if (compareDecimalStrings(b, a) > 0) return '0.00'
  const [aWhole, aFrac = ''] = a.replace('-', '').split('.')
  const [bWhole, bFrac = ''] = b.replace('-', '').split('.')
  const maxLen = Math.max(aFrac.length, bFrac.length)
  const diff = BigInt(`${aWhole}${aFrac.padEnd(maxLen, '0')}`) - BigInt(`${bWhole}${bFrac.padEnd(maxLen, '0')}`)
  const diffStr = diff.toString().padStart(maxLen + 1, '0')
  const whole = diffStr.slice(0, -maxLen) || '0'
  const frac = diffStr.slice(-maxLen).padEnd(2, '0').slice(0, 2)
  return `${whole}.${frac}`
}

function splitText(amount: string, shippingLeft: string, limit: string, code: string): string {
  const s = splitCollection(amount, shippingLeft, limit)
  return [['shipping', s.shipping], ['goods', s.goods], ["the customer's advance", s.advance]].filter(([, v]) => isPositiveDecimal(v)).map(([k, v]) => `${k} ${formatMoney(v, code)}`).join(', ')
}

export function RecordCollectionModal({
  open,
  onClose,
  delivery,
  customerName,
  shipmentNumber,
  submitting = false,
  driverMode = false,
  onSubmit,
}: RecordCollectionModalProps) {
  const [amount, setAmount] = useState('')
  const [error, setError] = useState<string | null>(null)
  // Requirement 15: money above what is left becomes the customer's advance, but only when someone confirms it.
  const [keepExtra, setKeepExtra] = useState(false)
  // '' = nothing chosen yet, 'DRIVER' = the assigned driver is holding the cash, otherwise a cashbox id.
  const [cashWentTo, setCashWentTo] = useState('')
  // A driver holds the cash until the hand over, so no cashbox list is needed for them.
  const { data: cashboxList } = useCashboxes({ enabled: !driverMode, purpose: 'CUSTOMER_PAYS' })
  const cashboxes = cashboxList?.data

  useEffect(() => {
    if (open) {
      setError(null)
      setKeepExtra(false)
      const currencyId = delivery?.currency.id
      const lebanon =
        cashboxes?.find((a) => a.currency.id === currencyId && a.name.toLowerCase().includes('lebanon'))
        ?? cashboxes?.find((a) => a.currency.id === currencyId)
      setCashWentTo(lebanon?.id ?? '')
    }
  }, [open, delivery?.id, delivery?.currency.id, cashboxes])

  // The amount to collect is filled in; lower it when the customer pays part. Set once per opening, so a list that
  // refreshes behind the window never changes what the person typed.
  useEffect(() => {
    if (!open || !delivery) return
    const { toCollect } = collectionAmounts(delivery)
    setAmount(isPositiveDecimal(toCollect) ? toCollect : '')
  }, [open, delivery?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  const currencyCode = delivery?.currency.code ?? 'USD'
  const earning = delivery?.driverEarningAmount ?? '0'

  // P0-2: what is left at the door already takes off shipping the customer paid at the office.
  // Deposits / customer credit given to this delivery are not collected again either.
  const officeOnly = delivery?.officeCredit ?? '0.00'
  const depositCredit = delivery?.depositCredit ?? '0.00'
  // The same figures as on the driver's card, including the goods money when the office asked for it.
  const money = delivery ? collectionAmounts(delivery) : null
  const limit = money?.limit ?? '0.00'
  const paid = money?.paid ?? '0.00'

  const preview = useMemo(() => {
    if (!delivery) return null
    const collectedNow = amount.trim()
    const valid = Boolean(collectedNow) && isPositiveDecimal(collectedNow)
    const remaining = valid ? subtractDecimalStrings(limit, collectedNow) : limit
    const extra = valid ? subtractDecimalStrings(collectedNow, limit) : '0.00'
    const status = !isPositiveDecimal(remaining) ? 'PAID' : isPositiveDecimal(paid) || valid ? 'PARTIAL' : 'UNPAID'
    return { remaining, status, extra }
  }, [delivery, amount, limit, paid])

  if (!delivery || !money) return null

  const hasExtra = Boolean(preview && compareDecimalStrings(preview.extra, '0') > 0)

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    setError(null)
    const trimmed = amount.trim()
    const amountErr = moneyInputError(trimmed)
    if (amountErr) {
      setError(amountErr)
      return
    }
    const normalized = parseMoneyInput(trimmed)!
    if (compareDecimalStrings(normalized, limit) > 0 && !keepExtra) {
      setError(`This is more than what is left to pay (${formatMoney(limit, currencyCode)}). Tick the box below to keep the extra as the customer's advance, or lower the amount.`)
      return
    }
    const paymentMethod = String(new FormData(e.currentTarget).get('paymentMethod') ?? 'Cash')
    const notes = String(new FormData(e.currentTarget).get('notes') ?? '')
    // A driver always holds the cash until a hand over. Office staff say where the money went.
    const driverHolds = driverMode || cashWentTo === 'DRIVER'
    if (!driverHolds && !cashWentTo) {
      setError('Choose where the money went.')
      return
    }
    try {
      await onSubmit(normalized, paymentMethod, notes, driverHolds ? undefined : cashWentTo, hasExtra && keepExtra)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save the payment.')
    }
  }

  const ps = mapApiStatus(apiPaymentStatusMap, preview?.status ?? delivery.paymentStatus)

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Collect Payment"
      description={`${shipmentNumber ?? ''} · ${customerName ?? ''}`}
      className="max-w-md"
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
            form="record-collection-form"
            disabled={submitting}
            className="rounded-[var(--radius-md)] bg-[var(--color-action)] px-4 py-2 text-[13px] font-semibold text-[var(--color-text-inverse)] disabled:opacity-50"
          >
            {submitting ? 'Saving…' : 'Collect Payment'}
          </button>
        </>
      }
    >
      <form id="record-collection-form" onSubmit={handleSubmit} className="flex flex-col gap-4">
        <div className="grid grid-cols-2 gap-3 rounded-[var(--radius-md)] bg-[var(--color-surface-muted)] p-3 text-[13px]">
          <div>
            <p className="text-[11px] font-semibold uppercase text-[var(--color-text-muted)]">Total</p>
            <p className="font-bold">{formatMoney(money.total, currencyCode)}</p>
          </div>
          <div>
            <p className="text-[11px] font-semibold uppercase text-[var(--color-text-muted)]">Already Paid</p>
            <p className="font-bold">{formatMoney(paid, currencyCode)}</p>
          </div>
          <div className="col-span-2">
            <p className="text-[11px] font-semibold uppercase text-[var(--color-text-muted)]">To collect now</p>
            <p className="text-[20px] font-bold" data-testid="to-collect-now">{formatMoney(money.toCollect, currencyCode)}</p>
            {isPositiveDecimal(money.goodsLeft) && money.shippingLeft != null ? <p className="text-[12px] text-[var(--color-text-muted)]">Still unpaid: shipping {formatMoney(money.shippingLeft, currencyCode)}, goods {formatMoney(money.goodsLeft, currencyCode)}</p> : null}
            {delivery.driverCard?.note ? <p className="text-[12px] font-semibold">{delivery.driverCard.note}</p> : null}
          </div>
          {compareDecimalStrings(officeOnly, '0') > 0 ? (
            <div className="col-span-2">
              <p className="text-[11px] font-semibold uppercase text-[var(--color-text-muted)]">Paid at the office (shipping)</p>
              <p className="font-bold">{formatMoney(officeOnly, currencyCode)}</p>
            </div>
          ) : null}
          {compareDecimalStrings(depositCredit, '0') > 0 ? (
            <div className="col-span-2">
              <p className="text-[11px] font-semibold uppercase text-[var(--color-text-muted)]">Paid from the customer's deposit</p>
              <p className="font-bold">{formatMoney(depositCredit, currencyCode)}</p>
            </div>
          ) : null}
          {isPositiveDecimal(officeOnly) || isPositiveDecimal(depositCredit) ? (
            <p className="col-span-2 text-[12px] text-[var(--color-text-muted)]">Do not collect this again: it is already counted as paid.</p>
          ) : null}
        </div>
        {driverMode && isPositiveDecimal(earning) ? <p className="text-[12px] text-[var(--color-text-muted)]">Your delivery earning: <b>{formatMoney(earning, currencyCode)}</b></p> : null}
        <FormField label={`Paying Now (${currencyCode})`} required error={error ?? undefined}>
          <input
            name="amount"
            type="text"
            inputMode="decimal"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            className={inputClassName}
            required
            disabled={submitting}
          />
        </FormField>
        <FormField label="Payment Method">
          <select name="paymentMethod" className={inputClassName} defaultValue="Cash" disabled={submitting}>
            <option value="Cash">Cash</option>
            <option value="Bank Transfer">Bank Transfer</option>
            <option value="Check">Check</option>
          </select>
        </FormField>
        {driverMode ? (
          <p className="rounded-[var(--radius-md)] bg-[var(--color-info-bg)] px-3 py-2 text-[12px] text-[var(--color-info-text)]">
            You hold this money until you hand it over to the office. It is not office cash yet.
          </p>
        ) : (
          <FormField label="Where did the money go?" required>
            <select
              className={selectClassName}
              value={cashWentTo}
              onChange={(e) => setCashWentTo(e.target.value)}
              disabled={submitting}
            >
              <option value="">Choose…</option>
              {delivery.driver ? <option value="DRIVER">The driver is holding it ({delivery.driver.name})</option> : null}
              {(cashboxes ?? [])
                .filter((a) => a.currency.id === delivery.currency.id)
                .map((a) => (
                  <option key={a.id} value={a.id}>Office cashbox: {a.name}</option>
                ))}
            </select>
          </FormField>
        )}
        <FormField label="Notes">
          <input
            name="notes"
            type="text"
            className={inputClassName}
            placeholder="Optional reference or notes"
            disabled={submitting}
          />
        </FormField>
        {hasExtra && preview ? (
          <label className="flex items-start gap-2 rounded-[var(--radius-md)] border border-[var(--color-warning-border,var(--color-border))] bg-[var(--color-warning-bg,var(--color-surface-muted))] p-3 text-[12.5px]">
            <input type="checkbox" checked={keepExtra} onChange={(e) => { setKeepExtra(e.target.checked); setError(null) }} disabled={submitting} className="mt-0.5" />
            <span>
              The customer pays {formatMoney(preview.extra, currencyCode)} more than is left. Keep the extra as the customer&apos;s
              advance (it is recorded on the customer account, not on this delivery).
            </span>
          </label>
        ) : null}
        {money.shippingLeft != null && isPositiveDecimal(amount.trim()) ? (
          <p className="text-[12.5px]" data-testid="collection-split">This pays: {splitText(amount.trim(), money.shippingLeft, limit, currencyCode)}.</p>
        ) : null}
        {preview && (
          <div className="flex items-center justify-between text-[13px]">
            <span className="text-[var(--color-text-muted)]">
              Left to pay after this: {formatMoney(preview.remaining, currencyCode)}
            </span>
            <StatusBadge label={ps.label} variant={ps.variant} />
          </div>
        )}
      </form>
    </Modal>
  )
}
