import { z } from 'zod'
import { Decimal, d } from './decimal.js'
import { AppError } from './errors.js'
import { parseMoneyInput } from './moneyString.js'

/**
 * Shared input rules. The same rules are used by every route and mirrored on the screens, so a value is accepted or
 * refused the same way everywhere. Nothing is ever rounded or guessed: a value that does not fit is refused.
 */

/** Typing-mistake guard for one weight (1,000 tonnes), not a business limit. */
export const MAX_WEIGHT_KG = '1000000'

const WEIGHT_PLAIN = /^\d+(\.\d{1,3})?$/
const WEIGHT_THOUSANDS = /^\d{1,3}(,\d{3})+(\.\d{1,3})?$/

/**
 * A weight in kg: "8", "0.01", "12.345", "1,250.5". Up to 3 decimals are kept exactly (the system stores 3).
 * More than 3 decimals, zero, negative and non-numbers are refused (never rounded).
 */
export function parseWeightInput(raw: string): string {
  const text = raw.trim()
  if (!text) throw new AppError('INVALID_WEIGHT', 'Weight is required.', 422)
  if (!WEIGHT_PLAIN.test(text) && !WEIGHT_THOUSANDS.test(text)) {
    throw new AppError('INVALID_WEIGHT', 'Weight must be a number in kg with up to 3 decimals (e.g. 8, 0.01 or 12.345).', 422)
  }
  const value = d(text.replace(/,/g, ''))
  if (value.lte(0)) throw new AppError('INVALID_WEIGHT', 'Weight must be greater than zero.', 422)
  if (value.gt(MAX_WEIGHT_KG)) throw new AppError('WEIGHT_TOO_LARGE', 'This weight is larger than the system accepts. Check for a typing mistake.', 422)
  return value.toFixed(3)
}

/**
 * The goods value rule (decision D-7): above zero, OR exactly zero only when "No goods value" was chosen on purpose.
 * Negative values are always refused. Returns the clean value (2 decimals).
 */
export function resolveGoodsValue(input: { value: string | undefined | null; noGoodsValue: boolean }): string {
  const raw = (input.value ?? '').trim()
  if (input.noGoodsValue) {
    if (raw !== '' ) {
      const parsed = parseMoneyInput(raw, { allowZero: true })
      if (!d(parsed).eq(0)) {
        throw new AppError('NO_GOODS_VALUE_CONFLICT', 'You chose "No goods value" but also entered a value. Clear the value or untick "No goods value".', 422)
      }
    }
    return '0.00'
  }
  if (raw === '') throw new AppError('GOODS_VALUE_REQUIRED', 'Enter the goods value, or choose "No goods value" if there is none.', 422)
  if (/^-/.test(raw)) throw new AppError('NEGATIVE_GOODS_VALUE', 'The goods value cannot be negative.', 422)
  const parsed = parseMoneyInput(raw, { allowZero: true })
  if (d(parsed).eq(0)) {
    throw new AppError('GOODS_VALUE_REQUIRED', 'The goods value is 0. If there really is none, choose "No goods value"; otherwise enter the value.', 422)
  }
  return parsed
}

/**
 * Like parseWeightInput but returns null when empty — for partial (INCOMPLETE) receivings
 * where the weight has not been measured yet.
 */
export function parseWeightInputOptional(raw: string | null | undefined): string | null {
  if (raw == null || raw.trim() === '') return null
  return parseWeightInput(raw)
}

/** Zod: a weight in kg, normalized to 3 decimals. */
export function zWeightKg() {
  return z.string().transform((val, ctx) => {
    try {
      return parseWeightInput(val)
    } catch (err) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: err instanceof AppError ? err.message : 'Invalid weight.' })
      return z.NEVER
    }
  })
}

/** Zod: an amount that may be zero (the goods value rules decide whether zero is allowed). */
export function zMoneyAllowZero() {
  return z.string().transform((val, ctx) => {
    try {
      return parseMoneyInput(val, { allowZero: true })
    } catch (err) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: err instanceof AppError ? err.message : 'Invalid amount.' })
      return z.NEVER
    }
  })
}

export type { Decimal }
