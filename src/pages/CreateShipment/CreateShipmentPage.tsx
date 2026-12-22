import { CustomerMoneyStrip } from '../../components/customers/CustomerMoneyStrip'
import { Truck } from 'lucide-react'
import { Anchor, PlaneTakeoff } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { useApp } from '../../app/providers/AppProvider'
import { apiErrorMessage } from '../../api/client'
import { SectionHeading } from '../../components/ui/Card'
import { FormField, inputClassName } from '../../components/ui/FormField'
import { EntitySearchSelect } from '../../components/forms/EntitySearchSelect'
import { useCustomer } from '../../hooks/queries/useCustomers'
import { RemotePicker } from '../../components/forms/RemotePicker'
import { useOpenLoadPicker } from '../../hooks/queries/usePickerOptions'
import {
  useCurrencies,
  useGoodsTypes,
  useMerchants,
  usePricingRules,
} from '../../hooks/queries/useMasterData'
import { BusinessDateInput } from '../../components/forms/BusinessDateInput'
import { useCreateShipmentFromReceiving, useReceiving } from '../../hooks/queries/useReceivings'
import { useAssignShipmentsToLoad, useCreateShipment } from '../../hooks/queries/useShipments'
import { isRuleCancelled, useCustomerRuleGuard } from '../../components/customers/useCustomerRuleGuard'
import { CustomerCombobox, type CustomerPick } from '../../components/customers/CustomerCombobox'
import { todayIsoDateLocal } from '../../lib/businessDates'
import { useDebouncedValue } from '../../hooks/useDebouncedValue'
import { mapMethodToApi } from '../../lib/apiStatusMaps'
import { formatDate, formatMoney, formatWeightKg } from '../../lib/formatters'
import { resolveShippingRatePreview } from '../../lib/shippingRatePreview'
import { multiplyMoney } from '../../lib/decimalMath'
import { goodsValueInput, parseWeightInput, weightInputError } from '../../lib/weightInput'
import { cn } from '../../lib/cn'

type ShipmentMethodUi = 'Air' | 'Sea' | 'Land'

/** Display-only estimate (exact decimal arithmetic, same rounding as the server); the backend stores the official charge. */
function previewMultiply(ratePerKg: string, weightKg: string): string {
  const clean = parseWeightInput(weightKg)
  if (!clean) return '0.00'
  return multiplyMoney(clean, ratePerKg) ?? '0.00'
}

export function CreateShipmentPage() {
  const navigate = useNavigate()
  const location = useLocation()
  const { showToast } = useApp()
  const createShipment = useCreateShipment()
  const createFromReceiving = useCreateShipmentFromReceiving()
  const assignToLoad = useAssignShipmentsToLoad()
  const { run: runGuarded, dialog: ruleDialog } = useCustomerRuleGuard()
  const saving = createShipment.isPending || createFromReceiving.isPending || assignToLoad.isPending

  // returnTo: opened from a workspace queue -> go back there after saving, so the person keeps their place.
  const locationState = location.state as { customerId?: string; receivingId?: string; returnTo?: string } | null
  const returnTo = locationState?.returnTo
  const prefillCustomerId = locationState?.customerId
  const prefillReceivingId = locationState?.receivingId

  const { data: prefilledCustomer } = useCustomer(prefillCustomerId)
  const { data: prefilledReceiving } = useReceiving(prefillReceivingId)
  const { data: goodsTypes = [] } = useGoodsTypes()
  const { data: currencies = [] } = useCurrencies()
  const { data: pricingRules = [] } = usePricingRules()
  // Several of the customer's waiting goods can be chosen at once: one shipment is made for each (owner request
  // 9 Dec 2026). The first one chosen fills the details shown below.
  const [selectedReceivingIds, setSelectedReceivingIds] = useState<string[]>([])
  const selectedReceivingId = selectedReceivingIds[0] ?? null
  const setSelectedReceivingId = (id: string | null) => setSelectedReceivingIds(id ? [id] : [])

  const [customerPick, setCustomerPick] = useState<CustomerPick | null>(null)
  const [selectedCustomerId, setSelectedCustomerId] = useState<string | null>(null)
  const [method, setMethod] = useState<ShipmentMethodUi>('Air')
  const [goodsTypeId, setGoodsTypeId] = useState('')
  const [merchantId, setMerchantId] = useState('')
  const [parcels, setParcels] = useState<number | ''>('')
  const [pieces, setPieces] = useState<number | ''>('')
  const [weightKg, setWeightKg] = useState('')
  const [goodsValue, setGoodsValue] = useState('')
  const [noGoodsValue, setNoGoodsValue] = useState(false)
  const [loadId, setLoadId] = useState('')
  const [description, setDescription] = useState('')
  const [businessDateIso, setBusinessDateIso] = useState(todayIsoDateLocal())


  const [merchantSearch, setMerchantSearch] = useState('')
  const debouncedMerchantSearch = useDebouncedValue(merchantSearch, 300)
  const merchantsQuery = useMerchants({
    page: 1,
    pageSize: 20,
    search: debouncedMerchantSearch || undefined,
  })
  const searchMerchants = merchantsQuery.data?.data ?? []

  const defaultCurrency = useMemo(
    () => currencies.find((c) => c.code === 'USD') ?? currencies[0],
    [currencies],
  )

  const apiMethod = mapMethodToApi(method) ?? 'AIR'

  // A load of the other method cannot take this shipment: forget the choice when the method changes.
  useEffect(() => { setLoadId('') }, [apiMethod])

  const activeGoodsTypes = useMemo(() => goodsTypes.filter((g) => g.active), [goodsTypes])

  useEffect(() => {
    if (prefilledCustomer && !selectedCustomerId) {
      setSelectedCustomerId(prefilledCustomer.id)
    }
  }, [prefilledCustomer, selectedCustomerId])

  useEffect(() => {
    if (!prefilledReceiving) return
    setSelectedReceivingId(prefilledReceiving.id)
    setSelectedCustomerId(prefilledReceiving.customerId)
    if (prefilledReceiving.customer) setCustomerPick({ id: prefilledReceiving.customerId, name: prefilledReceiving.customer.name })
    if (prefilledReceiving.merchantId) {
      setMerchantId(prefilledReceiving.merchantId)
      setMerchantSearch(prefilledReceiving.merchant?.name ?? '')
    }
    if (prefilledReceiving.goodsTypeId) setGoodsTypeId(prefilledReceiving.goodsTypeId)
    setParcels(prefilledReceiving.parcels as number)
    setPieces(prefilledReceiving.pieces as number)
    setWeightKg(String(prefilledReceiving.weightKg))
    setGoodsValue(String(prefilledReceiving.goodsInvoiceValue))
    setNoGoodsValue(prefilledReceiving.noGoodsValue === true)
    setDescription(prefilledReceiving.description)
  }, [prefilledReceiving])

  useEffect(() => {
    if (!goodsTypeId && activeGoodsTypes.length > 0) {
      setGoodsTypeId(activeGoodsTypes[0].id)
    }
  }, [activeGoodsTypes, goodsTypeId])

  const { data: selectedCustomerDetail } = useCustomer(selectedCustomerId ?? undefined)

  const selectedCustomer =
    selectedCustomerDetail ??
    (prefilledCustomer?.id === selectedCustomerId
      ? prefilledCustomer
      : undefined)
  const customerValue: CustomerPick | null = selectedCustomerId
    ? selectedCustomer
      ? { id: selectedCustomer.id, name: selectedCustomer.name, code: selectedCustomer.code, phone: selectedCustomer.phone, area: selectedCustomer.area?.name ?? null, status: selectedCustomer.status }
      : customerPick?.id === selectedCustomerId ? customerPick : { id: selectedCustomerId, name: 'Loading customer…' }
    : null

  const selectedGoodsType = activeGoodsTypes.find((g) => g.id === goodsTypeId)

  const pricingRule = useMemo(
    () =>
      pricingRules.find(
        (r) => r.method === apiMethod && r.active && r.currencyId === defaultCurrency?.id,
      ) ??
      pricingRules.find((r) => r.method === apiMethod && r.active),
    [pricingRules, apiMethod, defaultCurrency?.id],
  )

  const rateResolved = resolveShippingRatePreview({
    method: apiMethod,
    defaultRatePerKg: pricingRule?.ratePerKg,
    customerAirRate: selectedCustomer?.airShippingRatePerKg,
    customerSeaRate: selectedCustomer?.seaShippingRatePerKg,
    customerLandRate: selectedCustomer?.landShippingRatePerKg,
  })
  const ratePerKg = rateResolved.ratePerKg
  const currencyCode = pricingRule?.currency?.code ?? defaultCurrency?.code ?? 'USD'
  const shippingPreview = previewMultiply(ratePerKg, weightKg)
  const fromReceiving = Boolean(selectedReceivingId)

  const merchantOptions = useMemo(
    () =>
      searchMerchants.map((m) => ({
        id: m.id,
        primary: m.name,
        secondary: m.code,
        meta: undefined,
      })),
    [searchMerchants],
  )

  const pendingReceivings = selectedCustomerDetail?.pendingReceivings ?? []

  const prefillFromReceiving = (r: (typeof pendingReceivings)[number]) => {
    if (r.merchant?.id) {
      setMerchantId(r.merchant.id)
      setMerchantSearch(r.merchant.name)
    }
    if (r.goodsType?.id) setGoodsTypeId(r.goodsType.id)
    const ownLine = (r.lines?.length ?? 0) > 1 ? r.lines!.find((l) => l.customerId === selectedCustomerId && !l.shipment) : undefined
    if (ownLine) {
      if (ownLine.weightKg) setWeightKg(String(ownLine.weightKg))
      setPieces(ownLine.pieces)
    } else if (r.weightKg) setWeightKg(String(r.weightKg))
    if (r.parcels) setParcels(r.parcels as number)
  }

  const handleCreate = async () => {
    if (!selectedCustomerId) {
      showToast('Please select a customer.', 'error')
      return
    }
    if (!defaultCurrency) {
      showToast('No currency configured.', 'error')
      return
    }

    const receivedAt = businessDateIso ? `${businessDateIso}T12:00:00.000Z` : undefined

    try {
      let created: { id: string; shipmentNumber: string }

      if (selectedReceivingIds.length > 0) {
        const made: Array<{ id: string; shipmentNumber: string }> = []
        const problems: string[] = []
        for (const receivingId of selectedReceivingIds) {
          const pending = pendingReceivings.find((r) => r.id === receivingId)
          const label = pending?.receivingNumber ?? (receivingId === prefilledReceiving?.id ? prefilledReceiving.receivingNumber : 'goods')
          // P0-4: a receiving shared by several customers needs the line of the selected customer.
          const receivingLines = (receivingId === prefilledReceiving?.id
            ? prefilledReceiving?.lines?.map((l) => ({ id: l.id, customerId: l.customerId, shipment: l.shipment ?? null }))
            : pending?.lines) ?? []
          let lineId: string | undefined
          if (receivingLines.length > 1) {
            lineId = receivingLines.find((l) => l.customerId === selectedCustomerId && !l.shipment)?.id
            if (!lineId) {
              problems.push(`${label}: no goods of this customer left without a shipment`)
              continue
            }
          }
          try {
            const one = await runGuarded((overrideReason) =>
              createFromReceiving.mutateAsync({
                receivingId,
                input: { method: apiMethod, shippingCurrencyId: defaultCurrency.id, overrideReason, lineId },
              }),
            )
            made.push(one)
          } catch (error) {
            if (isRuleCancelled(error)) break
            problems.push(`${label}: ${apiErrorMessage(error, 'not created')}`)
          }
        }
        if (made.length === 0) {
          if (problems.length) showToast(problems.join(' · '), 'error')
          return
        }
        // P0-5: "Put on a Load" was silently ignored on this path. The shipments are created first; if the load
        // refuses them, say so plainly (they stay, waiting for a load).
        if (loadId) {
          try {
            await assignToLoad.mutateAsync({ shipmentIds: made.map((m) => m.id), loadId })
          } catch (loadError) {
            showToast(`${made.length === 1 ? `Shipment ${made[0].shipmentNumber}` : `${made.length} shipments`} created, but could not be put on the load: ${apiErrorMessage(loadError, 'the load refused it')}. Add ${made.length === 1 ? 'it' : 'them'} to a load from the shipment page.`, 'error')
            navigate(made.length === 1 ? `/shipments/${made[0].id}` : '/shipments')
            return
          }
        }
        if (made.length > 1 || problems.length) {
          showToast(`${made.length} ${made.length === 1 ? 'shipment' : 'shipments'} created: ${made.map((m) => m.shipmentNumber).join(', ')}.${problems.length ? ` Not created: ${problems.join(' · ')}` : ''}`, problems.length ? 'error' : 'success')
          navigate(returnTo ?? (made.length === 1 ? `/shipments/${made[0].id}` : '/shipments'))
          return
        }
        created = made[0]
      } else {
        if (!goodsTypeId || !merchantId) {
          showToast('Select a goods type and merchant, or link a pending receiving.', 'error')
          return
        }
        const parcelsNum = parcels === '' ? 0 : Number(parcels)
        const piecesNum = pieces === '' ? 0 : Number(pieces)
        if (parcelsNum < 1 || !Number.isInteger(parcelsNum)) {
          showToast('Enter a valid parcel count (1 or more).', 'error')
          return
        }
        if (piecesNum < 1 || !Number.isInteger(piecesNum)) {
          showToast('Enter a valid piece count (1 or more).', 'error')
          return
        }
        const weightError = weightInputError(weightKg)
        if (weightError) {
          showToast(weightError, 'error')
          return
        }
        const goods = goodsValueInput(goodsValue, noGoodsValue)
        if (goods.error) {
          showToast(goods.error, 'error')
          return
        }
        created = await runGuarded((overrideReason) =>
          createShipment.mutateAsync({
            customerId: selectedCustomerId,
            merchantId,
            goodsTypeId,
            method: apiMethod,
            description: description.trim() || selectedGoodsType?.name || 'Shipment',
            parcels: parcelsNum,
            pieces: piecesNum,
            weightKg: parseWeightInput(weightKg)!,
            goodsValue: noGoodsValue ? undefined : goodsValueInput(goodsValue, false).value,
            noGoodsValue: noGoodsValue || undefined,
            goodsCurrencyId: defaultCurrency.id,
            shippingCurrencyId: defaultCurrency.id,
            loadId: loadId || undefined,
            receivedAt,
            overrideReason,
          }),
        )
      }

      showToast(`Shipment ${created.shipmentNumber} created.`, 'success')
      navigate(returnTo ?? `/shipments/${created.id}`)
    } catch (error) {
      if (isRuleCancelled(error)) return
      showToast(apiErrorMessage(error, 'Failed to create shipment.'), 'error')
    }
  }

  return (
    <div className="page-container flex flex-col gap-5">
      {ruleDialog}
      <div className="flex w-full max-w-[720px] flex-col gap-5">
        <section className="rounded-[var(--radius-lg)] border border-[var(--color-border)] bg-[var(--color-surface)] p-5 shadow-[var(--shadow-card)]">
          <SectionHeading label="Customer" accent="ops" />
          <p className="mt-1 text-[13px] text-[var(--color-text-secondary)]">
            Search by name, code, or phone. Rates and area fill from the customer profile.
          </p>
          <div className="mt-4">
            <CustomerCombobox
              value={customerValue}
              onChange={(c) => { setCustomerPick(c); setSelectedCustomerId(c?.id ?? null) }}
              disabled={fromReceiving}
              data-testid="shipment-customer"
            />
            {selectedCustomerId ? <div className="mt-3"><CustomerMoneyStrip customerId={selectedCustomerId} /></div> : null}
            {pendingReceivings.length > 0 ? (
              <div className="mt-4" data-testid="pending-goods">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-[12px] font-semibold text-[var(--color-text-secondary)]">
                    Goods waiting to ship ({pendingReceivings.length}) — choose one or more
                  </p>
                  <div className="flex gap-2 text-[12px] font-semibold">
                    {selectedReceivingIds.length < pendingReceivings.length ? (
                      <button type="button" className="text-[var(--color-brand-link)] hover:underline" onClick={() => { if (selectedReceivingIds.length === 0) prefillFromReceiving(pendingReceivings[0]); setSelectedReceivingIds(pendingReceivings.map((r) => r.id)) }}>Select all</button>
                    ) : null}
                    {selectedReceivingIds.length > 0 ? (
                      <button type="button" className="text-[var(--color-text-muted)] hover:underline" onClick={() => setSelectedReceivingIds([])}>Clear</button>
                    ) : null}
                  </div>
                </div>
                <ul className="mt-2 flex flex-col gap-1">
                  {pendingReceivings.map((r) => (
                    <li key={r.id}>
                      <button
                        type="button"
                        role="checkbox"
                        aria-checked={selectedReceivingIds.includes(r.id)}
                        className={cn(
                          'flex w-full items-center gap-2 rounded-[var(--radius-md)] border px-3 py-2 text-left text-[12px]',
                          selectedReceivingIds.includes(r.id)
                            ? 'border-[var(--color-brand-link)] bg-[var(--color-info-bg)]'
                            : 'border-[var(--color-border)] hover:bg-[var(--color-surface-muted)]',
                        )}
                        onClick={() => {
                          if (selectedReceivingIds.includes(r.id)) {
                            setSelectedReceivingIds((ids) => ids.filter((x) => x !== r.id))
                            return
                          }
                          const first = selectedReceivingIds.length === 0
                          setSelectedReceivingIds((ids) => [...ids, r.id])
                          if (first) prefillFromReceiving(r)
                        }}
                      >
                        <span aria-hidden className={cn('flex size-4 shrink-0 items-center justify-center rounded border text-[10px] font-bold', selectedReceivingIds.includes(r.id) ? 'border-[var(--color-brand-link)] bg-[var(--color-brand-link)] text-white' : 'border-[var(--color-border-strong,var(--color-border))]')}>{selectedReceivingIds.includes(r.id) ? '✓' : ''}</span>
                        <span className="font-semibold">{r.receivingNumber}</span>
                        <span className="ml-2 text-[var(--color-text-muted)]">
                          {r.merchant?.name ? `Merchant: ${r.merchant.name} · ` : ''}
                          {r.parcels} parcels · {formatWeightKg(r.weightKg)} kg · {formatDate(r.receivedAt)}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </div>
        </section>

        <section className="rounded-[var(--radius-lg)] border border-[var(--color-border)] bg-[var(--color-surface)] p-5 shadow-[var(--shadow-card)]">
          <SectionHeading label="Shipment Details" accent="transport" />
          <div className="mt-4 flex gap-2">
            {(['Air', 'Sea', 'Land'] as const).map((m) => {
              const Icon = m === 'Air' ? PlaneTakeoff : m === 'Land' ? Truck : Anchor
              return (
                <button
                  key={m}
                  type="button"
                  onClick={() => {
                    setMethod(m)
                    setLoadId('')
                  }}
                  className={cn(
                    'flex flex-1 items-center justify-center gap-2 rounded-[var(--radius-md)] border px-4 py-2.5 text-[13px] font-semibold',
                    method === m
                      ? 'border-[var(--color-action)] bg-[var(--color-action)] text-[var(--color-text-inverse)]'
                      : 'border-[var(--color-border)] text-[var(--color-text-secondary)]',
                  )}
                >
                  <Icon className="size-4" />
                  {m}
                </button>
              )
            })}
          </div>
          <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
            <FormField label="Goods Type">
              <select
                value={goodsTypeId}
                onChange={(e) => setGoodsTypeId(e.target.value)}
                className={inputClassName}
                disabled={fromReceiving}
              >
                {activeGoodsTypes.map((g) => (
                  <option key={g.id} value={g.id}>{g.name}</option>
                ))}
              </select>
            </FormField>
            <div className="sm:col-span-2">
              <EntitySearchSelect
                label="Merchant"
                placeholder="Search merchant name or code…"
                valueId={merchantId || null}
                displayValue={merchantSearch || searchMerchants.find((m) => m.id === merchantId)?.name || ''}
                onDisplayChange={setMerchantSearch}
                onSelect={(opt) => {
                  setMerchantId(opt.id)
                  setMerchantSearch(opt.primary)
                }}
                onClear={() => setMerchantId('')}
                options={merchantOptions}
                loading={merchantsQuery.isFetching}
                disabled={fromReceiving}
              />
            </div>
          </div>
        </section>

        <section className="rounded-[var(--radius-lg)] border border-[var(--color-border)] bg-[var(--color-surface)] p-5 shadow-[var(--shadow-card)]">
          <SectionHeading label="Package Details" accent="ops" />
          <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-3">
            <FormField label="Parcels">
              <input
                type="number"
                min={1}
                value={parcels}
                onChange={(e) => setParcels(Number(e.target.value))}
                className={inputClassName}
                disabled={fromReceiving}
              />
            </FormField>
            <FormField label="Pieces">
              <input
                type="number"
                min={1}
                value={pieces}
                onChange={(e) => setPieces(Number(e.target.value))}
                className={inputClassName}
                disabled={fromReceiving}
              />
            </FormField>
            <FormField label="Weight (KG)">
              <input
                type="text"
                inputMode="decimal"
                placeholder="e.g. 8 or 0.01"
                value={weightKg}
                onChange={(e) => setWeightKg(e.target.value)}
                className={inputClassName}
                disabled={fromReceiving}
              />
            </FormField>
          </div>
        </section>

        <section className="rounded-[var(--radius-lg)] border border-[var(--color-border)] bg-[var(--color-surface)] p-5 shadow-[var(--shadow-card)]">
          <SectionHeading label="Goods & date" accent="delivery" />
          <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
            <FormField label="Goods / description">
              <input
                className={inputClassName}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder={selectedGoodsType?.name ?? 'Description'}
                disabled={Boolean(selectedReceivingId)}
              />
            </FormField>
            <BusinessDateInput
              label="Business date"
              valueIso={businessDateIso}
              onChangeIso={(iso) => setBusinessDateIso(iso || todayIsoDateLocal())}
            />
            <FormField label="Goods Value ($)" hint="Above zero. If the goods really have no value, tick the box.">
              <input
                type="text"
                inputMode="decimal"
                aria-label="Goods value"
                value={noGoodsValue ? '' : goodsValue}
                onChange={(e) => setGoodsValue(e.target.value)}
                className={inputClassName}
                disabled={fromReceiving || noGoodsValue}
              />
              <label className="mt-2 flex items-center gap-2 text-[13px]">
                <input
                  type="checkbox"
                  checked={noGoodsValue}
                  disabled={fromReceiving}
                  onChange={(e) => {
                    setNoGoodsValue(e.target.checked)
                    if (e.target.checked) setGoodsValue('')
                  }}
                />
                No goods value
              </label>
            </FormField>
            <RemotePicker
              label="Put on a Load"
              placeholder="Type a load number (optional)…"
              value={loadId}
              onChange={(id) => setLoadId(id)}
              useOptions={useOpenLoadPicker}
              filters={{ method: apiMethod }}
              clearLabel="Not on a load"
              hint="Optional. Only loads of the same method that have not arrived can take new shipments."
            />
          </div>
        </section>
      </div>

      <aside className="w-full shrink-0 lg:w-80">
        <div className="sticky top-5 rounded-[var(--radius-lg)] border border-[var(--color-border)] bg-[var(--color-surface)] p-5 shadow-[var(--shadow-card)]">
          <SectionHeading label="Summary" accent="success" />
          <dl className="mt-4 flex flex-col gap-2 text-[13px]">
            <div className="flex justify-between">
              <dt className="text-[var(--color-text-muted)]">Method</dt>
              <dd className="font-medium">{method}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-[var(--color-text-muted)]">Weight</dt>
              <dd className="font-medium">{formatWeightKg(weightKg)} KG</dd>
            </div>
            {fromReceiving ? (
              <p className="text-[12px] text-[var(--color-text-muted)]">
                {selectedReceivingIds.length > 1
                  ? `${selectedReceivingIds.length} goods entries chosen: one shipment is made for each, with its own weight, parcels and value. The figures shown are for the first one. Choose Air, Sea or Land here.`
                  : 'Weight, parcels, merchant, and goods value are copied from the receiving. Choose Air or Sea here.'}
              </p>
            ) : null}
            <div className="flex justify-between">
              <dt className="text-[var(--color-text-muted)]">
                Shipping ({ratePerKg} {currencyCode}/kg · {rateResolved.source === 'CUSTOMER' ? 'Customer rate' : rateResolved.source === 'MANUAL' ? 'Manual' : 'Default'})
              </dt>
              <dd className="font-medium">{formatMoney(shippingPreview, currencyCode)}</dd>
            </div>
            <div className="mt-2 flex justify-between border-t border-[var(--color-border)] pt-2">
              <dt className="font-bold">Estimated shipping</dt>
              <dd className="text-[18px] font-bold">{formatMoney(shippingPreview, currencyCode)}</dd>
            </div>
            <p className="mt-2 text-[11px] text-[var(--color-text-muted)]">
              Preview only. The server stores the official charge from rate × weight.
            </p>
          </dl>
          <div className="mt-5 flex flex-col gap-2">
            <button
              type="button"
              onClick={() => void handleCreate()}
              disabled={saving}
              className="rounded-[var(--radius-md)] bg-[var(--color-action)] px-4 py-2.5 text-[13px] font-semibold text-[var(--color-text-inverse)] disabled:opacity-50"
            >
              {saving ? 'Creating…' : selectedReceivingIds.length > 1 ? `Create ${selectedReceivingIds.length} Shipments` : 'Create Shipment'}
            </button>
            <button
              type="button"
              onClick={() => navigate('/shipments')}
              className="rounded-[var(--radius-md)] px-4 py-2 text-[13px] font-medium text-[var(--color-text-muted)] hover:underline"
            >
              Cancel
            </button>
          </div>
        </div>
      </aside>
    </div>
  )
}
