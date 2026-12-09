import { CustomerMoneyStrip } from '../../components/customers/CustomerMoneyStrip'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { apiErrorMessage } from '../../api/client'
import type { CreateReceivingInput, ReceivingLineInput } from '../../api/receivings'
import { useApp } from '../../app/providers/AppProvider'
import { useAuth } from '../../app/providers/AuthProvider'
import { FormField, inputClassName, textareaClassName } from '../../components/ui/FormField'
import { RightDrawer } from '../../components/ui/RightDrawer'
import { useCustomer, useCustomerReceivingContext } from '../../hooks/queries/useCustomers'
import { CustomerCombobox, type CustomerPick } from '../../components/customers/CustomerCombobox'
import { StatusBadge } from '../../components/ui/StatusBadge'
import { CustomerGoodsContext, MO_STAGE, type LinkedCustomerOrder, type LinkedMerchantOrder } from './CustomerGoodsContext'
import { useCreateReceiving } from '../../hooks/queries/useReceivings'
import { useCurrencies, useGoodsTypes, useMerchants } from '../../hooks/queries/useMasterData'
import { useOpenMerchantOrders } from '../../hooks/queries/useCustomerOrders'
import { useFormDraft } from '../../hooks/useFormDraft'
import { BusinessDateInput } from '../../components/forms/BusinessDateInput'
import { EntitySearchSelect } from '../../components/forms/EntitySearchSelect'
import { RemotePicker } from '../../components/forms/RemotePicker'
import { useMerchantPicker } from '../../hooks/queries/usePickerOptions'
import { SelectedEntityPreview } from '../../components/forms/SelectedEntityPreview'
import { useDebouncedValue } from '../../hooks/useDebouncedValue'
import { AddMerchantDrawer } from '../Merchants/AddMerchantDrawer'
import { todayIsoDateLocal } from '../../lib/businessDates'
import { formatDateTime } from '../../lib/formatters'
import { goodsValueInput, parseWeightInput, weightInputError } from '../../lib/weightInput'
import { clearFormDraft } from '../../offline/formDrafts'
import { listActiveQueueItems } from '../../offline/queueStore'
import type { QueueItem } from '../../offline/types'

let _lineCounter = 0
function newLineId() { return `line-${++_lineCounter}` }

interface ReceivingLineDraft {
  _id: string
  customerId: string
  customerPick: CustomerPick | null
  merchantId: string
  goodsTypeId: string
  description: string
  pieces: string
  weightKg: string
  goodsInvoiceValue: string
  noGoodsValue: boolean
  goodsCurrencyId: string
}

function emptyLine(defaultCurrencyId: string): ReceivingLineDraft {
  return {
    _id: newLineId(),
    customerId: '',
    customerPick: null,
    merchantId: '',
    goodsTypeId: '',
    description: '',
    pieces: '1',
    weightKg: '',
    goodsInvoiceValue: '',
    noGoodsValue: false,
    goodsCurrencyId: defaultCurrencyId,
  }
}

interface ReceiveGoodsDrawerProps {
  open: boolean
  onClose: () => void
  onSaved?: () => void
  initialCustomerId?: string
  /** Opened from an order's merchant: the merchant and its merchant order are filled in (when no draft is waiting). */
  initialMerchantId?: string
  initialMerchantName?: string
  initialMerchantOrderId?: string
  /** Opened from an order's goods without a merchant order: the goods are linked to the order itself. */
  initialCustomerOrderId?: string
}

export interface ReceivingFormDraft {
  customerId: string
  merchantId: string
  merchantOrderId: string
  /** Customer order linked directly, without a merchant order. */
  customerOrderId?: string
  goodsTypeId: string
  description: string
  parcels: string
  pieces: string
  weightKg: string
  packageBagNumber: string
  referenceAirportNumber: string
  externalDocumentNumber: string
  goodsInvoiceValue: string
  /** "No goods value": chosen on purpose when the goods have no value. */
  noGoodsValue?: boolean
  goodsPaymentArrangement: string
  goodsAmountPaid: string
  paymentConfirmed: string
  receivedAt: string
  notes: string
}

function emptyReceivingDraft(): ReceivingFormDraft {
  return {
    customerId: '',
    merchantId: '',
    merchantOrderId: '',
    customerOrderId: '',
    goodsTypeId: '',
    description: '',
    parcels: '',
    pieces: '',
    weightKg: '',
    packageBagNumber: '',
    referenceAirportNumber: '',
    externalDocumentNumber: '',
    goodsInvoiceValue: '',
    noGoodsValue: false,
    goodsPaymentArrangement: 'FULL_PAYMENT',
    goodsAmountPaid: '0',
    paymentConfirmed: 'no',
    receivedAt: todayIsoDateLocal(),
    notes: '',
  }
}

export function ReceiveGoodsDrawer({ open, onClose, onSaved, initialCustomerId, initialMerchantId, initialMerchantName, initialMerchantOrderId, initialCustomerOrderId }: ReceiveGoodsDrawerProps) {
  const { showToast } = useApp()
  const { can } = useAuth()
  const navigate = useNavigate()
  const createReceiving = useCreateReceiving()
  const [_pendingCustomers, setPendingCustomers] = useState<QueueItem[]>([])
  const { showRestoredBanner, restoredAt, persist, clear, dismissBanner, loadDraft } = useFormDraft<ReceivingFormDraft>(
    'receiving-new',
    open,
  )
  const [form, setForm] = useState<ReceivingFormDraft>(emptyReceivingDraft)
  const appliedRestore = useRef(false)
  const [multiCustomer, setMultiCustomer] = useState(false)
  const [lines, setLines] = useState<ReceivingLineDraft[]>([])
  const [formErrors, setFormErrors] = useState<Record<string, string>>({})
  const formRef = useRef<HTMLFormElement>(null)

  const [customerPick, setCustomerPick] = useState<CustomerPick | null>(null)
  const [linkedInfo, setLinkedInfo] = useState<LinkedMerchantOrder | null>(null)
  const [merchantSearch, setMerchantSearch] = useState('')
  const [addMerchantOpen, setAddMerchantOpen] = useState(false)
  const debouncedMerchantSearch = useDebouncedValue(merchantSearch, 300)

  const merchantsQuery = useMerchants({
    page: 1,
    pageSize: 20,
    search: debouncedMerchantSearch || undefined,
  })
  const { data: goodsTypes = [] } = useGoodsTypes()
  const { data: currencies = [] } = useCurrencies()

  const merchants = merchantsQuery.data?.data ?? []

  // The picker keeps what it showed; a restored draft or a deep link only has the id, so the detail fills it in.
  const { data: customerDetail } = useCustomer(form.customerId && customerPick?.id !== form.customerId ? form.customerId : undefined)
  const selectedCustomer: CustomerPick | null = form.customerId
    ? (customerPick?.id === form.customerId
        ? customerPick
        : customerDetail
          ? { id: customerDetail.id, name: customerDetail.name, code: customerDetail.code, phone: customerDetail.phone, area: customerDetail.area?.name ?? null, status: customerDetail.status }
          : { id: form.customerId, name: 'Loading customer…' })
    : null
  const selectedMerchant = merchants.find((m) => m.id === form.merchantId) ?? undefined
  const { data: openMerchantOrders = [] } = useOpenMerchantOrders(form.merchantId || undefined)
  const { data: receivingContext } = useCustomerReceivingContext(!multiCustomer && form.customerId ? form.customerId : undefined)

  // What the receiving is linked to: chosen in the panel, or found again from the customer's orders / the merchant's open orders.
  const linked = useMemo((): (LinkedMerchantOrder & { otherCustomer?: string }) | null => {
    if (!form.merchantOrderId) return null
    if (linkedInfo?.id === form.merchantOrderId) return linkedInfo
    for (const o of receivingContext?.orders ?? []) {
      const mo = o.merchantOrders.find((m) => m.id === form.merchantOrderId)
      if (mo) return { id: mo.id, merchantOrderNumber: mo.merchantOrderNumber, orderNumber: o.orderNumber, stage: mo.stage, merchant: mo.merchant }
    }
    const open = openMerchantOrders.find((m) => m.id === form.merchantOrderId)
    if (open) {
      return {
        id: open.id, merchantOrderNumber: open.merchantOrderNumber, orderNumber: open.customerOrder.orderNumber,
        stage: open.status === 'PARTIALLY_RECEIVED' ? 'PARTIALLY_RECEIVED' : open.status === 'PENDING' ? 'PENDING' : open.status === 'SHIPPED' ? 'SHIPPED' : 'RECEIVED',
        merchant: { id: form.merchantId, code: '', name: selectedMerchant?.name ?? '' },
        otherCustomer: open.customer.id !== form.customerId ? open.customer.name : undefined,
      }
    }
    return null
  }, [form.merchantOrderId, form.merchantId, form.customerId, linkedInfo, receivingContext, openMerchantOrders, selectedMerchant])

  // An order linked directly (no merchant order): found again from the customer's orders.
  const linkedOrder = useMemo((): LinkedCustomerOrder | null => {
    if (!form.customerOrderId || form.merchantOrderId) return null
    const o = receivingContext?.orders.find((x) => x.id === form.customerOrderId)
    return o ? { id: o.id, orderNumber: o.orderNumber } : null
  }, [form.customerOrderId, form.merchantOrderId, receivingContext])
  const linkCustomerOrder = (o: LinkedCustomerOrder) => {
    setLinkedInfo(null)
    setForm((f) => ({ ...f, customerOrderId: o.id, merchantOrderId: '' }))
  }

  const linkMerchantOrder = (mo: LinkedMerchantOrder) => {
    setLinkedInfo(mo)
    setForm((f) => ({ ...f, merchantOrderId: mo.id, customerOrderId: '', merchantId: mo.merchant.id }))
    setMerchantSearch(`${mo.merchant.code} · ${mo.merchant.name}`)
    setFormErrors((prev) => { const next = { ...prev }; delete next.merchantId; return next })
  }
  const unlinkMerchantOrder = () => {
    setLinkedInfo(null)
    setForm((f) => ({ ...f, merchantOrderId: '', customerOrderId: '' }))
  }

  const merchantOptions = merchants.map((m) => ({
    id: m.id,
    primary: m.code,
    secondary: `${m.name}${m.phone ? ` • ${m.phone}` : ''}`,
  }))

  useEffect(() => {
    if (!open) return
    void listActiveQueueItems().then((items) => {
      setPendingCustomers(items.filter((i) => i.operation === 'CUSTOMER_CREATE' && i.status === 'PENDING'))
    })
  }, [open])

  useEffect(() => {
    if (!open) setFormErrors({})
  }, [open])

  useEffect(() => {
    if (!open) {
      appliedRestore.current = false
      setCustomerPick(null)
      setLinkedInfo(null)
      return
    }
    if (appliedRestore.current) return
    appliedRestore.current = true
    const loaded = loadDraft()
    if (loaded?.data) setForm(loaded.data)
    else {
      const base = emptyReceivingDraft()
      if (initialCustomerId) base.customerId = initialCustomerId
      if (initialMerchantId) {
        base.merchantId = initialMerchantId
        if (initialMerchantName) setMerchantSearch(initialMerchantName)
      }
      if (initialMerchantOrderId) base.merchantOrderId = initialMerchantOrderId
      else if (initialCustomerOrderId) base.customerOrderId = initialCustomerOrderId
      setForm(base)
    }
  }, [open, loadDraft, initialCustomerId, initialMerchantId, initialMerchantName, initialMerchantOrderId, initialCustomerOrderId])

  useEffect(() => {
    if (!open) return
    persist(form)
  }, [form, open, persist])

  const defaultGoodsCurrencyId = useMemo(
    () => currencies.find((c) => c.code === 'USD')?.id ?? currencies[0]?.id ?? '',
    [currencies],
  )

  const setField = <K extends keyof ReceivingFormDraft>(key: K, value: ReceivingFormDraft[K]) => {
    setForm((f) => ({ ...f, [key]: value }))
    setFormErrors((prev) => { const next = { ...prev }; delete next[key as string]; return next })
  }

  const scrollToFirstError = () => {
    setTimeout(() => {
      const el = formRef.current?.querySelector('[data-field-error], .field-error-in')
      if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' })
    }, 50)
  }

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()

    if (!defaultGoodsCurrencyId) {
      showToast('No currency configured. Please try again later.', 'error')
      return
    }

    const errors: Record<string, string> = {}

    if (!form.merchantId) errors.merchantId = 'Select a merchant.'

    // Multi-customer validation
    if (multiCustomer) {
      if (lines.length < 2) {
        showToast('Add at least 2 customer lines for a multi-customer receiving.', 'error')
        return
      }
      for (let i = 0; i < lines.length; i++) {
        const ln = lines[i]
        if (!ln.customerId) errors[`line_${i}_customerId`] = 'Select a customer.'
        if (!ln.goodsTypeId) errors[`line_${i}_goodsTypeId`] = 'Select a goods type.'
        if (ln.weightKg.trim()) {
          const wErr = weightInputError(ln.weightKg)
          if (wErr) errors[`line_${i}_weightKg`] = wErr
        }
        if (!ln.noGoodsValue) {
          const g = goodsValueInput(ln.goodsInvoiceValue, false)
          if (g.error) errors[`line_${i}_goodsInvoiceValue`] = g.error
        }
      }
    } else {
      if (!form.customerId) errors.customerId = 'Select a customer.'
      if (form.weightKg.trim()) {
        const weightError = weightInputError(form.weightKg)
        if (weightError) errors.weightKg = weightError
      }
      const goods = goodsValueInput(form.goodsInvoiceValue, form.noGoodsValue === true)
      if (goods.error) errors.goodsInvoiceValue = goods.error
    }

    const parcelsNum = Number(form.parcels)
    if (!parcelsNum || parcelsNum < 1 || !Number.isInteger(parcelsNum)) {
      errors.parcels = 'Enter a valid parcel count (1 or more).'
    }

    if (!multiCustomer) {
      const piecesNum = Number(form.pieces)
      if (!piecesNum || piecesNum < 1 || !Number.isInteger(piecesNum)) {
        errors.pieces = 'Enter a valid piece count (1 or more).'
      }
    }

    if (Object.keys(errors).length > 0) {
      setFormErrors(errors)
      scrollToFirstError()
      return
    }

    const noGoodsValue = form.noGoodsValue === true
    const goods = multiCustomer ? { value: '0', error: null } : goodsValueInput(form.goodsInvoiceValue, noGoodsValue)

    const paid = Number(form.goodsAmountPaid)
    const total = noGoodsValue ? 0 : Number(goods.value)
    const arrangement = form.goodsPaymentArrangement as 'FULL_PAYMENT' | 'DEPOSIT_PARTIAL' | 'CREDIT_DEBT' | ''
    let goodsPaymentStatus: CreateReceivingInput['goodsPaymentStatus'] = 'UNCONFIRMED'
    if (paid <= 0 && arrangement === 'CREDIT_DEBT') goodsPaymentStatus = 'UNPAID'
    else if (paid > 0 && paid < total) goodsPaymentStatus = 'PARTIAL'
    else if (paid >= total && total > 0) goodsPaymentStatus = 'PAID'
    else if (form.paymentConfirmed === 'yes') goodsPaymentStatus = 'PAID'

    const receivedRaw = form.receivedAt
    const receivedAt = /^\d{4}-\d{2}-\d{2}$/.test(receivedRaw)
      ? `${receivedRaw}T12:00:00.000Z`
      : receivedRaw

    const parcelsNum2 = Number(form.parcels)

    // Build lines for multi-customer
    let inputLines: ReceivingLineInput[] | undefined
    if (multiCustomer) {
      inputLines = lines.map((ln) => {
        const lnNoGoods = ln.noGoodsValue
        const lnGoods = goodsValueInput(ln.goodsInvoiceValue, lnNoGoods)
        return {
          customerId: ln.customerId,
          merchantId: ln.merchantId || null,
          goodsTypeId: ln.goodsTypeId || null,
          description: ln.description || undefined,
          pieces: Number(ln.pieces) || 1,
          weightKg: parseWeightInput(ln.weightKg) ?? undefined,
          goodsInvoiceValue: lnNoGoods ? undefined : (lnGoods.value ?? undefined),
          noGoodsValue: lnNoGoods || undefined,
          goodsCurrencyId: ln.goodsCurrencyId || defaultGoodsCurrencyId,
        }
      })
    }

    const piecesNum = multiCustomer
      ? lines.reduce((sum, ln) => sum + (Number(ln.pieces) || 1), 0)
      : Number(form.pieces)

    const totalWeightKg = multiCustomer
      ? (lines.some((ln) => parseWeightInput(ln.weightKg)) ? lines.reduce((sum, ln) => sum + Number(parseWeightInput(ln.weightKg) ?? '0'), 0).toFixed(3) : undefined)
      : (parseWeightInput(form.weightKg) ?? undefined)

    const headerCustomerId = multiCustomer ? lines[0].customerId : form.customerId
    const headerGoodsTypeId = multiCustomer ? (lines[0].goodsTypeId || form.goodsTypeId) : form.goodsTypeId

    const input: CreateReceivingInput = {
      customerId: headerCustomerId,
      merchantId: form.merchantId,
      goodsTypeId: headerGoodsTypeId,
      description: form.description.trim() || 'Goods received',
      parcels: parcelsNum2,
      pieces: piecesNum,
      weightKg: totalWeightKg,
      goodsInvoiceValue: noGoodsValue ? undefined : goods.value,
      noGoodsValue: noGoodsValue || undefined,
      goodsCurrencyId: defaultGoodsCurrencyId,
      goodsPaymentStatus,
      goodsPaymentArrangement: arrangement || undefined,
      goodsAmountPaid: form.goodsAmountPaid,
      externalDocumentNumber: form.externalDocumentNumber || undefined,
      receivedAt,
      notes: form.notes || undefined,
      packageBagNumber: form.packageBagNumber || undefined,
      referenceAirportNumber: form.referenceAirportNumber || undefined,
      lines: inputLines,
      merchantOrderId: form.merchantOrderId || null,
      customerOrderId: !multiCustomer && !form.merchantOrderId && form.customerOrderId ? form.customerOrderId : null,
    }

    try {
      const result = await createReceiving.mutateAsync(input)
      if (result.mode === 'queued') {
        showToast('Receiving queued — Pending Sync.', 'info')
      } else {
        if (can('shipments:write')) {
          showToast('Goods received. Next step: create the shipment.', 'success', [
            {
              label: 'Create Shipment',
              onClick: () => navigate('/shipments/new', { state: { receivingId: result.id, customerId: result.customerId } }),
            },
          ])
        }
        clearFormDraft('receiving-new')
        clear()
        setForm(emptyReceivingDraft())
      }
      onSaved?.()
      onClose()
    } catch (error) {
      showToast(apiErrorMessage(error, 'Failed to save receiving.'), 'error')
    }
  }

  const pending = createReceiving.isPending

  return (
    <RightDrawer
      open={open}
      onClose={onClose}
      title="Receive Goods"
      subtitle="Record goods received in Turkey before shipment creation."
      width="wide"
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
            form="receive-goods-form"
            disabled={pending}
            className="rounded-[var(--radius-md)] border border-[var(--color-border)] px-4 py-2 text-[13px] font-semibold disabled:opacity-50"
          >
            {pending ? 'Saving…' : 'Save Receiving'}
          </button>
        </>
      }
    >
      {showRestoredBanner && restoredAt && (
        <div className="mx-5 mb-2 flex items-center justify-between gap-2 rounded-[var(--radius-md)] border border-[var(--color-info-border)] bg-[var(--color-info-bg)] px-3 py-2 text-[12px]">
          <span>Draft restored from {formatDateTime(restoredAt)}</span>
          <button
            type="button"
            className="font-semibold text-[var(--color-brand-link)]"
            onClick={() => {
              clear()
              setForm(emptyReceivingDraft())
              dismissBanner()
            }}
          >
            Discard
          </button>
        </div>
      )}
      <form id="receive-goods-form" ref={formRef} onSubmit={handleSubmit} className="flex flex-col gap-4">
        {/* Multi-customer toggle */}
        <div className="flex items-center justify-between rounded-[var(--radius-md)] border border-[var(--color-border)] px-3 py-2">
          <div>
            <p className="text-[13px] font-semibold">Multi-customer receiving</p>
            <p className="text-[12px] text-[var(--color-text-muted)]">Enable when one shipment contains goods for multiple customers.</p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={multiCustomer}
            onClick={() => {
              const next = !multiCustomer
              setMultiCustomer(next)
              if (next && lines.length === 0) {
                setLines([emptyLine(defaultGoodsCurrencyId), emptyLine(defaultGoodsCurrencyId)])
              }
            }}
            className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full transition-colors ${multiCustomer ? 'bg-[var(--color-brand-link)]' : 'bg-[var(--color-border)]'}`}
          >
            <span className={`inline-block h-5 w-5 translate-y-0.5 rounded-full bg-white shadow transition-transform ${multiCustomer ? 'translate-x-5' : 'translate-x-0.5'}`} />
          </button>
        </div>

        {!multiCustomer ? (
          <>
            <div data-field-error={formErrors.customerId || undefined}>
              <CustomerCombobox
                label="Customer"
                required
                autoFocus={!form.customerId}
                value={selectedCustomer}
                error={formErrors.customerId}
                data-testid="receiving-customer"
                onChange={(c) => {
                  setCustomerPick(c)
                  setFormErrors((p) => { const n = { ...p }; delete n.customerId; return n })
                  setForm((f) => {
                    const changed = (c?.id ?? '') !== f.customerId
                    // A merchant order of the previous customer must not stay linked to another customer's goods.
                    return { ...f, customerId: c?.id ?? '', merchantOrderId: changed ? '' : f.merchantOrderId, customerOrderId: changed ? '' : f.customerOrderId }
                  })
                  if ((c?.id ?? '') !== form.customerId) setLinkedInfo(null)
                }}
              />
            </div>
            {form.customerId ? <CustomerMoneyStrip customerId={form.customerId} /> : null}
            {form.customerId ? (
              <CustomerGoodsContext
                customerId={form.customerId}
                linkedMerchantOrderId={form.merchantOrderId}
                linkedOrderId={linkedOrder?.id ?? ''}
                onLink={linkMerchantOrder}
                onLinkOrder={linkCustomerOrder}
                onUnlink={unlinkMerchantOrder}
                canConfirmWeight={can('receiving:write')}
              />
            ) : null}
          </>
        ) : (
          /* Multi-customer: per-line customer/goods entries */
          <div className="flex flex-col gap-2">
            <p className="section-eyebrow" style={{ '--section-accent': 'var(--accent-ops-solid)' } as React.CSSProperties}>Customer lines</p>
            {lines.map((line, idx) => {
              return (
                <div key={line._id} className="rounded-[var(--radius-md)] border border-[var(--color-border)] p-3 flex flex-col gap-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[12px] font-semibold text-[var(--color-text-muted)]">Line {idx + 1}</span>
                    {lines.length > 2 && (
                      <button
                        type="button"
                        className="text-[12px] text-[var(--color-danger-text)] hover:underline"
                        onClick={() => setLines((ls) => ls.filter((l) => l._id !== line._id))}
                      >
                        Remove
                      </button>
                    )}
                  </div>
                  <CustomerCombobox
                    label="Customer"
                    required
                    value={line.customerPick}
                    error={formErrors[`line_${idx}_customerId`]}
                    data-testid={`receiving-line-${idx}-customer`}
                    onChange={(c) => {
                      setLines((ls) => ls.map((l) => l._id === line._id ? { ...l, customerId: c?.id ?? '', customerPick: c } : l))
                      setFormErrors((p) => { const n = { ...p }; delete n[`line_${idx}_customerId`]; return n })
                    }}
                  />
                  {/* Searchable on the server: before, this list only held whatever the header search last returned. */}
                  <RemotePicker
                    label="Merchant (optional)"
                    hint="Overrides the header merchant for this line."
                    value={line.merchantId}
                    onChange={(id) => setLines((ls) => ls.map((l) => l._id === line._id ? { ...l, merchantId: id } : l))}
                    useOptions={useMerchantPicker}
                    clearLabel="Use header merchant"
                  />
                  <FormField label="Goods Type" required>
                    <select
                      className={inputClassName}
                      required
                      value={line.goodsTypeId}
                      onChange={(e) => setLines((ls) => ls.map((l) => l._id === line._id ? { ...l, goodsTypeId: e.target.value } : l))}
                    >
                      <option value="" disabled>Select type…</option>
                      {goodsTypes.filter((g) => g.active).map((g) => (
                        <option key={g.id} value={g.id}>{g.name}</option>
                      ))}
                    </select>
                  </FormField>
                  <div className="grid grid-cols-2 gap-2">
                    <FormField label="Pieces" required>
                      <input
                        type="number"
                        min="1"
                        className={inputClassName}
                        required
                        value={line.pieces}
                        onChange={(e) => setLines((ls) => ls.map((l) => l._id === line._id ? { ...l, pieces: e.target.value } : l))}
                      />
                    </FormField>
                    <FormField label="Weight (KG)" required>
                      <input
                        type="text"
                        inputMode="decimal"
                        className={inputClassName}
                        required
                        placeholder="e.g. 8"
                        value={line.weightKg}
                        onChange={(e) => setLines((ls) => ls.map((l) => l._id === line._id ? { ...l, weightKg: e.target.value } : l))}
                      />
                    </FormField>
                  </div>
                  <FormField label="Goods Value ($)" required={!line.noGoodsValue}>
                    <input
                      type="text"
                      inputMode="decimal"
                      className={inputClassName}
                      disabled={line.noGoodsValue}
                      value={line.noGoodsValue ? '' : line.goodsInvoiceValue}
                      onChange={(e) => setLines((ls) => ls.map((l) => l._id === line._id ? { ...l, goodsInvoiceValue: e.target.value } : l))}
                    />
                    <label className="mt-1 flex items-center gap-2 text-[13px]">
                      <input
                        type="checkbox"
                        checked={line.noGoodsValue}
                        onChange={(e) => setLines((ls) => ls.map((l) => l._id === line._id ? { ...l, noGoodsValue: e.target.checked, goodsInvoiceValue: '' } : l))}
                      />
                      No goods value
                    </label>
                  </FormField>
                </div>
              )
            })}
            <button
              type="button"
              className="w-fit text-[13px] font-semibold text-[var(--color-brand-link)] hover:underline"
              onClick={() => setLines((ls) => [...ls, emptyLine(defaultGoodsCurrencyId)])}
            >
              + Add customer line
            </button>
          </div>
        )}
        <div data-field-error={formErrors.merchantId || undefined}>
          <EntitySearchSelect
            label="Merchant"
            placeholder="Search code, name, or phone…"
            valueId={form.merchantId || null}
            displayValue={
              form.merchantId && !merchantSearch
                ? selectedMerchant
                  ? `${selectedMerchant.code} · ${selectedMerchant.name}`
                  : merchantSearch
                : merchantSearch
            }
            onDisplayChange={(v) => { setMerchantSearch(v); setFormErrors((p) => { const n = { ...p }; delete n.merchantId; return n }) }}
            onSelect={(opt) => {
              setField('merchantId', opt.id)
              setField('merchantOrderId', '')
              setMerchantSearch(`${opt.primary} · ${opt.secondary ?? ''}`)
            }}
            onClear={() => {
              setField('merchantId', '')
              setField('merchantOrderId', '')
              setMerchantSearch('')
            }}
            options={merchantOptions}
            loading={merchantsQuery.isFetching}
          />
          {formErrors.merchantId && (
            <p className="mt-1 flex items-center gap-1 text-[11px] font-medium text-[var(--color-danger)]">
              <span aria-hidden>⚠</span> {formErrors.merchantId}
            </p>
          )}
        </div>
        {selectedMerchant ? (
          <SelectedEntityPreview
            title="Selected merchant"
            lines={[
              `${selectedMerchant.code} · ${selectedMerchant.name}`,
              selectedMerchant.phone ?? '',
            ]}
          />
        ) : null}
        <button
          type="button"
          className="w-fit text-[13px] font-semibold text-[var(--color-brand-link)] hover:underline"
          onClick={() => setAddMerchantOpen(true)}
        >
          + Add new merchant
        </button>
        {linkedOrder && !linked ? (
          <div data-testid="linked-customer-order" className="flex flex-wrap items-center gap-2 rounded-[var(--radius-md)] border border-[var(--accent-ops-border)] bg-[var(--accent-ops-bg)] px-3 py-2">
            <span className="text-[12px] font-semibold text-[var(--color-text-secondary)]">Linked to order</span>
            <span className="font-[var(--font-mono)] text-[12.5px] font-bold">{linkedOrder.orderNumber}</span>
            <span className="text-[12px] text-[var(--color-text-secondary)]">no merchant order needed</span>
            <button type="button" onClick={unlinkMerchantOrder} className="ml-auto rounded-[var(--radius-sm)] px-2 py-1 text-[12px] font-semibold text-[var(--color-brand-link)] hover:bg-[var(--color-surface)]">Unlink</button>
          </div>
        ) : null}
        {linked ? (
          <div
            data-testid="linked-merchant-order"
            className={`flex flex-wrap items-center gap-2 rounded-[var(--radius-md)] border px-3 py-2 ${linked.stage === 'RECEIVED' || linked.stage === 'SHIPPED' || linked.otherCustomer ? 'border-[var(--color-warning-border)] bg-[var(--color-warning-bg)]' : 'border-[var(--accent-ops-border)] bg-[var(--accent-ops-bg)]'}`}
          >
            <span className="text-[12px] font-semibold text-[var(--color-text-secondary)]">Linked to</span>
            <span className="font-[var(--font-mono)] text-[12.5px] font-bold">{linked.merchantOrderNumber}</span>
            <span className="text-[12px] text-[var(--color-text-secondary)]">order {linked.orderNumber}</span>
            <StatusBadge label={MO_STAGE[linked.stage].label} variant={MO_STAGE[linked.stage].variant} />
            <button type="button" onClick={unlinkMerchantOrder} className="ml-auto rounded-[var(--radius-sm)] px-2 py-1 text-[12px] font-semibold text-[var(--color-brand-link)] hover:bg-[var(--color-surface)]">Unlink</button>
            {linked.stage === 'RECEIVED' || linked.stage === 'SHIPPED' ? (
              <p className="w-full text-[11.5px] font-medium text-[var(--color-warning-text)]">This order is already {linked.stage === 'SHIPPED' ? 'shipped' : 'fully received'}. Save only if these goods are an extra delivery, so nothing is counted twice.</p>
            ) : null}
            {linked.otherCustomer ? (
              <p className="w-full text-[11.5px] font-medium text-[var(--color-warning-text)]">This merchant order belongs to {linked.otherCustomer}, not the selected customer.</p>
            ) : null}
          </div>
        ) : form.merchantId && !linkedOrder && (
          <FormField label="Link to Merchant Order" hint="Optional — links this receiving to an existing open merchant order.">
            <select
              className={inputClassName}
              value={form.merchantOrderId}
              onChange={(e) => { setLinkedInfo(null); setField('merchantOrderId', e.target.value) }}
            >
              <option value="">No link (standalone receiving)</option>
              {/* Scenario 2: the selected customer's own orders first, so another customer's order is not linked by mistake. */}
              {[
                { label: 'This customer’s orders', rows: openMerchantOrders.filter((mo) => mo.customer.id === form.customerId) },
                { label: 'Other customers’ orders — check before linking', rows: openMerchantOrders.filter((mo) => mo.customer.id !== form.customerId) },
              ].filter((g) => g.rows.length > 0).map((g) => (
                <optgroup key={g.label} label={g.label}>
                  {g.rows.map((mo) => (
                    <option key={mo.id} value={mo.id}>
                      {mo.merchantOrderNumber} — {mo.customerOrder.orderNumber} ({mo.customer.name}){mo.description ? ` · ${mo.description}` : ''}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
          </FormField>
        )}
        {!multiCustomer ? (
          <FormField label="Goods Type" required>
            <select
              name="goodsTypeId"
              className={inputClassName}
              required
              value={form.goodsTypeId}
              onChange={(e) => setField('goodsTypeId', e.target.value)}
            >
              <option value="" disabled>
                Select type…
              </option>
              {goodsTypes.filter((g) => g.active).map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                </option>
              ))}
            </select>
          </FormField>
        ) : null}
        <FormField label="Description">
          <input
            name="description"
            className={inputClassName}
            placeholder="Brief description…"
            value={form.description}
            onChange={(e) => setField('description', e.target.value)}
          />
        </FormField>
        <div className={`grid gap-3 ${multiCustomer ? 'grid-cols-1' : 'grid-cols-3'}`}>
          <FormField
            label="Parcels"
            required
            error={formErrors.parcels}
            hint={!multiCustomer && receivingContext ? (() => {
              const from = receivingContext.nextParcelNumber
              const n = Number(form.parcels)
              const to = Number.isInteger(n) && n > 1 ? from + n - 1 : from
              return to > from ? `Numbered #${from}–#${to} for this customer` : `Numbered #${from} for this customer`
            })() : undefined}
          >
            <input
              name="parcels"
              type="number"
              min="1"
              className={inputClassName}
              value={form.parcels}
              onChange={(e) => setField('parcels', e.target.value)}
            />
          </FormField>
          {!multiCustomer ? (
            <>
              <FormField label="Pieces" required error={formErrors.pieces}>
                <input
                  name="pieces"
                  type="number"
                  min="1"
                  className={inputClassName}
                  value={form.pieces}
                  onChange={(e) => setField('pieces', e.target.value)}
                />
              </FormField>
              <FormField label="Weight (kg)" hint="Leave blank if not yet measured — record saves as Incomplete" error={formErrors.weightKg}>
                <input
                  name="weightKg"
                  type="text"
                  inputMode="decimal"
                  className={inputClassName}
                  placeholder="e.g. 8 or 0.01"
                  value={form.weightKg}
                  onChange={(e) => setField('weightKg', e.target.value)}
                />
              </FormField>
            </>
          ) : null}
        </div>
        <FormField label="Package / Bag Number">
          <input
            name="packageBagNumber"
            className={inputClassName}
            placeholder="BAG-0000"
            value={form.packageBagNumber}
            onChange={(e) => setField('packageBagNumber', e.target.value)}
          />
        </FormField>
        <FormField label="External document #">
          <input
            name="externalDocumentNumber"
            className={inputClassName}
            placeholder="Supplier invoice / doc number"
            value={form.externalDocumentNumber}
            onChange={(e) => setField('externalDocumentNumber', e.target.value)}
          />
        </FormField>
        {!multiCustomer ? (
          <>
            <FormField label="Goods Purchased in Turkey ($)" required={!form.noGoodsValue} error={formErrors.goodsInvoiceValue} hint={!formErrors.goodsInvoiceValue ? "Above zero. If the goods really have no value, tick the box below." : undefined}>
              <input
                name="goodsInvoiceValue"
                type="text"
                inputMode="decimal"
                className={inputClassName}
                disabled={form.noGoodsValue === true}
                value={form.noGoodsValue ? '' : form.goodsInvoiceValue}
                onChange={(e) => setField('goodsInvoiceValue', e.target.value)}
              />
              <label className="mt-2 flex items-center gap-2 text-[13px]">
                <input
                  type="checkbox"
                  checked={form.noGoodsValue === true}
                  onChange={(e) => {
                    setField('noGoodsValue', e.target.checked)
                    if (e.target.checked) setField('goodsInvoiceValue', '')
                  }}
                />
                No goods value
              </label>
            </FormField>
            <FormField label="Goods payment arrangement">
              <select
                name="goodsPaymentArrangement"
                className={inputClassName}
                value={form.goodsPaymentArrangement}
                onChange={(e) => setField('goodsPaymentArrangement', e.target.value)}
              >
                <option value="FULL_PAYMENT">Full payment</option>
                <option value="DEPOSIT_PARTIAL">Part payment</option>
                <option value="CREDIT_DEBT">Pay later (on account)</option>
              </select>
            </FormField>
            <FormField label="Amount paid (goods)" hint="Separate from shipping — what customer paid for merchandise">
              <input
                name="goodsAmountPaid"
                type="number"
                min="0"
                step="0.01"
                className={inputClassName}
                value={form.goodsAmountPaid}
                onChange={(e) => setField('goodsAmountPaid', e.target.value)}
              />
            </FormField>
            <FormField label="Goods payment confirmed (legacy)">
              <select
                name="paymentConfirmed"
                className={inputClassName}
                value={form.paymentConfirmed}
                onChange={(e) => setField('paymentConfirmed', e.target.value)}
              >
                <option value="no">No</option>
                <option value="yes">Yes — full goods paid</option>
              </select>
            </FormField>
          </>
        ) : null}
        <BusinessDateInput
          label="Received date (business)"
          required
          valueIso={form.receivedAt}
          onChangeIso={(iso) => setField('receivedAt', iso || todayIsoDateLocal())}
        />
        <FormField label="Notes">
          <textarea
            name="notes"
            className={textareaClassName}
            rows={2}
            value={form.notes}
            onChange={(e) => setField('notes', e.target.value)}
          />
        </FormField>
      </form>
      <AddMerchantDrawer
        open={addMerchantOpen}
        onClose={() => setAddMerchantOpen(false)}
        onSuccess={() => {
          void merchantsQuery.refetch()
        }}
      />
    </RightDrawer>
  )
}
