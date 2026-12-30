import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ArrowLeft, ArrowRight, Boxes, Check, Plus, Trash2, UserRound } from 'lucide-react'
import { ApiError, apiErrorMessage, newClientMutationId } from '../../api/client'
import { useApp } from '../../app/providers/AppProvider'
import { useAuth } from '../../app/providers/AuthProvider'
import { CustomerCombobox, type CustomerPick } from '../../components/customers/CustomerCombobox'
import { CustomerMoneyStrip } from '../../components/customers/CustomerMoneyStrip'
import { BusinessDateInput } from '../../components/forms/BusinessDateInput'
import { RemotePicker } from '../../components/forms/RemotePicker'
import { Button } from '../../components/ui/Button'
import { FormField, inputClassName, textareaClassName } from '../../components/ui/FormField'
import { RightDrawer } from '../../components/ui/RightDrawer'
import { Segmented } from '../../components/ui/Segmented'
import { useCustomerReceivingContext } from '../../hooks/queries/useCustomers'
import { useCurrencies, useGoodsTypes } from '../../hooks/queries/useMasterData'
import { useMerchantPicker } from '../../hooks/queries/usePickerOptions'
import { useCreateReceiving } from '../../hooks/queries/useReceivings'
import { cn } from '../../lib/cn'
import { formatDateTime } from '../../lib/formatters'
import { clearFormDraft, loadFormDraft, saveFormDraft } from '../../offline/formDrafts'
import { AddMerchantDrawer } from '../Merchants/AddMerchantDrawer'
import { CustomerGoodsContext } from './CustomerGoodsContext'
import { findChoice, NEW_ORDER } from './orderChoices'
import { AlreadyReceived, Block, FieldError, LineName, LineOrderPicker, OrderOption, ReviewStep, StepBar, StepTitle, SummaryPanel } from './ReceiveGoodsParts'
import {
  activeLines, buildReceivingInput, emptyDraft, emptyKind, emptyLine, firstOpenStep, isBlank, lineDescription, linePieces, nextCarton, stepErrors, STEPS, upgradeDraft,
  type Errors, type GoodsKind, type OrderChoice, type ReceivingDraft, type ReceivingLineDraft, type Step,
} from './receivingForm'
import { ReceivingDetailDrawer } from './ReceivingDetailDrawer'

interface ReceiveGoodsDrawerProps {
  open: boolean
  onClose: () => void
  onSaved?: () => void
  initialCustomerId?: string
  /** Opened from an order's merchant: the merchant and its merchant order are filled in. */
  initialMerchantId?: string
  initialMerchantName?: string
  initialMerchantOrderId?: string
  /** Opened from an order's goods without a merchant order: the goods are linked to the order itself. */
  initialCustomerOrderId?: string
}

export function ReceiveGoodsDrawer({ open, ...props }: ReceiveGoodsDrawerProps) {
  // Each opening starts from the kept draft (or from the order it was opened for), never from stale state.
  return open ? <ReceiveGoodsForm key={[props.initialCustomerId, props.initialMerchantOrderId, props.initialCustomerOrderId].join()} {...props} /> : null
}

function ReceiveGoodsForm({ onClose, onSaved, initialCustomerId, initialMerchantId, initialMerchantName, initialMerchantOrderId, initialCustomerOrderId }: Omit<ReceiveGoodsDrawerProps, 'open'>) {
  const { showToast } = useApp()
  const { can } = useAuth()
  const navigate = useNavigate()
  const createReceiving = useCreateReceiving()
  const { data: goodsTypes = [] } = useGoodsTypes()
  const { data: currencies = [] } = useCurrencies()
  const currencyId = currencies.find((c) => c.code === 'USD')?.id ?? currencies[0]?.id ?? ''

  // Opened for one customer, the form keeps its own draft, so it never mixes with another customer's unfinished one.
  const draftKey = initialCustomerId ? (`receiving:${initialCustomerId}` as const) : 'receiving'
  const [restored] = useState(() => loadFormDraft<ReceivingDraft>(draftKey))
  const [draft, setDraft] = useState<ReceivingDraft>(() => restored ? upgradeDraft(restored.data) : { ...emptyDraft(), merchantId: initialMerchantId ?? '', merchantName: initialMerchantName ?? '' })
  const [showRestored, setShowRestored] = useState(Boolean(restored))
  const [step, setStep] = useState<Step>(() => firstOpenStep(draft))
  const [errors, setErrors] = useState<Errors>({})
  const [saveError, setSaveError] = useState<string | null>(null)
  const [duplicate, setDuplicate] = useState<{ text: string; another: boolean } | null>(null)
  const [openReceivingId, setOpenReceivingId] = useState<string | null>(null)
  const [addMerchant, setAddMerchant] = useState(false)
  // "Save goods" appears where "Continue" was: a double click must never save before the review was read.
  const [settling, setSettling] = useState(false)
  const saving = useRef(false)
  const closed = useRef(false)
  const body = useRef<HTMLDivElement>(null)

  const lines = activeLines(draft)
  const first = lines[0]
  const context = useCustomerReceivingContext(first.customer?.id ?? initialCustomerId)
  const index = STEPS.indexOf(step)
  const overlay = Boolean(openReceivingId) || addMerchant
  const pending = createReceiving.isPending

  // Everything typed is kept on this device until it is saved, also when the drawer is closed by mistake.
  useEffect(() => {
    if (closed.current) return
    if (isBlank(draft)) clearFormDraft(draftKey)
    else saveFormDraft(draftKey, draft)
  }, [draft, draftKey])

  const changed = useCallback((fields: string[]) => {
    setDuplicate(null)
    setSaveError(null)
    setErrors((e) => Object.fromEntries(Object.entries(e).filter(([k]) => !fields.includes(k))))
  }, [])
  const change = useCallback((patch: Partial<ReceivingDraft>) => {
    setDraft((d) => ({ ...d, ...patch }))
    changed(Object.keys(patch))
  }, [changed])
  const changeLine = useCallback((key: string, patch: Partial<ReceivingLineDraft>) => {
    setDraft((d) => ({ ...d, lines: d.lines.map((l) => (l.key === key ? { ...l, ...patch } : l)) }))
    const fields = Object.keys(patch).map((f) => (f === 'weighLater' ? 'weightKg' : f === 'noValue' ? 'value' : f))
    changed(fields.map((f) => `${key}.${f}`))
  }, [changed])

  const changeKind = (l: ReceivingLineDraft, key: string, patch: Partial<GoodsKind>) => {
    changeLine(l.key, { more: l.more.map((k) => (k.key === key ? { ...k, ...patch } : k)) })
    changed(Object.keys(patch).map((f) => `${l.key}.more.${key}.${f}`))
  }

  const go = useCallback((to: Step) => {
    if (to === 'review') {
      setSettling(true)
      window.setTimeout(() => setSettling(false), 700)
    }
    setErrors({})
    setStep(to)
    window.setTimeout(() => {
      body.current?.closest('.ui-drawer-body')?.scrollTo({ top: 0 })
      body.current?.querySelector<HTMLElement>('.rg-step-body :is(input:not([type=checkbox], [type=search], [readonly]), select)')?.focus({ preventScroll: true })
    }, 0)
  }, [])

  // The drawer focuses its first button when it opens. Typing must go into the search box, or the code typed is lost
  // while the list of recent customers stays open.
  useEffect(() => {
    const t = window.setTimeout(() => body.current?.querySelector<HTMLElement>('.rg-step-body [role=combobox]')?.focus({ preventScroll: true }), 80)
    return () => window.clearTimeout(t)
  }, [])

  /** An order of one merchant also says who sent the goods. */
  const chooseOrder = useCallback((key: string, order: OrderChoice) => {
    changeLine(key, { order })
    const merchant = order.merchant
    if (!merchant) return
    const name = `${merchant.code} · ${merchant.name}`
    setDraft((d) => (!d.shared || !d.merchantId
      ? { ...d, merchantId: merchant.id, merchantName: name }
      : { ...d, lines: d.lines.map((l) => (l.key === key ? { ...l, merchantId: merchant.id === d.merchantId ? '' : merchant.id, merchantName: merchant.id === d.merchantId ? '' : name } : l)) }))
  }, [changeLine])

  // Opened from a customer or an order: fill them in once the customer's records are here.
  const prefilled = useRef(false)
  useEffect(() => {
    if (prefilled.current || !initialCustomerId || context.data?.customer.id !== initialCustomerId) return
    prefilled.current = true
    const c = context.data.customer
    const choice = findChoice(context.data, { merchantOrderId: initialMerchantOrderId, customerOrderId: initialCustomerOrderId })
    if (!first.customer) changeLine(first.key, { customer: { id: c.id, name: c.name, code: c.code, phone: c.phone, area: c.area, address: c.address, status: c.status } })
    if (choice && !draft.shared) chooseOrder(first.key, choice)
    if (step === 'order' && choice) go('goods')
  }, [context.data, initialCustomerId, initialMerchantOrderId, initialCustomerOrderId, first, draft.shared, step, changeLine, chooseOrder, go])

  const chooseCustomer = (line: ReceivingLineDraft, customer: CustomerPick | null) => {
    // An order of the previous customer must not stay linked to another customer's goods.
    changeLine(line.key, customer?.id === line.customer?.id ? { customer } : { customer, order: null })
  }

  const showErrors = (found: Errors, at: Step) => {
    setStep(at)
    setErrors(found)
    window.setTimeout(() => body.current?.querySelector('.field-error-in')?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 50)
  }
  const next = () => {
    const found = stepErrors(draft, step)
    if (Object.keys(found).length) showErrors(found, step)
    else go(STEPS[index + 1])
  }

  const save = async ({ another = false, confirmed = false } = {}) => {
    if (saving.current) return
    const missing = firstOpenStep(draft)
    if (missing !== 'review') { showErrors(stepErrors(draft, missing), missing); return }
    if (!currencyId) { setSaveError('The currencies are still loading. Try again in a moment.'); return }
    saving.current = true
    setSaveError(null)
    setDuplicate(null)
    const input = buildReceivingInput(draft, currencyId)
    // The same content sent again (for example after a lost connection) keeps its id: the server records it once.
    const content = JSON.stringify(input)
    const attempt = draft.attempt?.content === content ? draft.attempt : { id: newClientMutationId(), content }
    const tried = { ...draft, attempt }
    setDraft(tried)
    saveFormDraft(draftKey, tried)
    try {
      const result = await createReceiving.mutateAsync({ ...input, clientMutationId: attempt.id, duplicateCheck: !confirmed })
      if (result.mode === 'queued') showToast('Saved on this device. It is sent when the connection is back.', 'info')
      else {
        // The real numbers, now that the goods exist.
        const n = result.customerParcelSeq
        const cartons = draft.shared || !n ? '' : `, carton${result.parcels > 1 ? 's' : ''} #${n}${result.parcels > 1 ? `–#${n + result.parcels - 1}` : ''}`
        const orders = result.orders?.map((o) => o.orderNumber).join(', ')
        const saved = `Goods saved: ${result.receivingNumber}${cartons}${orders ? `, order ${orders}` : ''}.`
        showToast(another ? `${saved} Enter the next carton.` : saved, 'success', can('shipments:write') && !another && !draft.shared && !first.weighLater
          ? [{ label: 'Create Shipment', onClick: () => navigate('/shipments/new', { state: { receivingId: result.id, customerId: result.customerId } }) }]
          : undefined)
      }
      if (another) {
        // A new order made with this carton is the order of the next cartons too, not one more new order each time.
        const made = result.mode === 'online' ? result.orders ?? [] : []
        const following = nextCarton(draft)
        setDraft({ ...following, lines: following.lines.map((l) => {
          const o = l.order?.type === 'NEW' ? made.find((x) => x.customerId === l.customer?.id) : undefined
          return o ? { ...l, order: { type: 'ORDER' as const, id: o.id, orderNumber: o.orderNumber, description: o.description } } : l
        }) })
        setShowRestored(false)
        go('goods')
      } else {
        closed.current = true
        clearFormDraft(draftKey)
        onSaved?.()
        onClose()
      }
    } catch (error) {
      if (error instanceof ApiError && error.code === 'POSSIBLE_DUPLICATE') setDuplicate({ text: error.message, another })
      else setSaveError(apiErrorMessage(error, 'The goods could not be saved. Your entries are kept. Try again.'))
    } finally {
      saving.current = false
    }
  }

  const discard = () => {
    clearFormDraft(draftKey)
    prefilled.current = false
    setDraft({ ...emptyDraft(), merchantId: initialMerchantId ?? '', merchantName: initialMerchantName ?? '' })
    setShowRestored(false)
    go('order')
  }

  const parcels = Number(draft.parcels)
  const from = context.data?.nextParcelNumber
  const parcelNumbers = !draft.shared && from && Number.isInteger(parcels) && parcels >= 1 ? (parcels > 1 ? `#${from}–#${from + parcels - 1}` : `#${from}`) : null
  const merchantFixed = !draft.shared && first.order?.type === 'MERCHANT_ORDER'

  return (
    <>
      <RightDrawer
        open
        onClose={() => { if (!overlay && !pending) onClose() }}
        title="Customer Order and Goods"
        subtitle="The order and the goods received for it, in one place"
        width="xl"
        footer={
          <div className="flex w-full flex-wrap items-center gap-2">
            {index > 0
              ? <Button variant="secondary" size="lg" disabled={pending} icon={<ArrowLeft className="size-4" />} onClick={() => go(STEPS[index - 1])}>Back</Button>
              : <Button variant="secondary" size="lg" onClick={onClose}>Cancel</Button>}
            <span className="ml-auto flex flex-wrap justify-end gap-2">
              {step === 'review' ? (
                <>
                  <Button variant="secondary" size="lg" disabled={pending || settling || Boolean(duplicate)} icon={<Plus className="size-4" />} onClick={() => void save({ another: true })}>Save and add another</Button>
                  <Button variant="primary" size="lg" loading={pending} disabled={pending || settling || Boolean(duplicate)} icon={<Check className="size-4" />} onClick={() => void save()}>{pending ? 'Saving…' : 'Save goods'}</Button>
                </>
              ) : (
                <Button variant="primary" size="lg" type="submit" form="receive-goods-form" data-testid="continue">Continue <ArrowRight className="size-4" aria-hidden /></Button>
              )}
            </span>
          </div>
        }
      >
        <div ref={body} className="rg-layout">
          <div className="min-w-0">
            <StepBar step={step} reachable={firstOpenStep(draft)} onStep={go} />
            {showRestored && restored ? (
              <div className="mt-5 flex items-center justify-between gap-3 rounded-[var(--radius-md)] border border-[var(--color-info-border)] bg-[var(--color-info-bg)] px-4 py-2.5 text-[13px]">
                <span>Continuing what you started on {formatDateTime(restored.savedAt)}.</span>
                <button type="button" className="shrink-0 font-semibold text-[var(--color-brand-link)] hover:underline" onClick={discard}>Start again</button>
              </div>
            ) : null}
            <form id="receive-goods-form" noValidate onSubmit={(e) => { e.preventDefault(); if (step !== 'review') next() }}>
              <div key={step} className="rg-step-body">
                <StepTitle step={step} />

                {step === 'order' ? (
                  <div className="flex flex-col gap-4">
                    <Segmented
                      label="Who the goods are for"
                      className="w-fit"
                      value={draft.shared ? 'shared' : 'one'}
                      onChange={(v) => change({ shared: v === 'shared', lines: v === 'shared' && draft.lines.length < 2 ? [...draft.lines, emptyLine()] : draft.lines })}
                      options={[{ value: 'one', label: 'One customer', icon: UserRound }, { value: 'shared', label: 'Shared carton', icon: Boxes }]}
                    />
                    {lines.map((l, i) => (
                      <Block
                        key={l.key}
                        title={draft.shared ? `Customer ${i + 1}` : undefined}
                        aside={draft.shared && lines.length > 2 ? (
                          <button type="button" aria-label={`Remove customer ${i + 1}`} onClick={() => change({ lines: draft.lines.filter((x) => x.key !== l.key) })} className="rounded-[var(--radius-sm)] p-1.5 text-[var(--color-text-muted)] transition-colors hover:bg-[var(--color-danger-bg)] hover:text-[var(--color-danger-text)]">
                            <Trash2 className="size-4" aria-hidden />
                          </button>
                        ) : undefined}
                      >
                        <CustomerCombobox
                          label="Customer"
                          required
                          autoFocus={i === 0 && !l.customer}
                          value={l.customer}
                          error={errors[`${l.key}.customer`]}
                          data-testid={draft.shared ? `receiving-line-${i}-customer` : 'receiving-customer'}
                          onChange={(c) => chooseCustomer(l, c)}
                        />
                        {draft.shared && l.customer ? (
                          <div className="mt-4 flex flex-col gap-4">
                            <CustomerMoneyStrip customerId={l.customer.id} />
                            <LineOrderPicker line={l} error={errors[`${l.key}.order`]} onChoose={(o) => chooseOrder(l.key, o)} />
                          </div>
                        ) : null}
                      </Block>
                    ))}
                    {draft.shared ? <Button variant="tertiary" className="w-fit" icon={<Plus className="size-4" />} onClick={() => change({ lines: [...draft.lines, emptyLine()] })}>Add another customer</Button> : null}
                    {!draft.shared && first.customer ? (
                      <>
                        <CustomerMoneyStrip customerId={first.customer.id} title="Balance now" />
                        {errors[`${first.key}.order`] ? <FieldError text={errors[`${first.key}.order`]} /> : null}
                        <OrderOption choice={NEW_ORDER} chosen={first.order?.type === 'NEW'} onChoose={() => { chooseOrder(first.key, NEW_ORDER); go('goods') }} />
                        <CustomerGoodsContext
                          key={first.customer.id}
                          customerId={first.customer.id}
                          chosen={first.order}
                          onChoose={(o) => { chooseOrder(first.key, o); go('goods') }}
                          onOpenReceiving={setOpenReceivingId}
                          canConfirmWeight={can('receiving:write')}
                        />
                      </>
                    ) : null}
                  </div>
                ) : null}

                {step === 'goods' ? (
                  <div className="flex flex-col gap-4">
                    {!draft.shared ? <AlreadyReceived line={first} /> : null}
                    <Block title={draft.shared ? 'The shared carton' : 'Delivery from the merchant'}>
                      <div className="grid gap-4 sm:grid-cols-2">
                        <div className="sm:col-span-2">
                          {merchantFixed ? (
                            <FormField label="Merchant" hint={`From ${first.order!.merchantOrderNumber}. Choose another order to change it.`}><input className={inputClassName} value={draft.merchantName} readOnly /></FormField>
                          ) : (
                            <>
                              <RemotePicker label="Merchant" required value={draft.merchantId} valueLabel={draft.merchantName} error={errors.merchantId} useOptions={useMerchantPicker} placeholder="Search code, name or phone…" onChange={(id, o) => change({ merchantId: id, merchantName: o?.label ?? '' })} />
                              <button type="button" className="mt-1.5 text-[12.5px] font-semibold text-[var(--color-brand-link)] hover:underline" onClick={() => setAddMerchant(true)}>+ Add new merchant</button>
                            </>
                          )}
                        </div>
                        <FormField label="Cartons" required error={errors.parcels}>
                          <input name="parcels" inputMode="numeric" autoComplete="off" className={inputClassName} value={draft.parcels} onChange={(e) => change({ parcels: e.target.value })} />
                        </FormField>
                        <FormField label="Bag / carton number" hint="Each number can be used once.">
                          <input name="packageBagNumber" autoComplete="off" className={inputClassName} placeholder="BAG-0000" value={draft.packageBagNumber} onChange={(e) => change({ packageBagNumber: e.target.value })} />
                        </FormField>
                        <FormField label="Supplier invoice or document">
                          <input name="externalDocumentNumber" autoComplete="off" className={inputClassName} value={draft.externalDocumentNumber} onChange={(e) => change({ externalDocumentNumber: e.target.value })} />
                        </FormField>
                        <BusinessDateInput label="Received on" required valueIso={draft.receivedAt} onChangeIso={(iso) => change({ receivedAt: iso })} />
                      </div>
                      {errors.receivedAt ? <FieldError text={errors.receivedAt} /> : null}
                    </Block>
                    {lines.map((l, i) => (
                      <Block key={l.key} title={draft.shared ? <LineName line={l} n={i + 1} /> : 'Goods'}>
                        {draft.shared ? <div className="mb-4"><AlreadyReceived line={l} /></div> : null}
                        <div className="grid gap-4 sm:grid-cols-2">
                          <FormField label="Goods type" required error={errors[`${l.key}.goodsTypeId`]}>
                            <select name="goodsTypeId" className={inputClassName} value={l.goodsTypeId} onChange={(e) => changeLine(l.key, { goodsTypeId: e.target.value })}>
                              <option value="" disabled>Select type…</option>
                              {goodsTypes.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
                            </select>
                          </FormField>
                          <div className="flex flex-col gap-3 sm:col-span-2" data-testid="kinds">
                            <div className="grid grid-cols-[minmax(0,1fr)_96px_32px] items-start gap-2">
                              <FormField label="What is it?" required={l.more.length > 0} error={errors[`${l.key}.description`]}>
                                <input name="description" dir="auto" maxLength={200} className={inputClassName} placeholder="For example: jackets" value={l.description} onChange={(e) => changeLine(l.key, { description: e.target.value })} />
                              </FormField>
                              <FormField label="Pieces" required error={errors[`${l.key}.pieces`]}>
                                <input name="pieces" inputMode="numeric" autoComplete="off" className={inputClassName} value={l.pieces} onChange={(e) => changeLine(l.key, { pieces: e.target.value })} />
                              </FormField>
                              <span />
                            </div>
                            {l.more.map((k, n) => (
                              <div key={k.key} className="grid grid-cols-[minmax(0,1fr)_96px_32px] items-start gap-2">
                                <FormField label={`Kind ${n + 2}`} error={errors[`${l.key}.more.${k.key}.name`]}>
                                  <input name="kindName" dir="auto" maxLength={200} className={inputClassName} placeholder="For example: trousers" value={k.name} onChange={(e) => changeKind(l, k.key, { name: e.target.value })} />
                                </FormField>
                                <FormField label="Pieces" error={errors[`${l.key}.more.${k.key}.pieces`]}>
                                  <input name="kindPieces" inputMode="numeric" autoComplete="off" className={inputClassName} value={k.pieces} onChange={(e) => changeKind(l, k.key, { pieces: e.target.value })} />
                                </FormField>
                                <button type="button" aria-label={`Remove kind ${n + 2}`} onClick={() => changeLine(l.key, { more: l.more.filter((x) => x.key !== k.key) })} className="mt-7 rounded-[var(--radius-sm)] p-1.5 text-[var(--color-text-muted)] transition-colors hover:bg-[var(--color-danger-bg)] hover:text-[var(--color-danger-text)]">
                                  <Trash2 className="size-4" aria-hidden />
                                </button>
                              </div>
                            ))}
                            <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                              {l.more.length < 20 ? <button type="button" onClick={() => changeLine(l.key, { more: [...l.more, emptyKind()] })} className="text-[12.5px] font-semibold text-[var(--color-brand-link)] hover:underline">+ Add another kind (weighed together)</button> : null}
                              {l.more.length ? <span className="text-[12.5px] text-[var(--color-text-secondary)]" data-testid="kinds-total">Total: <b>{linePieces(l)} pieces</b>, one weight for all.</span> : null}
                            </div>
                          </div>
                          {draft.shared ? (
                            <div className="sm:col-span-2">
                              {l.order?.type === 'MERCHANT_ORDER'
                                ? <p className="text-[12.5px] text-[var(--color-text-muted)]">Merchant: <b>{l.order.merchant?.name}</b>, from {l.order.merchantOrderNumber}.</p>
                                : <RemotePicker label="Merchant, if different" value={l.merchantId} valueLabel={l.merchantName} useOptions={useMerchantPicker} clearLabel="Same as the carton" onChange={(id, o) => changeLine(l.key, { merchantId: id, merchantName: o?.label ?? '' })} />}
                            </div>
                          ) : null}
                        </div>
                      </Block>
                    ))}
                    <FormField label="Notes">
                      <textarea name="notes" dir="auto" rows={2} className={textareaClassName} value={draft.notes} onChange={(e) => change({ notes: e.target.value })} />
                    </FormField>
                  </div>
                ) : null}

                {step === 'weight' ? (
                  <div className="flex flex-col gap-4">
                    {lines.map((l, i) => (
                      <Block key={l.key} title={draft.shared ? <LineName line={l} n={i + 1} /> : undefined} hint={draft.shared ? 'Only this customer’s part. Each customer pays for their own goods and weight.' : undefined}>
                        <div className="mb-4 empty:hidden"><AlreadyReceived line={l} /></div>
                        {l.more.length ? <p className="mb-4 text-[13px]" data-testid="weighed-together">Put everything on the scale together: <b>{linePieces(l)} pieces</b> ({lineDescription(l)}).</p> : null}
                        <div className="grid gap-5 sm:grid-cols-2">
                          <div>
                            <FormField label="Weight (kg)" required={!l.weighLater} error={errors[`${l.key}.weightKg`]}>
                              <input name="weightKg" inputMode="decimal" autoComplete="off" placeholder={l.weighLater ? 'Weigh later' : 'e.g. 12.5'} disabled={l.weighLater} className={cn(inputClassName, 'rg-big')} value={l.weighLater ? '' : l.weightKg} onChange={(e) => changeLine(l.key, { weightKg: e.target.value })} />
                            </FormField>
                            <label className="rg-check"><input type="checkbox" checked={l.weighLater} onChange={(e) => changeLine(l.key, { weighLater: e.target.checked })} />Weigh later</label>
                          </div>
                          <div>
                            <FormField label="Goods value ($)" required={!l.noValue} error={errors[`${l.key}.value`]}>
                              <input name="goodsInvoiceValue" inputMode="decimal" autoComplete="off" placeholder={l.noValue ? 'No goods value' : 'e.g. 250'} disabled={l.noValue} className={cn(inputClassName, 'rg-big')} value={l.noValue ? '' : l.value} onChange={(e) => changeLine(l.key, { value: e.target.value })} />
                            </FormField>
                            <label className="rg-check"><input type="checkbox" checked={l.noValue} onChange={(e) => changeLine(l.key, { noValue: e.target.checked, value: '' })} />No goods value</label>
                          </div>
                        </div>
                      </Block>
                    ))}
                    {!draft.shared && !first.noValue ? (
                      <Block title="Payment to the merchant" hint="For information only. Finance records the customer’s payments.">
                        <div className="grid gap-4 sm:grid-cols-2">
                          <FormField label="Agreed payment">
                            <select name="goodsPaymentArrangement" className={inputClassName} value={draft.arrangement} onChange={(e) => change({ arrangement: e.target.value as ReceivingDraft['arrangement'] })}>
                              <option value="FULL_PAYMENT">Full payment</option>
                              <option value="DEPOSIT_PARTIAL">Part payment</option>
                              <option value="CREDIT_DEBT">Pay later (on account)</option>
                            </select>
                          </FormField>
                          <FormField label="Already paid to the merchant ($)" error={errors.amountPaid}>
                            <input name="goodsAmountPaid" inputMode="decimal" autoComplete="off" placeholder="0" className={inputClassName} value={draft.amountPaid} onChange={(e) => change({ amountPaid: e.target.value })} />
                          </FormField>
                        </div>
                      </Block>
                    ) : null}
                    <p className="text-[12.5px] text-[var(--color-text-muted)]">If the merchant raises the price later, open the saved goods and add the extra cost there. Only that customer is charged.</p>
                  </div>
                ) : null}

                {step === 'review' ? (
                  <div className="flex flex-col gap-4">
                    {duplicate ? (
                      <div role="alert" data-testid="duplicate-warning" className="field-error-in rounded-[var(--radius-lg)] border border-[var(--color-warning-border)] bg-[var(--color-warning-bg)] p-4">
                        <p className="text-[14px] font-bold text-[var(--color-warning-text)]">These goods may already be saved</p>
                        <p className="mt-1 text-[13px]">{duplicate.text}</p>
                        <div className="mt-3 flex flex-wrap gap-2">
                          <Button variant="secondary" onClick={() => go('goods')}>Check the goods</Button>
                          <Button variant="secondary" disabled={pending} onClick={() => void save({ confirmed: true, another: duplicate.another })}>It is another delivery, save it</Button>
                        </div>
                      </div>
                    ) : null}
                    {saveError ? <div className="rounded-[var(--radius-md)] border border-[var(--color-danger-border)] bg-[var(--color-danger-bg)] px-4 py-3"><FieldError text={saveError} /></div> : null}
                    <ReviewStep draft={draft} parcelNumbers={parcelNumbers} goodsTypeName={(id) => goodsTypes.find((g) => g.id === id)?.name ?? ''} onStep={go} />
                  </div>
                ) : null}
              </div>
            </form>
          </div>
          <SummaryPanel draft={draft} />
        </div>
      </RightDrawer>
      <AddMerchantDrawer open={addMerchant} onClose={() => setAddMerchant(false)} onSuccess={(m) => change({ merchantId: m.id, merchantName: `${m.code} · ${m.name}` })} />
      <ReceivingDetailDrawer receivingId={openReceivingId} onClose={() => { setOpenReceivingId(null); void context.refetch() }} />
    </>
  )
}
