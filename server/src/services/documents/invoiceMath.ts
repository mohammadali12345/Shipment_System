import { Decimal, d, money } from '../../utils/decimal.js'

/**
 * Display-only helpers for customer invoices. Nothing here touches the ledger.
 */

export interface AllocationItem {
  key: string
  /** Oldest first. Anything sortable: an ISO date string works. */
  order: string
  owed: Decimal
}

/**
 * Spreads a pool of money over items, oldest first, never giving an item more than it owes.
 * This is an ESTIMATE for display. The customer's account statement is the exact record.
 */
export function allocateOldestFirst(items: AllocationItem[], pool: Decimal): { byKey: Map<string, Decimal>; unallocated: Decimal } {
  const sorted = [...items].sort((a, b) => (a.order < b.order ? -1 : a.order > b.order ? 1 : a.key < b.key ? -1 : 1))
  let left = money(pool.lt(0) ? 0 : pool)
  const byKey = new Map<string, Decimal>()
  for (const item of sorted) {
    const owed = item.owed.lt(0) ? money(0) : money(item.owed)
    const take = left.lt(owed) ? left : owed
    byKey.set(item.key, take)
    left = money(left.minus(take))
  }
  return { byKey, unallocated: left }
}

/**
 * Weight shown on an invoice. One decimal when that is exact (8.0, 8.5); two or three decimals when the weight
 * really has them (8.46, 8.457), so the weight shown is the weight that was billed. Never rounded.
 */
export function formatInvoiceWeight(value: Decimal.Value): string {
  const fixed = d(value).toFixed(3, Decimal.ROUND_HALF_UP)
  const trimmed = fixed.replace(/0+$/, '')
  const [whole, frac = ''] = trimmed.split('.')
  return `${whole}.${frac.padEnd(1, '0')}`
}

/** Rate per kg: at least two decimals, no needless trailing zeros (6.00, 6.25, 6.125). */
export function formatInvoiceRate(value: Decimal.Value): string {
  const fixed = d(value).toFixed(4, Decimal.ROUND_HALF_UP)
  const trimmed = fixed.replace(/0+$/, '')
  const [whole, frac = ''] = trimmed.split('.')
  return `${whole}.${frac.padEnd(2, '0')}`
}

/** 1234.5 -> "1,234.50" */
export function formatInvoiceAmount(value: Decimal.Value): string {
  const fixed = money(value).toFixed(2)
  const [whole, frac] = fixed.split('.')
  const negative = whole.startsWith('-')
  const digits = negative ? whole.slice(1) : whole
  return `${negative ? '-' : ''}${digits.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}.${frac}`
}
