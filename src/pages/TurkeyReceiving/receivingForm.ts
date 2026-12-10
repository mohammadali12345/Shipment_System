import type { CreateReceivingInput } from '../../api/receivings'
import type { CustomerPick } from '../../components/customers/CustomerCombobox'
import type { MerchantOrderStage } from '../../api/customers'
import { todayIsoDateLocal } from '../../lib/businessDates'
import { goodsValueInput, parseWeightInput, weightInputError } from '../../lib/weightInput'

/** The order (or the merchant's goods inside an order) that received goods belong to. `NONE` is chosen on purpose. */
export interface OrderChoice {
  type: 'MERCHANT_ORDER' | 'ORDER' | 'NONE'
  /** Merchant order id or customer order id ('' for NONE). */
  id: string
  orderNumber: string
  merchantOrderNumber?: string
  description?: string | null
  stage?: MerchantOrderStage
  merchant?: { id: string; code: string; name: string }
  /** What was already received for it when it was chosen. */
  received?: { receivings: number; pieces: number; weightKg: string | null }
}

/** One customer's goods. A normal receiving has one line; a shared carton has one per customer. */
export interface ReceivingLineDraft {
  key: string
  customer: CustomerPick | null
  order: OrderChoice | null
  /** Shared carton only: the merchant of this line when it is not the carton's merchant. */
  merchantId: string
  merchantName: string
  goodsTypeId: string
  description: string
  pieces: string
  weightKg: string
  /** The weight is left out on purpose: the goods are saved as "Weight missing". */
  weighLater: boolean
  value: string
  noValue: boolean
}

export interface ReceivingDraft {
  shared: boolean
  lines: ReceivingLineDraft[]
  merchantId: string
  merchantName: string
  parcels: string
  packageBagNumber: string
  externalDocumentNumber: string
  receivedAt: string
  notes: string
  arrangement: 'FULL_PAYMENT' | 'DEPOSIT_PARTIAL' | 'CREDIT_DEBT'
  amountPaid: string
  /** The last save attempt. The same content sent again keeps its id, so the server never records it twice. */
  attempt: { id: string; content: string } | null
}

export const STEPS = ['customer', 'order', 'goods', 'weight', 'review'] as const
export type Step = (typeof STEPS)[number]
export type Errors = Record<string, string>

export const emptyLine = (): ReceivingLineDraft => ({
  key: crypto.randomUUID(), customer: null, order: null, merchantId: '', merchantName: '', goodsTypeId: '', description: '',
  pieces: '', weightKg: '', weighLater: false, value: '', noValue: false,
})

export const emptyDraft = (): ReceivingDraft => ({
  shared: false, lines: [emptyLine()], merchantId: '', merchantName: '', parcels: '', packageBagNumber: '', externalDocumentNumber: '',
  receivedAt: todayIsoDateLocal(), notes: '', arrangement: 'FULL_PAYMENT', amountPaid: '', attempt: null,
})

/** The lines that count: switching a shared carton back to one customer keeps the others, but does not save them. */
export const activeLines = (d: ReceivingDraft) => (d.shared ? d.lines : d.lines.slice(0, 1))

/** Nothing typed yet: such a form is not kept as a draft. */
export const isBlank = (d: ReceivingDraft) =>
  !d.merchantId && !d.parcels && !d.packageBagNumber && !d.externalDocumentNumber && !d.notes
  && d.lines.every((l) => !l.customer && !l.goodsTypeId && !l.description && !l.pieces && !l.weightKg && !l.value)

/** Same customer, order and merchant, new goods: for the next carton of the same delivery. */
export const nextCarton = (d: ReceivingDraft): ReceivingDraft => ({
  ...emptyDraft(), shared: d.shared, merchantId: d.merchantId, merchantName: d.merchantName, receivedAt: d.receivedAt, arrangement: d.arrangement,
  externalDocumentNumber: d.externalDocumentNumber,
  lines: activeLines(d).map((l) => ({ ...emptyLine(), customer: l.customer, order: l.order, merchantId: l.merchantId, merchantName: l.merchantName, goodsTypeId: l.goodsTypeId })),
})

const wholeNumber = (text: string) => /^\d+$/.test(text.trim()) && Number(text) >= 1

/** What is missing on one step, by field (`<line key>.<field>` for a line). Empty = the step is complete. */
export function stepErrors(d: ReceivingDraft, step: Step): Errors {
  const e: Errors = {}
  const lines = activeLines(d)
  if (step === 'customer') {
    for (const l of lines) if (!l.customer) e[`${l.key}.customer`] = 'Choose the customer.'
    if (d.shared && lines.length < 2) e.lines = 'A shared carton needs at least two lines.'
  }
  if (step === 'order') {
    const orderOf = new Map<string, string>()
    for (const l of lines) {
      if (!l.order) { e[`${l.key}.order`] = 'Choose the order, or “Goods without an order”.'; continue }
      const before = l.customer ? orderOf.get(l.customer.id) : undefined
      if (before !== undefined && before !== l.order.orderNumber) e[`${l.key}.order`] = 'Both lines of this customer must use the same order. Record the other order’s goods separately.'
      if (l.customer && before === undefined) orderOf.set(l.customer.id, l.order.orderNumber)
    }
  }
  if (step === 'goods') {
    if (!d.merchantId) e.merchantId = 'Choose the merchant who sent the goods.'
    if (!wholeNumber(d.parcels)) e.parcels = 'Enter how many cartons (1 or more).'
    if (!d.receivedAt) e.receivedAt = 'Enter the date the goods were received.'
    for (const l of lines) {
      if (!l.goodsTypeId) e[`${l.key}.goodsTypeId`] = 'Choose the goods type.'
      if (!wholeNumber(l.pieces)) e[`${l.key}.pieces`] = 'Enter how many pieces (1 or more).'
    }
  }
  if (step === 'weight') {
    for (const l of lines) {
      const w = l.weighLater ? null : weightInputError(l.weightKg)
      if (w) e[`${l.key}.weightKg`] = l.weightKg.trim() ? w : 'Enter the weight, or tick “Weigh later”.'
      const v = goodsValueInput(l.value, l.noValue)
      if (v.error) e[`${l.key}.value`] = v.error
    }
    if (!d.shared && d.amountPaid.trim() && goodsValueInput(d.amountPaid, false).error && Number(d.amountPaid) !== 0) e.amountPaid = 'Enter an amount like 250 or 250.50.'
  }
  return e
}

/** The first step that still needs something; `review` when everything is filled in. */
export const firstOpenStep = (d: ReceivingDraft): Step => STEPS.find((s) => Object.keys(stepErrors(d, s)).length > 0) ?? 'review'

/** Weight of the whole carton, or null while any part is not weighed. */
export function totalWeight(d: ReceivingDraft): string | null {
  const parts = activeLines(d).map((l) => (l.weighLater ? null : parseWeightInput(l.weightKg)))
  if (parts.some((p) => p == null)) return null
  // Whole grams, so 0.1 + 0.2 stays 0.3.
  return (parts.reduce((t, p) => t + Math.round(Number(p) * 1000), 0) / 1000).toFixed(3)
}

const orderIds = (o: OrderChoice | null) => ({
  merchantOrderId: o?.type === 'MERCHANT_ORDER' ? o.id : null,
  customerOrderId: o?.type === 'ORDER' ? o.id : null,
})

/** The request for a complete form. */
export function buildReceivingInput(d: ReceivingDraft, currencyId: string): CreateReceivingInput {
  const lines = activeLines(d)
  const first = lines[0]
  const value = (l: ReceivingLineDraft) => (l.noValue ? undefined : goodsValueInput(l.value, false).value)
  const paid = d.shared || first.noValue || !d.amountPaid.trim() ? 0 : Number(goodsValueInput(d.amountPaid, false).value ?? 0)
  const total = Number(value(first) ?? 0)
  return {
    customerId: first.customer!.id,
    merchantId: d.merchantId,
    goodsTypeId: first.goodsTypeId,
    description: [...new Set(lines.map((l) => l.description.trim()).filter(Boolean))].join(' · ') || 'Goods received',
    parcels: Number(d.parcels),
    pieces: lines.reduce((t, l) => t + Number(l.pieces), 0),
    weightKg: totalWeight(d) ?? undefined,
    goodsInvoiceValue: d.shared ? undefined : value(first),
    noGoodsValue: lines.every((l) => l.noValue) || undefined,
    goodsCurrencyId: currencyId,
    goodsPaymentStatus: d.shared ? 'UNCONFIRMED' : paid > 0 ? (paid >= total ? 'PAID' : 'PARTIAL') : d.arrangement === 'CREDIT_DEBT' ? 'UNPAID' : 'UNCONFIRMED',
    goodsPaymentArrangement: d.arrangement,
    goodsAmountPaid: paid.toFixed(2),
    externalDocumentNumber: d.externalDocumentNumber.trim() || undefined,
    packageBagNumber: d.packageBagNumber.trim() || undefined,
    receivedAt: `${d.receivedAt}T12:00:00.000Z`,
    notes: d.notes.trim() || undefined,
    ...(d.shared ? { merchantOrderId: null, customerOrderId: null } : orderIds(first.order)),
    lines: d.shared
      ? lines.map((l) => ({
          customerId: l.customer!.id, merchantId: l.merchantId || null, goodsTypeId: l.goodsTypeId, description: l.description.trim() || undefined,
          pieces: Number(l.pieces), weightKg: l.weighLater ? undefined : parseWeightInput(l.weightKg) ?? undefined,
          goodsInvoiceValue: value(l), noGoodsValue: l.noValue || undefined, goodsCurrencyId: currencyId, ...orderIds(l.order),
        }))
      : undefined,
  }
}
