import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { apiErrorMessage } from '../../api/client'
import type { CreateReceivingInput } from '../../api/receivings'
import { useApp } from '../../app/providers/AppProvider'
import { useAuth } from '../../app/providers/AuthProvider'
import { FormField, inputClassName, textareaClassName } from '../../components/ui/FormField'
import { RightDrawer } from '../../components/ui/RightDrawer'
import { useCustomer, useCustomers } from '../../hooks/queries/useCustomers'
import { useCreateReceiving } from '../../hooks/queries/useReceivings'
import { useCurrencies, useGoodsTypes, useMerchants } from '../../hooks/queries/useMasterData'
import { useFormDraft } from '../../hooks/useFormDraft'
import { BusinessDateInput } from '../../components/forms/BusinessDateInput'
import { EntitySearchSelect } from '../../components/forms/EntitySearchSelect'
import { SelectedEntityPreview } from '../../components/forms/SelectedEntityPreview'
import { useDebouncedValue } from '../../hooks/useDebouncedValue'
import { AddMerchantDrawer } from '../Merchants/AddMerchantDrawer'
import { todayIsoDateLocal } from '../../lib/businessDates'
import { formatDateTime } from '../../lib/formatters'
import { goodsValueInput, parseWeightInput, weightInputError } from '../../lib/weightInput'
import { clearFormDraft } from '../../offline/formDrafts'
import { listActiveQueueItems } from '../../offline/queueStore'
import type { QueueItem } from '../../offline/types'

interface ReceiveGoodsDrawerProps {
  open: boolean
  onClose: () => void
  onSaved?: () => void
  initialCustomerId?: string
}

export interface ReceivingFormDraft {
  customerId: string
  merchantId: string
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

export function ReceiveGoodsDrawer({ open, onClose, onSaved, initialCustomerId }: ReceiveGoodsDrawerProps) {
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

  const [customerSearch, setCustomerSearch] = useState('')
  const [merchantSearch, setMerchantSearch] = useState('')
  const [addMerchantOpen, setAddMerchantOpen] = useState(false)
  const debouncedCustomerSearch = useDebouncedValue(customerSearch, 300)
  const debouncedMerchantSearch = useDebouncedValue(merchantSearch, 300)

  const customersQuery = useCustomers({
    page: 1,
    pageSize: 20,
    search: debouncedCustomerSearch || undefined,
    activeOnly: true,
  })
  const merchantsQuery = useMerchants({
    page: 1,
    pageSize: 20,
    search: debouncedMerchantSearch || undefined,
  })
  const { data: goodsTypes = [] } = useGoodsTypes()
  const { data: currencies = [] } = useCurrencies()

  const customers = customersQuery.data?.data ?? []
  const merchants = merchantsQuery.data?.data ?? []

  const { data: customerDetail } = useCustomer(form.customerId || undefined)
  const selectedCustomer = customerDetail ?? customers.find((c) => c.id === form.customerId)
  const selectedMerchant = merchants.find((m) => m.id === form.merchantId) ?? undefined

  const customerOptions = customers.map((c) => ({
    id: c.id,
    primary: c.code,
    secondary: `${c.name}${c.phone ? ` • ${c.phone}` : ''}`,
  }))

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
    if (!open) {
      appliedRestore.current = false
      return
    }
    if (appliedRestore.current) return
    appliedRestore.current = true
    const loaded = loadDraft()
    if (loaded?.data) setForm(loaded.data)
    else {
      const base = emptyReceivingDraft()
      if (initialCustomerId) base.customerId = initialCustomerId
      setForm(base)
    }
  }, [open, loadDraft, initialCustomerId])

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
  }

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()

    if (!form.customerId || !form.merchantId) {
      showToast('Select a customer and merchant.', 'error')
      return
    }

    if (!defaultGoodsCurrencyId) {
      showToast('No currency configured. Please try again later.', 'error')
      return
    }

    const weightError = weightInputError(form.weightKg)
    if (weightError) {
      showToast(weightError, 'error')
      return
    }
    const noGoodsValue = form.noGoodsValue === true
    const goods = goodsValueInput(form.goodsInvoiceValue, noGoodsValue)
    if (goods.error) {
      showToast(goods.error, 'error')
      return
    }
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

    const parcelsNum = Number(form.parcels)
    const piecesNum = Number(form.pieces)
    if (!parcelsNum || parcelsNum < 1 || !Number.isInteger(parcelsNum)) {
      showToast('Enter a valid parcel count (1 or more).', 'error')
      return
    }
    if (!piecesNum || piecesNum < 1 || !Number.isInteger(piecesNum)) {
      showToast('Enter a valid piece count (1 or more).', 'error')
      return
    }

    const input: CreateReceivingInput = {
      customerId: form.customerId,
      merchantId: form.merchantId,
      goodsTypeId: form.goodsTypeId,
      description: form.description.trim() || 'Goods received',
      parcels: parcelsNum,
      pieces: piecesNum,
      weightKg: parseWeightInput(form.weightKg)!,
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
      <form id="receive-goods-form" onSubmit={handleSubmit} className="flex flex-col gap-4">
        <EntitySearchSelect
          label="Customer"
          placeholder="Search code, name, or phone…"
          valueId={form.customerId || null}
          displayValue={
            form.customerId && !customerSearch
              ? selectedCustomer
                ? `${selectedCustomer.code} · ${selectedCustomer.name}`
                : customerSearch
              : customerSearch
          }
          onDisplayChange={setCustomerSearch}
          onSelect={(opt) => {
            setField('customerId', opt.id)
            setCustomerSearch(`${opt.primary} · ${opt.secondary ?? ''}`)
          }}
          onClear={() => {
            setField('customerId', '')
            setCustomerSearch('')
          }}
          options={customerOptions}
          loading={customersQuery.isFetching}
        />
        {selectedCustomer ? (
          <SelectedEntityPreview
            title="Selected customer"
            lines={[
              `${selectedCustomer.code} · ${selectedCustomer.name}`,
              selectedCustomer.phone,
              selectedCustomer.area?.name ?? selectedCustomer.address ?? '',
            ]}
          />
        ) : null}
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
          onDisplayChange={setMerchantSearch}
          onSelect={(opt) => {
            setField('merchantId', opt.id)
            setMerchantSearch(`${opt.primary} · ${opt.secondary ?? ''}`)
          }}
          onClear={() => {
            setField('merchantId', '')
            setMerchantSearch('')
          }}
          options={merchantOptions}
          loading={merchantsQuery.isFetching}
        />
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
        <FormField label="Description">
          <input
            name="description"
            className={inputClassName}
            placeholder="Brief description…"
            value={form.description}
            onChange={(e) => setField('description', e.target.value)}
          />
        </FormField>
        <div className="grid grid-cols-3 gap-3">
          <FormField label="Parcels" required>
            <input
              name="parcels"
              type="number"
              min="1"
              className={inputClassName}
              required
              value={form.parcels}
              onChange={(e) => setField('parcels', e.target.value)}
            />
          </FormField>
          <FormField label="Pieces" required>
            <input
              name="pieces"
              type="number"
              min="1"
              className={inputClassName}
              required
              value={form.pieces}
              onChange={(e) => setField('pieces', e.target.value)}
            />
          </FormField>
          <FormField label="Weight (KG)" required>
            <input
              name="weightKg"
              type="text"
              inputMode="decimal"
              className={inputClassName}
              required
              placeholder="e.g. 8 or 0.01"
              value={form.weightKg}
              onChange={(e) => setField('weightKg', e.target.value)}
            />
          </FormField>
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
        <FormField label="Goods / Invoice Value ($)" required={!form.noGoodsValue} hint="Above zero. If the goods really have no value, tick the box below.">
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
