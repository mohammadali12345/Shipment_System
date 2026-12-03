import { useMemo, useState } from 'react'
import type { ApiShipmentDetail, ShipmentEditPolicy } from '../../api/types'
import { BusinessDateInput } from '../../components/forms/BusinessDateInput'
import { EntitySearchSelect } from '../../components/forms/EntitySearchSelect'
import { FormField, inputClassName } from '../../components/ui/FormField'
import { RightDrawer } from '../../components/ui/RightDrawer'
import { useGoodsTypes, useMerchants } from '../../hooks/queries/useMasterData'
import { useDebouncedValue } from '../../hooks/useDebouncedValue'
import { isoDateFromApiTimestamp, toBusinessDateIsoPayload } from '../../lib/businessDates'
import { mapMethodLabel, mapMethodToApi } from '../../lib/apiStatusMaps'
import { goodsValueInput, parseWeightInput, weightInputError } from '../../lib/weightInput'

interface EditShipmentDrawerProps {
  open: boolean
  onClose: () => void
  shipment: ApiShipmentDetail
  policy: ShipmentEditPolicy | undefined
  submitting: boolean
  onSubmit: (payload: Record<string, unknown>) => Promise<void>
}

function canEdit(policy: ShipmentEditPolicy | undefined, field: string) {
  return Boolean(policy?.editableFields.includes(field))
}

export function EditShipmentDrawer({
  open,
  onClose,
  shipment,
  policy,
  submitting,
  onSubmit,
}: EditShipmentDrawerProps) {
  const [description, setDescription] = useState(shipment.description)
  const [externalDocumentNumber, setExternalDocumentNumber] = useState(shipment.externalDocumentNumber ?? '')
  const [parcels, setParcels] = useState(String(shipment.parcels))
  const [pieces, setPieces] = useState(String(shipment.pieces))
  const [weightKg, setWeightKg] = useState(String(shipment.weightKg))
  const [goodsValue, setGoodsValue] = useState(shipment.noGoodsValue ? '' : (shipment.goodsValue ?? ''))
  const [noGoodsValue, setNoGoodsValue] = useState(shipment.noGoodsValue === true)
  const [formError, setFormError] = useState<string | null>(null)
  const [method, setMethod] = useState(mapMethodLabel(shipment.method))
  const [goodsTypeId, setGoodsTypeId] = useState(shipment.goodsType?.id ?? '')
  const [businessDate, setBusinessDate] = useState(isoDateFromApiTimestamp(shipment.receivedAt))

  const [merchantSearch, setMerchantSearch] = useState('')
  const [merchantId, setMerchantId] = useState(shipment.merchant?.id ?? '')
  const debouncedMerchant = useDebouncedValue(merchantSearch, 300)
  const merchantsQuery = useMerchants({ page: 1, pageSize: 20, search: debouncedMerchant || undefined })
  const { data: goodsTypes = [] } = useGoodsTypes()

  const merchantOptions = useMemo(
    () =>
      (merchantsQuery.data?.data ?? []).map((m) => ({
        id: m.id,
        primary: m.code,
        secondary: `${m.name}${m.phone ? ` • ${m.phone}` : ''}`,
      })),
    [merchantsQuery.data],
  )

  const lockedHint = policy?.financialLock
    ? 'Some fields are locked because this shipment is linked to delivery or payments.'
    : policy?.operationalLock
      ? 'Load assignment limits changes to weights, pricing, and parties.'
      : undefined

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setFormError(null)
    const payload: Record<string, unknown> = {}
    if (canEdit(policy, 'description') && description.trim()) payload.description = description.trim()
    if (canEdit(policy, 'externalDocumentNumber')) {
      payload.externalDocumentNumber = externalDocumentNumber.trim() || null
    }
    if (canEdit(policy, 'receivedAt')) {
      payload.receivedAt = toBusinessDateIsoPayload(businessDate)
    }
    if (canEdit(policy, 'merchantId') && merchantId) payload.merchantId = merchantId
    if (canEdit(policy, 'method')) payload.method = mapMethodToApi(method)
    if (canEdit(policy, 'goodsTypeId')) payload.goodsTypeId = goodsTypeId
    if (canEdit(policy, 'parcels')) payload.parcels = Number(parcels)
    if (canEdit(policy, 'pieces')) payload.pieces = Number(pieces)
    if (canEdit(policy, 'weightKg')) {
      const weightError = weightInputError(weightKg)
      if (weightError) return setFormError(weightError)
      payload.weightKg = parseWeightInput(weightKg)
    }
    if (canEdit(policy, 'goodsValue')) {
      const goods = goodsValueInput(goodsValue, noGoodsValue)
      if (goods.error) return setFormError(goods.error)
      payload.noGoodsValue = noGoodsValue
      if (!noGoodsValue) payload.goodsValue = goods.value
    }
    await onSubmit(payload)
  }

  return (
    <RightDrawer
      open={open}
      onClose={onClose}
      title="Edit shipment"
      subtitle={lockedHint ?? 'Update fields that are still editable for this shipment status.'}
      footer={
        <>
          <button type="button" onClick={onClose} disabled={submitting} className="rounded-[var(--radius-md)] border border-[var(--color-border)] px-4 py-2 text-[13px] font-semibold">
            Cancel
          </button>
          <button
            type="submit"
            form="edit-shipment-form"
            disabled={submitting || policy?.archived}
            className="rounded-[var(--radius-md)] bg-[var(--color-action)] px-4 py-2 text-[13px] font-semibold text-[var(--color-text-inverse)] disabled:opacity-60"
          >
            {submitting ? 'Saving…' : 'Save changes'}
          </button>
        </>
      }
    >
      <form id="edit-shipment-form" onSubmit={handleSubmit} className="flex flex-col gap-4">
        <FormField label="Description" hint="Optional">
          <input
            className={inputClassName}
            value={description}
            disabled={!canEdit(policy, 'description')}
            onChange={(e) => setDescription(e.target.value)}
            required
          />
        </FormField>
        <FormField label="External document #">
          <input
            className={inputClassName}
            value={externalDocumentNumber}
            disabled={!canEdit(policy, 'externalDocumentNumber')}
            onChange={(e) => setExternalDocumentNumber(e.target.value)}
          />
        </FormField>
        {canEdit(policy, 'receivedAt') ? (
          <BusinessDateInput
            label="Business date"
            valueIso={businessDate}
            onChangeIso={(iso) => setBusinessDate(iso)}
          />
        ) : null}
        {canEdit(policy, 'merchantId') ? (
          <EntitySearchSelect
            label="Merchant"
            placeholder="Search code or name…"
            valueId={merchantId || null}
            displayValue={merchantSearch || (shipment.merchant ? `${shipment.merchant.code} · ${shipment.merchant.name}` : '')}
            onDisplayChange={setMerchantSearch}
            onSelect={(opt) => {
              setMerchantId(opt.id)
              setMerchantSearch(`${opt.primary} · ${opt.secondary ?? ''}`)
            }}
            onClear={() => {
              setMerchantId('')
              setMerchantSearch('')
            }}
            options={merchantOptions}
            loading={merchantsQuery.isFetching}
          />
        ) : null}
        {canEdit(policy, 'method') ? (
          <FormField label="Method">
            <select className={inputClassName} value={method} onChange={(e) => setMethod(e.target.value)}>
              <option value="Air">Air</option>
              <option value="Sea">Sea</option>
              <option value="Land">Land</option>
            </select>
          </FormField>
        ) : null}
        {canEdit(policy, 'goodsTypeId') ? (
          <FormField label="Goods type">
            <select className={inputClassName} value={goodsTypeId} onChange={(e) => setGoodsTypeId(e.target.value)}>
              {goodsTypes.filter((g) => g.active).map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                </option>
              ))}
            </select>
          </FormField>
        ) : null}
        <div className="grid grid-cols-3 gap-3">
          <FormField label="Parcels">
            <input
              type="number"
              min={1}
              className={inputClassName}
              value={parcels}
              disabled={!canEdit(policy, 'parcels')}
              onChange={(e) => setParcels(e.target.value)}
            />
          </FormField>
          <FormField label="Pieces">
            <input
              type="number"
              min={1}
              className={inputClassName}
              value={pieces}
              disabled={!canEdit(policy, 'pieces')}
              onChange={(e) => setPieces(e.target.value)}
            />
          </FormField>
          <FormField label="Weight (KG)">
            <input
              className={inputClassName}
              value={weightKg}
              disabled={!canEdit(policy, 'weightKg')}
              onChange={(e) => setWeightKg(e.target.value)}
            />
          </FormField>
        </div>
        {canEdit(policy, 'goodsValue') ? (
          <FormField label="Goods value" hint="Above zero. If the goods really have no value, tick the box.">
            <input
              className={inputClassName}
              inputMode="decimal"
              value={noGoodsValue ? '' : goodsValue}
              disabled={noGoodsValue}
              onChange={(e) => setGoodsValue(e.target.value)}
            />
            <label className="mt-2 flex items-center gap-2 text-[13px]">
              <input
                type="checkbox"
                checked={noGoodsValue}
                onChange={(e) => {
                  setNoGoodsValue(e.target.checked)
                  if (e.target.checked) setGoodsValue('')
                }}
              />
              No goods value
            </label>
          </FormField>
        ) : null}
        {formError ? <p className="text-[13px] text-[var(--color-danger-text)]" role="alert">{formError}</p> : null}
      </form>
    </RightDrawer>
  )
}
