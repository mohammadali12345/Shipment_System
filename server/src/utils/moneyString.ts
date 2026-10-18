import { money } from './decimal.js'
import { AppError } from './errors.js'

/**
 * Largest single amount the system accepts. This is a typing-mistake guard (an extra zero or a pasted
 * number), not a business limit: real approval limits are set by the Admin (see limits.ts).
 */
export const MAX_SINGLE_AMOUNT = '1000000000.00'

const PLAIN = /^\d+(\.\d{1,2})?$/
const WITH_THOUSANDS = /^\d{1,3}(,\d{3})+(\.\d{1,2})?$/

/**
 * Turns what a person typed into a clean amount with exactly 2 decimals.
 * Accepts "200", "50.5", "1,250.75". Refuses (never rounds or guesses) anything else: more than 2 decimals,
 * "1,5", spaces inside the number, signs, letters, zero (unless `allowZero`), negative and absurdly large values.
 */
export function parseMoneyInput(raw: string, options: { allowZero?: boolean } = {}): string {
  const text = raw.trim()
  if (!text) throw new AppError('INVALID_AMOUNT', 'Amount is required.', 422)
  if (!PLAIN.test(text) && !WITH_THOUSANDS.test(text)) {
    throw new AppError('INVALID_AMOUNT', 'Amount must be a number with up to 2 decimal places (e.g. 200, 50.50 or 1,250.75).', 422)
  }
  const normalized = money(text.replace(/,/g, ''))
  if (normalized.lte(0) && !(options.allowZero && normalized.eq(0))) {
    throw new AppError('INVALID_AMOUNT', 'Amount must be greater than zero.', 422)
  }
  if (normalized.gt(MAX_SINGLE_AMOUNT)) {
    throw new AppError('AMOUNT_TOO_LARGE', 'This amount is larger than the system accepts in one entry. Check for a typing mistake.', 422)
  }
  return normalized.toFixed(2)
}

export function normalizeMoneyString(raw: string): string {
  return parseMoneyInput(raw)
}
