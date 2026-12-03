import type { CustomerStatus, PaymentRule } from '../../api/types'

/** Simple customer master record — matches Excel / operations workflow. */
export type CustomerPaymentTerms = '' | 'PREPAID' | 'CREDIT' | 'SPECIAL_AGREEMENT'
export type CustomerGoodsArrangement = '' | 'FULL_PAYMENT' | 'DEPOSIT_PARTIAL' | 'CREDIT_DEBT'

export interface CustomerFormValues {
  /** Admin only. A number for the customer code, e.g. 200. Empty = automatic. */
  codeNumber: string
  name: string
  phone: string
  address: string
  areaId: string
  paymentTerms: CustomerPaymentTerms
  goodsPaymentArrangement: CustomerGoodsArrangement
  airShippingRatePerKg: string
  seaShippingRatePerKg: string
  landShippingRatePerKg: string
  notes: string
  paymentRule: PaymentRule
  creditLimit: string
  status: CustomerStatus
  statusReason: string
}

export const PAYMENT_RULE_OPTIONS: Array<{ value: PaymentRule; label: string; hint: string }> = [
  { value: 'PAY_ON_DELIVERY', label: 'Pays when the goods are delivered', hint: 'Normal customer. The driver collects on delivery.' },
  { value: 'PAY_BEFORE_RELEASE', label: 'Must pay before the goods are released', hint: 'No driver can be assigned until the shipping is paid.' },
  { value: 'PAY_LATER', label: 'Trusted — can pay later', hint: 'Goods are released without payment. The balance stays open.' },
  { value: 'PARTIAL_ALLOWED', label: 'Can pay part now and the rest later', hint: 'Goods are released. Part payments are fine.' },
]

export const CUSTOMER_STATUS_OPTIONS: Array<{ value: CustomerStatus; label: string; hint: string }> = [
  { value: 'ACTIVE', label: 'Active', hint: 'Normal.' },
  { value: 'ON_HOLD', label: 'On Hold', hint: 'New shipments and releasing goods need a manager to approve.' },
  { value: 'BLOCKED', label: 'Blocked', hint: 'Same as On Hold, for customers we should not work with.' },
]

export function customerStatusLabel(value: string | null | undefined): string {
  if (value === 'ON_HOLD') return 'On Hold'
  if (value === 'BLOCKED') return 'Blocked'
  if (value === 'INACTIVE') return 'Inactive'
  return 'Active'
}

export function paymentRuleLabel(value: string | null | undefined): string {
  return PAYMENT_RULE_OPTIONS.find((o) => o.value === value)?.label ?? 'Pays when the goods are delivered'
}

export const PAYMENT_TERM_OPTIONS: Array<{ value: CustomerPaymentTerms; label: string }> = [
  { value: '', label: '— Not set —' },
  { value: 'PREPAID', label: 'Prepaid' },
  { value: 'CREDIT', label: 'Credit' },
  { value: 'SPECIAL_AGREEMENT', label: 'Special Agreement' },
]

export const GOODS_ARRANGEMENT_OPTIONS: Array<{ value: CustomerGoodsArrangement; label: string }> = [
  { value: '', label: '— Not set —' },
  { value: 'FULL_PAYMENT', label: 'Full payment' },
  { value: 'DEPOSIT_PARTIAL', label: 'Deposit / partial' },
  { value: 'CREDIT_DEBT', label: 'Credit / debt' },
]

export function paymentTermsLabel(value: string | null | undefined): string {
  const found = PAYMENT_TERM_OPTIONS.find((o) => o.value === value)
  return found?.label ?? value ?? '—'
}

export function emptyCustomerForm(): CustomerFormValues {
  return {
    codeNumber: '',
    name: '',
    phone: '',
    address: '',
    areaId: '',
    paymentTerms: '',
    goodsPaymentArrangement: '',
    airShippingRatePerKg: '',
    seaShippingRatePerKg: '',
    landShippingRatePerKg: '',
    notes: '',
    paymentRule: 'PAY_ON_DELIVERY',
    creditLimit: '',
    status: 'ACTIVE',
    statusReason: '',
  }
}

export function goodsArrangementLabel(value: string | null | undefined): string {
  const found = GOODS_ARRANGEMENT_OPTIONS.find((o) => o.value === value)
  return found?.label ?? value ?? '—'
}

export function customerFormToCreateInput(form: CustomerFormValues) {
  const chosen = Number.parseInt(form.codeNumber.trim(), 10)
  return {
    codeNumber: Number.isInteger(chosen) && chosen > 0 ? chosen : undefined,
    name: form.name.trim(),
    phone: form.phone.trim(),
    address: form.address.trim() || undefined,
    areaId: form.areaId || undefined,
    paymentTerms: form.paymentTerms || undefined,
    goodsPaymentArrangement: form.goodsPaymentArrangement || undefined,
    airShippingRatePerKg: form.airShippingRatePerKg.trim() || undefined,
    seaShippingRatePerKg: form.seaShippingRatePerKg.trim() || undefined,
    landShippingRatePerKg: form.landShippingRatePerKg.trim() || undefined,
    notes: form.notes.trim() || undefined,
    paymentRule: form.paymentRule || undefined,
    creditLimit: form.creditLimit.trim() || undefined,
  }
}
