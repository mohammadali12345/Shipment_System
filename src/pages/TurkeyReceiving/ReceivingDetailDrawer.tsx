import { CustomerMoneyStrip } from '../../components/customers/CustomerMoneyStrip'
import { customerLabel } from '../../lib/customerLabel'
import type { ReactNode } from 'react'
import { EntityLink } from '../../components/shared/EntityLink'
import { GoodsReturnsPanel } from './GoodsReturnsPanel'
import { GoodsCostPanel } from './GoodsCostPanel'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { apiErrorMessage } from '../../api/client'
import { receivingsApi } from '../../api/receivings'
import { useAuth } from '../../app/providers/AuthProvider'
import { useApp } from '../../app/providers/AppProvider'
import { CashboxSelect } from '../../components/finance/CashboxSelect'
import { Button } from '../../components/ui/Button'
import { FormField, inputClassName } from '../../components/ui/FormField'
import { Modal } from '../../components/ui/Modal'
import { RightDrawer } from '../../components/ui/RightDrawer'
import { StatusBadge } from '../../components/ui/StatusBadge'
import { useConfirmGoods, useConfirmReceivingWhatsapp, useCreateShipmentFromReceiving, useReceiving } from '../../hooks/queries/useReceivings'
import { useGoodsCommission, useTransferFee } from '../../hooks/queries/useMasterData'
import { percentOf, readPercent, TransferFeeField } from '../../components/finance/TransferFeeField'
import { moneyInputError, parseMoneyInput } from '../../lib/moneyInput'
import { apiReceivingStatusMap, mapApiStatus } from '../../lib/apiStatusMaps'
import { compareDecimalStrings, formatDate, formatWeight, formatWeightKg } from '../../lib/formatters'
import { addAmounts, subtractAmounts } from '../../lib/decimalMath'
import { buildWhatsAppChatUrl } from '../../lib/whatsappShare'
import { weightInputError } from '../../lib/weightInput'
import { useCurrencies } from '../../hooks/queries/useMasterData'

interface ReceivingDetailDrawerProps {
  receivingId: string | null
  onClose: () => void
}

function Row({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5 border-b border-[var(--color-border)] py-2.5 last:border-b-0">
      <dt className="text-[11px] font-semibold tracking-wide text-[var(--color-text-muted)] uppercase">
        {label}
      </dt>
      <dd className="text-[13px] font-medium text-[var(--color-text-primary)]">{value}</dd>
    </div>
  )
}

function GoodsPaymentModal({
  open,
  onClose,
  receivingId,
  customerName,
  merchantName,
  currencyId,
  currencyCode,
  invoiceValue,
}: {
  open: boolean
  onClose: () => void
  receivingId: string
  customerName: string
  merchantName: string
  currencyId?: string
  currencyCode: string
  invoiceValue: string
}) {
  const { can } = useAuth()
  const { showToast } = useApp()
  const confirm = useConfirmGoods(receivingId)
  const [responsibility, setResponsibility] = useState<'CUSTOMER_DIRECT' | 'COMPANY_ADVANCES' | ''>('')
  const [paidNow, setPaidNow] = useState('')
  const [fundedInput, setFundedInput] = useState<string | null>(null)
  const [percentInput, setPercentInput] = useState<string | null>(null)
  const commissionQuery = useGoodsCommission()
  const canChangeCommission = can('settings:write')
  const standardPercent = commissionQuery.data?.percent ?? 1
  const fundedText = fundedInput ?? invoiceValue
  const percentText = canChangeCommission ? (percentInput ?? String(standardPercent)) : String(standardPercent)
  const fundedNum = Number((parseMoneyInput(fundedText) ?? '0').replace(',', '.'))
  const percentNum = Number(percentText.replace(',', '.'))
  const invoiceNum = Number(invoiceValue)
  const commissionNum = Number.isFinite(fundedNum) && Number.isFinite(percentNum) ? Math.round(fundedNum * percentNum) / 100 : 0
  // Fee for sending the money outside: the Admin's standard percent, or another one chosen here by the Admin.
  const feeQuery = useTransferFee()
  const [feeInput, setFeeInput] = useState<string | null>(null)
  const feeText = canChangeCommission ? (feeInput ?? String(feeQuery.data?.percent ?? 0)) : String(feeQuery.data?.percent ?? 0)
  const feePercent = readPercent(feeText)
  const feeNum = Number.isFinite(fundedNum) ? percentOf(fundedNum, feePercent ?? 0) : 0
  const customerPaysDirect = Math.max(0, invoiceNum - (Number.isFinite(fundedNum) ? fundedNum : 0))
  const [cashboxId, setCashboxId] = useState('')
  const [error, setError] = useState<string | null>(null)
  const canPayMerchant = can('finance:write')

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    if (!responsibility) return setError('Choose who deals with the merchant.')
    let companyPaidNow: string | undefined
    let fundedAmount: string | undefined
    let commissionPercent: number | undefined
    if (responsibility === 'COMPANY_ADVANCES') {
      const fErr = moneyInputError(fundedText)
      if (fErr) return setError(`Amount we fund: ${fErr}`)
      fundedAmount = parseMoneyInput(fundedText) ?? undefined
      if (!(fundedNum > 0)) return setError('The amount we fund must be more than zero. If the customer pays everything, choose the first option.')
      if (fundedNum > invoiceNum) return setError('We cannot fund more than the goods value.')
      if (!Number.isFinite(percentNum) || percentNum < 0 || percentNum > 100) return setError('Enter a commission from 0 to 100.')
      commissionPercent = percentNum
      if (feeQuery.data == null) return setError('The transfer fee is still loading. Try again in a moment.')
      if (feePercent == null) return setError('Enter a transfer fee from 0 to 100.')
    }
    if (responsibility === 'COMPANY_ADVANCES' && paidNow.trim()) {
      const err = moneyInputError(paidNow)
      if (err) return setError(err)
      companyPaidNow = parseMoneyInput(paidNow) ?? undefined
      if (Number(companyPaidNow ?? '0') > fundedNum) return setError('We cannot pay the merchant more than the amount we fund.')
      if (!cashboxId) return setError('Choose the cashbox the merchant was paid from.')
    }
    try {
      await confirm.mutateAsync({
        responsibility,
        fundedAmount,
        commissionPercent,
        transferFeePercent: responsibility === 'COMPANY_ADVANCES' && feePercent ? feePercent : undefined,
        companyPaidNow,
        cashboxAccountId: companyPaidNow ? cashboxId : undefined,
      })
      showToast('Goods payment confirmed.', 'success')
      onClose()
    } catch (err) {
      setError(apiErrorMessage(err, 'Could not confirm goods payment.'))
    }
  }

  const choice = (value: 'CUSTOMER_DIRECT' | 'COMPANY_ADVANCES', title: string, text: string) => (
    <button
      type="button"
      onClick={() => setResponsibility(value)}
      aria-pressed={responsibility === value}
      className={`rounded-[var(--radius-md)] border p-3 text-left ${
        responsibility === value
          ? 'border-[var(--color-brand-link)] bg-[var(--color-info-bg)]'
          : 'border-[var(--color-border)] hover:bg-[var(--color-surface-muted)]'
      }`}
    >
      <span className="block text-[13px] font-semibold">{title}</span>
      <span className="mt-0.5 block text-[12px] text-[var(--color-text-secondary)]">{text}</span>
    </button>
  )

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Who pays the merchant?"
      description={`${merchantName} · goods for ${customerName} · ${currencyCode} ${invoiceValue}`}
      className="max-w-lg"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={confirm.isPending}>Cancel</Button>
          <Button type="submit" form="goods-payment-form" loading={confirm.isPending}>Confirm</Button>
        </>
      }
    >
      <form id="goods-payment-form" onSubmit={submit} className="flex flex-col gap-3">
        {choice('CUSTOMER_DIRECT', 'The customer deals with the merchant', 'The customer pays the merchant themselves. We record nothing for the goods.')}
        {choice('COMPANY_ADVANCES', 'We pay the merchant (all or part)', `We fund some or all of the goods. The customer owes us what we fund, plus a commission and the money transfer fee on that part only.`)}
        {responsibility === 'COMPANY_ADVANCES' ? (
          <div className="flex flex-col gap-3 rounded-[var(--radius-md)] bg-[var(--color-surface-muted)] p-3">
            <FormField label={`Amount we fund (${currencyCode})`} hint={`Goods value is ${currencyCode} ${invoiceValue}. The rest is paid by the customer to the merchant.`}>
              <input className={inputClassName} inputMode="decimal" value={fundedText} onChange={(e) => setFundedInput(e.target.value)} />
            </FormField>
            <FormField label="Commission on the amount we fund (%)" hint={canChangeCommission ? 'Standard commission is set in Settings > Pricing. You can use another percentage for this receiving.' : 'Standard commission, set by the Admin.'}>
              <input
                className={inputClassName}
                inputMode="decimal"
                value={percentText}
                readOnly={!canChangeCommission}
                onChange={(e) => setPercentInput(e.target.value)}
              />
            </FormField>
            <TransferFeeField value={feeText} onChange={setFeeInput} readOnly={!canChangeCommission} hint={canChangeCommission ? 'For sending the money outside. Charged to the customer on the amount we fund. The standard is set in Settings > Pricing.' : 'For sending the money outside. Standard fee, set by the Admin.'} />
            <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 text-[12.5px]">
              <dt className="text-[var(--color-text-secondary)]">Customer pays the merchant directly</dt>
              <dd className="text-right font-semibold tabular-nums">{currencyCode} {customerPaysDirect.toFixed(2)}</dd>
              <dt className="text-[var(--color-text-secondary)]">We fund (money to get back, not income)</dt>
              <dd className="text-right font-semibold tabular-nums">{currencyCode} {Number.isFinite(fundedNum) ? fundedNum.toFixed(2) : '0.00'}</dd>
              <dt className="text-[var(--color-text-secondary)]">Commission (our income)</dt>
              <dd className="text-right font-semibold tabular-nums">{currencyCode} {commissionNum.toFixed(2)}</dd>
              <dt className="text-[var(--color-text-secondary)]">Money transfer fee</dt>
              <dd className="text-right font-semibold tabular-nums">{currencyCode} {feeNum.toFixed(2)}</dd>
              <dt className="border-t border-[var(--color-border)] pt-1 font-semibold">Customer will owe us for goods</dt>
              <dd className="border-t border-[var(--color-border)] pt-1 text-right font-bold tabular-nums">{currencyCode} {((Number.isFinite(fundedNum) ? fundedNum : 0) + commissionNum + feeNum).toFixed(2)}</dd>
              <dt className="text-[var(--color-text-secondary)]">We owe the merchant</dt>
              <dd className="text-right font-semibold tabular-nums">{currencyCode} {Number.isFinite(fundedNum) ? fundedNum.toFixed(2) : '0.00'}</dd>
            </dl>
          </div>
        ) : null}
        {responsibility === 'COMPANY_ADVANCES' && canPayMerchant ? (
          <div className="flex flex-col gap-3 rounded-[var(--radius-md)] bg-[var(--color-surface-muted)] p-3">
            <FormField label={`Cash we already paid the merchant (${currencyCode})`} hint="Leave empty if we have not paid the merchant yet. It cannot be more than the amount we fund.">
              <input className={inputClassName} inputMode="decimal" value={paidNow} onChange={(e) => setPaidNow(e.target.value)} />
            </FormField>
            {paidNow.trim() ? (
              <CashboxSelect currencyId={currencyId} value={cashboxId} onChange={setCashboxId} required purpose="MERCHANT_PAID" label="Cash is paid from" hint="Merchants are always paid from the Turkey cashbox." />
            ) : null}
          </div>
        ) : null}
        <p className="text-[12px] text-[var(--color-text-muted)]">
          You can only confirm this once. Later payments are recorded on the customer and merchant accounts.
        </p>
        {error ? <p role="alert" className="text-[13px] font-medium text-[var(--color-danger-text)]">{error}</p> : null}
      </form>
    </Modal>
  )
}

function CreateLineShipmentModal({
  open,
  onClose,
  receivingId,
  lineId,
  customerName,
}: {
  open: boolean
  onClose: () => void
  receivingId: string
  lineId: string
  customerName: string
}) {
  const { showToast } = useApp()
  const createShipment = useCreateShipmentFromReceiving()
  const currenciesQuery = useCurrencies()
  const currencies = currenciesQuery.data ?? []
  const [method, setMethod] = useState<'AIR' | 'SEA' | 'LAND'>('AIR')
  const [currencyId, setCurrencyId] = useState('')
  const [ratePerKg, setRatePerKg] = useState('')
  const [error, setError] = useState<string | null>(null)

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    if (!currencyId) return setError('Select a shipping currency.')
    try {
      const result = await createShipment.mutateAsync({
        receivingId,
        input: {
          method,
          shippingCurrencyId: currencyId,
          shippingRatePerKg: ratePerKg || undefined,
          lineId,
        },
      })
      showToast(`Shipment ${result.shipmentNumber} created.`, 'success')
      onClose()
    } catch (err) {
      setError(apiErrorMessage(err, 'Could not create shipment.'))
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Create shipment"
      description={`For ${customerName}`}
      className="max-w-md"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={createShipment.isPending}>Cancel</Button>
          <Button type="submit" form="create-line-shipment-form" loading={createShipment.isPending}>Create</Button>
        </>
      }
    >
      <form id="create-line-shipment-form" onSubmit={submit} className="flex flex-col gap-3">
        <FormField label="Method" required>
          <select className={inputClassName} value={method} onChange={(e) => setMethod(e.target.value as 'AIR' | 'SEA' | 'LAND')}>
            <option value="AIR">Air</option>
            <option value="SEA">Sea</option>
            <option value="LAND">Land</option>
          </select>
        </FormField>
        <FormField label="Shipping currency" required>
          <select className={inputClassName} value={currencyId} onChange={(e) => setCurrencyId(e.target.value)} required>
            <option value="" disabled>Select…</option>
            {currencies.map((c) => (
              <option key={c.id} value={c.id}>{c.code} — {c.name}</option>
            ))}
          </select>
        </FormField>
        <FormField label="Rate per KG" hint="Leave blank to use the customer's default rate.">
          <input className={inputClassName} inputMode="decimal" value={ratePerKg} onChange={(e) => setRatePerKg(e.target.value)} placeholder="e.g. 4.50" />
        </FormField>
        {error ? <p role="alert" className="text-[13px] font-medium text-[var(--color-danger-text)]">{error}</p> : null}
      </form>
    </Modal>
  )
}

export function ReceivingDetailDrawer({ receivingId, onClose }: ReceivingDetailDrawerProps) {
  const { can } = useAuth()
  const { showToast } = useApp()
  const [goodsOpen, setGoodsOpen] = useState(false)
  const [whatsappStep, setWhatsappStep] = useState<'idle' | 'sent'>('idle')
  const [lineShipmentModal, setLineShipmentModal] = useState<{ lineId: string; customerName: string } | null>(null)
  const [confirmWeightInput, setConfirmWeightInput] = useState('')
  const [confirmWeightError, setConfirmWeightError] = useState<string | null>(null)
  const [confirmWeightLoading, setConfirmWeightLoading] = useState(false)
  // P0-4: a receiving shared by several customers needs the weight of each customer's line, not only the total.
  const [lineWeightInputs, setLineWeightInputs] = useState<Record<string, string>>({})
  const query = useReceiving(receivingId ?? undefined)
  const receiving = query.data
  const status = receiving ? mapApiStatus(apiReceivingStatusMap, receiving.status) : null
  const confirmWhatsapp = useConfirmReceivingWhatsapp(receivingId ?? '')
  const isMultiCustomer = (receiving?.lines?.length ?? 0) > 1
  const unweighedLines = (receiving?.lines ?? []).filter((l) => l.weightKg == null || l.weightKg === '')
  const knownLineWeight = (receiving?.lines ?? []).filter((l) => !(l.weightKg == null || l.weightKg === '')).reduce((s, l) => s + Number(l.weightKg), 0)
  const lineTotal = unweighedLines.length > 1 && unweighedLines.every((l) => Number(lineWeightInputs[l.id]) > 0)
    ? (knownLineWeight + unweighedLines.reduce((s, l) => s + Number(lineWeightInputs[l.id]), 0)).toFixed(3).replace(/\.?0+$/, '')
    : null

  return (
    <RightDrawer
      open={Boolean(receivingId)}
      onClose={onClose}
      title={receiving?.receivingNumber ?? 'Receiving'}
      subtitle="Goods received in Turkey"
      footer={
        <button
          type="button"
          onClick={onClose}
          className="rounded-[var(--radius-md)] border border-[var(--color-border)] px-4 py-2.5 text-[13px] font-semibold"
        >
          Close
        </button>
      }
    >
      {query.isLoading && !receiving ? (
        <p className="text-[13px] text-[var(--color-text-muted)]">Loading receiving…</p>
      ) : null}
      {query.isError ? (
        <p className="text-[13px] text-[var(--color-danger-text)]">
          {apiErrorMessage(query.error, 'Failed to load receiving.')}
        </p>
      ) : null}
      {receiving ? (
        <dl className="flex flex-col">
          <div className="mb-3">
            {status ? <StatusBadge label={status.label} variant={status.variant} /> : null}
          </div>
          <div className="mb-3 flex flex-col gap-3">
            {[...new Map((receiving.lines?.length ? receiving.lines.map((l) => [l.customerId, l.customer?.name] as const) : [[receiving.customer.id, receiving.customer.name] as const])).entries()].map(([id, name]) => (
              <CustomerMoneyStrip key={id} customerId={id} title={`Money of ${name ?? 'the customer'}`} />
            ))}
          </div>
          <Row label="Customer" value={<EntityLink kind="customer" id={receiving.customer.id} onClick={onClose}>{`${receiving.customer.code} · ${receiving.customer.name}`}</EntityLink>} />
          <Row label="Customer parcel #" value={`#${receiving.customerParcelSeq}`} />
          <Row label="Merchant" value={<EntityLink kind="merchant" id={receiving.merchant.id} onClick={onClose}>{receiving.merchant.name}</EntityLink>} />
          {receiving.customerOrder || !isMultiCustomer ? <Row label="Order" value={[receiving.customerOrder?.orderNumber, receiving.merchantOrder?.merchantOrderNumber].filter(Boolean).join(' · ') || 'No order'} /> : null}
          <Row label="Goods type" value={receiving.goodsType.name} />
          <Row label="Description" value={receiving.description || '—'} />
          <Row label="Parcels / pieces" value={`${receiving.parcels} / ${receiving.pieces}`} />
          <Row label="Weight" value={formatWeight(receiving.weightKg)} />
          <Row
            label="Goods invoice value"
            value={receiving.noGoodsValue ? 'No goods value' : `${receiving.goodsInvoiceValue} ${receiving.goodsCurrency?.code ?? ''}`}
          />
          <Row
            label="Goods payment"
            value={[
              receiving.goodsPaymentStatus.replace(/_/g, ' '),
              receiving.goodsPaymentArrangement
                ? receiving.goodsPaymentArrangement.replace(/_/g, ' ')
                : null,
              receiving.goodsAmountPaid
                ? `paid ${receiving.goodsAmountPaid} ${receiving.goodsCurrency?.code ?? ''}`
                : null,
            ]
              .filter(Boolean)
              .join(' · ')}
          />
          <div className="flex flex-col gap-1.5 border-b border-[var(--color-border)] py-2.5">
            <dt className="text-[11px] font-semibold tracking-wide text-[var(--color-text-muted)] uppercase">
              Who pays the merchant
            </dt>
            <dd className="text-[13px] font-medium text-[var(--color-text-primary)]">
              {receiving.noGoodsValue
                ? 'No goods value, so there is no goods money to pay or confirm.'
                : receiving.goodsPostedAt
                ? receiving.goodsResponsibility === 'COMPANY_ADVANCES'
                  ? receiving.goodsFundedAmount != null
                  ? `We funded ${receiving.goodsCurrency?.code ?? ''} ${receiving.goodsFundedAmount} of ${receiving.goodsInvoiceValue}` +
                    (compareDecimalStrings(receiving.goodsInvoiceValue, receiving.goodsFundedAmount) > 0
                      ? `; the customer paid the merchant ${subtractAmounts(receiving.goodsInvoiceValue, receiving.goodsFundedAmount)} directly`
                      : '') +
                    `. Commission ${receiving.goodsCommissionRate ? Number(receiving.goodsCommissionRate) : 0}% = ${receiving.goodsCommissionAmount ?? '0.00'}.${Number(receiving.goodsTransferFeeAmount ?? 0) > 0 ? ` Money transfer fee ${Number(receiving.goodsTransferFeeRate)}% = ${receiving.goodsTransferFeeAmount}.` : ''} ${receiving.goodsSplit?.length ? 'The customers owe us' : 'The customer owes us'} ${addAmounts(addAmounts(receiving.goodsFundedAmount, receiving.goodsCommissionAmount ?? '0'), receiving.goodsTransferFeeAmount ?? '0')}.`
                  : `We deal with the merchant. The customer owes us ${receiving.goodsCurrency?.code ?? ''} ${receiving.goodsInvoiceValue}.`
                  : 'The customer deals with the merchant. Nothing recorded by us.'
                : 'Not confirmed yet. Nothing is recorded for the goods.'}
            </dd>
            {receiving.goodsSplit?.length ? (
              <dd className="text-[12.5px] text-[var(--color-text-secondary)]">
                <span className="font-semibold">Shared carton — each customer is charged only for their own goods:</span>
                <ul className="mt-1 flex flex-col gap-0.5">
                  {receiving.goodsSplit.map((x) => (
                    <li key={x.lineId} className="tabular-nums">
                      {x.customerCode ?? ''} {x.customerName ?? ''}: goods {x.funded}{Number(x.commission) > 0 ? ` + commission ${x.commission}` : ''}{Number(x.transferFee ?? 0) > 0 ? ` + transfer fee ${x.transferFee}` : ''} = {addAmounts(addAmounts(x.funded, x.commission), x.transferFee ?? '0')}
                    </li>
                  ))}
                </ul>
              </dd>
            ) : null}
            {!receiving.goodsPostedAt && !receiving.noGoodsValue && can('receiving:write') ? (
              <div>
                <Button size="sm" variant="secondary" onClick={() => setGoodsOpen(true)}>
                  Confirm who pays the merchant
                </Button>
              </div>
            ) : null}
          </div>
          <GoodsCostPanel receiving={receiving} />
          <GoodsReturnsPanel receiving={receiving} />
          <Row label="Package / bag #" value={receiving.packageBagNumber || '—'} />
          <Row label="Received" value={formatDate(receiving.receivedAt)} />
          <Row label="Created" value={formatDate(receiving.createdAt)} />
          <Row label="Notes" value={receiving.notes || '—'} />
          {/* Confirm weight for INCOMPLETE receivings */}
          {can('receiving:write') && receiving.status === 'INCOMPLETE' ? (
            <div className="flex flex-col gap-2 border-b border-[var(--color-border)] py-2.5">
              <dt className="text-[11px] font-semibold tracking-wide text-[var(--color-danger)] uppercase">
                Weight not measured
              </dt>
              <dd className="text-[13px] text-[var(--color-text-muted)]">
                This receiving is incomplete. Enter the measured weight to mark it as received and allow shipment creation.
              </dd>
              {unweighedLines.length > 1 ? (
                <div className="flex flex-col gap-2">
                  {unweighedLines.map((line) => (
                    <FormField key={line.id} label={`${line.customer.code} · ${line.customer.name} (kg)`} required>
                      <input
                        className={inputClassName}
                        inputMode="decimal"
                        placeholder="e.g. 8.5"
                        value={lineWeightInputs[line.id] ?? ''}
                        onChange={(e) => { setLineWeightInputs((prev) => ({ ...prev, [line.id]: e.target.value })); setConfirmWeightError(null) }}
                      />
                    </FormField>
                  ))}
                </div>
              ) : null}
              <div className="flex items-end gap-2">
                <div className="flex-1">
                  {unweighedLines.length > 1 ? (
                    <FormField label="Total weight (kg)" error={confirmWeightError ?? undefined}>
                      <input className={inputClassName} value={lineTotal ?? '—'} readOnly aria-readonly />
                    </FormField>
                  ) : (
                  <FormField label="Weight (kg)" required error={confirmWeightError ?? undefined}>
                    <input
                      className={inputClassName}
                      inputMode="decimal"
                      placeholder="e.g. 8.5"
                      value={confirmWeightInput}
                      onChange={(e) => { setConfirmWeightInput(e.target.value); setConfirmWeightError(null) }}
                    />
                  </FormField>
                  )}
                </div>
                <Button
                  size="sm"
                  variant="primary"
                  disabled={confirmWeightLoading}
                  onClick={async () => {
                    let total = confirmWeightInput
                    let lineWeights: Record<string, string> | undefined
                    if (unweighedLines.length > 1) {
                      for (const line of unweighedLines) {
                        const lineErr = weightInputError(lineWeightInputs[line.id] ?? '')
                        if (lineErr) { setConfirmWeightError(`${customerLabel(line.customer)}: ${lineErr}`); return }
                      }
                      if (lineTotal == null) { setConfirmWeightError('Enter the weight of each customer.'); return }
                      total = lineTotal
                      lineWeights = Object.fromEntries(unweighedLines.map((l) => [l.id, lineWeightInputs[l.id]!]))
                    } else {
                      const err = weightInputError(confirmWeightInput)
                      if (err) { setConfirmWeightError(err); return }
                    }
                    setConfirmWeightLoading(true)
                    try {
                      await receivingsApi.confirmWeight(receiving.id, total, lineWeights)
                      await query.refetch()
                      showToast('Weight confirmed. Receiving is now ready.', 'success')
                      setConfirmWeightInput('')
                      setLineWeightInputs({})
                    } catch (e) {
                      showToast(apiErrorMessage(e, 'Could not confirm weight.'), 'error')
                    } finally {
                      setConfirmWeightLoading(false)
                    }
                  }}
                >
                  Confirm
                </Button>
              </div>
            </div>
          ) : null}
          {/* WhatsApp notification to customer */}
          {can('receiving:write') && receiving.customer.phone ? (
            <div className="flex flex-col gap-2 border-b border-[var(--color-border)] py-2.5">
              <dt className="text-[11px] font-semibold tracking-wide text-[var(--color-text-muted)] uppercase">
                Customer notification
              </dt>
              {receiving.whatsappNotifiedAt ? (
                <dd className="text-[13px] text-[var(--color-text-muted)]">
                  ✓ Notified {formatDate(receiving.whatsappNotifiedAt)}
                </dd>
              ) : whatsappStep === 'sent' ? (
                <div className="flex flex-col gap-2">
                  <p className="text-[13px] text-[var(--color-text-muted)]">Did you send the WhatsApp message?</p>
                  <div className="flex gap-2">
                    <Button
                      size="sm"
                      variant="primary"
                      disabled={confirmWhatsapp.isPending}
                      onClick={async () => {
                        try {
                          await confirmWhatsapp.mutateAsync()
                          setWhatsappStep('idle')
                          showToast('Notification recorded.', 'success')
                        } catch {
                          showToast('Could not record notification.', 'error')
                        }
                      }}
                    >
                      Yes, sent
                    </Button>
                    <Button size="sm" variant="secondary" onClick={() => setWhatsappStep('idle')}>
                      Cancel
                    </Button>
                  </div>
                </div>
              ) : (
                <dd className="flex flex-col gap-2">
                  <p className="text-[13px] text-[var(--color-text-muted)]">
                    Send the customer a WhatsApp message about their goods arriving.
                  </p>
                  <a
                    href={buildWhatsAppChatUrl(
                      receiving.customer.phone,
                      `Hello ${receiving.customer.name},\n\nYour goods have arrived in Turkey and are being processed.\n\nMerchant: ${receiving.merchant.name}\nGoods: ${receiving.goodsType.name}${receiving.description ? ` — ${receiving.description}` : ''}\nParcels: ${receiving.parcels} · Pieces: ${receiving.pieces} · Weight: ${receiving.weightKg} KG\nRef: ${receiving.receivingNumber}\n\nThank you.`,
                    )}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex w-fit items-center gap-1.5 rounded-[var(--radius-md)] bg-[#25D366] px-3 py-1.5 text-[13px] font-semibold text-white hover:bg-[#1ebe5d]"
                    onClick={() => setWhatsappStep('sent')}
                  >
                    Open WhatsApp
                  </a>
                </dd>
              )}
            </div>
          ) : null}
          {/* Shipment section — single-customer or multi-customer per-line */}
          {isMultiCustomer ? (
            <div className="flex flex-col gap-1.5 border-b border-[var(--color-border)] py-2.5">
              <dt className="text-[11px] font-semibold tracking-wide text-[var(--color-text-muted)] uppercase">
                Shipments (multi-customer)
              </dt>
              {(receiving.lines ?? []).map((line) => (
                <div key={line.id} className="rounded-[var(--radius-md)] border border-[var(--color-border)] p-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-[13px] font-semibold">{line.customer.code} · {line.customer.name}</p>
                      <p className="text-[12px] text-[var(--color-text-secondary)]">
                        {line.pieces} pcs · {formatWeightKg(line.weightKg)} KG
                        {line.goodsType ? ` · ${line.goodsType.name}` : ''}
                        {line.customerOrder ? ` · Order ${[line.customerOrder.orderNumber, line.merchantOrder?.merchantOrderNumber].filter(Boolean).join(' · ')}` : ''}
                      </p>
                    </div>
                    {line.shipment ? (
                      <Link
                        to={`/shipments/${line.shipment.id}`}
                        className="shrink-0 text-[13px] font-semibold text-[var(--color-brand-link)] hover:underline"
                        onClick={onClose}
                      >
                        {line.shipment.shipmentNumber}
                      </Link>
                    ) : can('shipments:write') ? (
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => setLineShipmentModal({ lineId: line.id, customerName: `${line.customer.code} · ${line.customer.name}` })}
                      >
                        Create shipment
                      </Button>
                    ) : (
                      <span className="text-[12px] text-[var(--color-text-muted)]">No shipment</span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="py-2.5">
              <dt className="text-[11px] font-semibold tracking-wide text-[var(--color-text-muted)] uppercase">
                Shipment
              </dt>
              <dd className="mt-1 text-[13px]">
                {receiving.shipment ? (
                  <Link
                    to={`/shipments/${receiving.shipment.id}`}
                    className="font-semibold text-[var(--color-brand-link)] hover:underline"
                    onClick={onClose}
                  >
                    {receiving.shipment.shipmentNumber}
                  </Link>
                ) : (
                  'Not created yet'
                )}
              </dd>
            </div>
          )}
        </dl>
      ) : null}
      {receiving ? (
        <GoodsPaymentModal
          open={goodsOpen}
          onClose={() => setGoodsOpen(false)}
          receivingId={receiving.id}
          customerName={customerLabel(receiving.customer)}
          merchantName={receiving.merchant.name}
          currencyId={receiving.goodsCurrency?.id}
          currencyCode={receiving.goodsCurrency?.code ?? ''}
          invoiceValue={receiving.goodsInvoiceValue}
        />
      ) : null}
      {receiving && lineShipmentModal ? (
        <CreateLineShipmentModal
          open={Boolean(lineShipmentModal)}
          onClose={() => setLineShipmentModal(null)}
          receivingId={receiving.id}
          lineId={lineShipmentModal.lineId}
          customerName={lineShipmentModal.customerName}
        />
      ) : null}
    </RightDrawer>
  )
}
