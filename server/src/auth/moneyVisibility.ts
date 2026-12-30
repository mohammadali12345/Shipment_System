import type { Permission } from './permissions.js'

/**
 * Depot and Lebanon staff work with goods and with the amount to collect at the door. They never see what the goods
 * cost, merchant money, commission, customer credit limits or company profit (owner, 10 Dec 2026). Turkey receiving
 * staff record goods values, so they keep them; Finance, Owner and Admin see everything.
 */
export const goodsMoneyHidden = (permissions: readonly Permission[]) =>
  !permissions.includes('finance:sensitive') && !permissions.includes('receiving:read')

const HIDDEN_VALUES = new Set(['goodsValue', 'goodsInvoiceValue', 'goodsAmountPaid', 'goodsFundedAmount', 'goodsCommissionRate', 'goodsCommissionAmount', 'goodsTransferFeeRate', 'goodsTransferFeeAmount', 'creditLimit'])
const HIDDEN_LISTS = new Set(['revenueByCurrency', 'profitByCurrency'])

/** Removes the hidden figures anywhere in an answer, so a new screen or endpoint cannot leak them by accident. */
export function hideGoodsMoney<T>(value: T): T {
  if (Array.isArray(value)) return value.map(hideGoodsMoney) as T
  if (!value || typeof value !== 'object' || Object.getPrototypeOf(value) !== Object.prototype) return value
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(value)) out[k] = HIDDEN_VALUES.has(k) ? null : HIDDEN_LISTS.has(k) ? [] : hideGoodsMoney(v)
  return out as T
}
