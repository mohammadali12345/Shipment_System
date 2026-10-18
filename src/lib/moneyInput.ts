import { compareDecimalStrings } from './formatters'

/** Same rules as the server: "200", "50.5", "1,250.75". Anything ambiguous is refused, never rounded or guessed. */
const PLAIN = /^\d+(\.\d{1,2})?$/
const WITH_THOUSANDS = /^\d{1,3}(,\d{3})+(\.\d{1,2})?$/
const MAX_SINGLE_AMOUNT = '1000000000.00'

/** Normalize user-entered money to a fixed 2-decimal string, or null when it is not a valid positive amount. */
export function parseMoneyInput(raw: string | null | undefined): string | null {
  if (raw == null) return null
  const text = raw.trim()
  if (!text) return null
  if (!PLAIN.test(text) && !WITH_THOUSANDS.test(text)) return null
  const cleaned = text.replace(/,/g, '')
  const [whole, frac = ''] = cleaned.split('.')
  const normalized = frac.length ? `${whole}.${frac.padEnd(2, '0')}` : `${whole}.00`
  if (compareDecimalStrings(normalized, '0') <= 0) return null
  if (compareDecimalStrings(normalized, MAX_SINGLE_AMOUNT) > 0) return null
  return normalized
}

export function moneyInputError(raw: string | null | undefined): string | null {
  if (!raw?.trim()) return 'Enter an amount.'
  if (parseMoneyInput(raw) === null) return 'Use a valid amount, up to 2 decimals (e.g. 200, 50.50 or 1,250.75).'
  return null
}
