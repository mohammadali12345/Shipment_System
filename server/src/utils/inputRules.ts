import { z } from 'zod'
import { d } from './decimal.js'
import { AppError } from './errors.js'
import { parseMoneyInput } from './moneyString.js'
import { startOfBusinessDayIso } from './businessDate.js'

/**
 * The shared input rules every route uses (text, names, phone, email, dates, money, rates, percents, counts).
 * The screens apply the same rules (src/lib/inputRules.ts) and a test runs both on the same inputs.
 * Nothing is rounded or guessed: a value that does not fit is refused with a clear message.
 */

export const MAX_NAME = 120
export const MAX_NOTE = 500
export const MAX_LONG_TEXT = 2000
export const MAX_ADDRESS = 300
export const MAX_REFERENCE = 100

const CONTROL_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/
const PHONE_SHAPE = /^\+?[0-9 ()./-]+$/
const EMAIL_SHAPE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/
const CALENDAR_DATE = /^\d{4}-\d{2}-\d{2}$/

/** Earliest business date the system accepts (a typing guard, not a business rule). */
export const EARLIEST_BUSINESS_DATE = '2020-01-01'

function issue(ctx: z.RefinementCtx, message: string) {
  ctx.addIssue({ code: z.ZodIssueCode.custom, message })
  return z.NEVER
}

/** Text with leading and trailing spaces removed. Control characters are refused. */
export function zText(options: { min?: number; max?: number; label?: string } = {}) {
  const min = options.min ?? 0
  const max = options.max ?? MAX_NOTE
  const label = options.label ?? 'This text'
  return z.string().transform((value, ctx) => {
    const text = value.trim()
    if (CONTROL_CHARS.test(text)) return issue(ctx, `${label} contains characters that are not allowed.`)
    if (text.length < min) return issue(ctx, min <= 1 ? `${label} is required.` : `${label} must be at least ${min} characters.`)
    if (text.length > max) return issue(ctx, `${label} is too long (${max} characters at most).`)
    return text
  })
}

/** A name (person, company, place): 1 to 120 characters. */
export const zName = (label = 'The name', max = MAX_NAME) => zText({ min: 1, max, label })

/** Optional text: empty string, undefined or null all mean "nothing". */
export function zOptionalText(max = MAX_NOTE, label = 'This text') {
  return z.preprocess((v) => (v == null || (typeof v === 'string' && v.trim() === '') ? undefined : v), zText({ max, label }).optional())
}

/** Phone number: digits with an optional leading +, spaces, brackets, dots, dashes or slashes; 6 to 15 digits. */
export function parsePhone(raw: string): string {
  const text = raw.trim()
  if (!PHONE_SHAPE.test(text)) throw new AppError('INVALID_PHONE', 'Enter a phone number with digits only (it may start with + and may have spaces or dashes).', 422)
  const digits = text.replace(/\D/g, '')
  if (digits.length < 6 || digits.length > 15) throw new AppError('INVALID_PHONE', 'A phone number has 6 to 15 digits.', 422)
  if (text.length > 30) throw new AppError('INVALID_PHONE', 'This phone number is too long.', 422)
  return text
}

export function zPhone() {
  return z.string().transform((value, ctx) => {
    try {
      return parsePhone(value)
    } catch (err) {
      return issue(ctx, err instanceof AppError ? err.message : 'Invalid phone number.')
    }
  })
}

export function zOptionalPhone() {
  return z.preprocess((v) => (v == null || (typeof v === 'string' && v.trim() === '') ? undefined : v), zPhone().optional())
}

export function parseEmail(raw: string): string {
  const text = raw.trim().toLowerCase()
  if (text.length > 254 || !EMAIL_SHAPE.test(text)) throw new AppError('INVALID_EMAIL', 'Enter a valid email address.', 422)
  return text
}

export function zEmail() {
  return z.string().transform((value, ctx) => {
    try {
      return parseEmail(value)
    } catch (err) {
      return issue(ctx, err instanceof AppError ? err.message : 'Invalid email address.')
    }
  })
}

/** A real calendar day, written YYYY-MM-DD (31 February is refused), inside the allowed window. */
export function parseCalendarDate(raw: string, options: { maxFutureDays?: number; label?: string } = {}): string {
  const label = options.label ?? 'The date'
  const text = raw.trim()
  if (!CALENDAR_DATE.test(text)) throw new AppError('INVALID_DATE', `${label} must be a date written as YYYY-MM-DD.`, 422)
  const parsed = new Date(`${text}T12:00:00.000Z`)
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== text) throw new AppError('INVALID_DATE', `${label} is not a real date.`, 422)
  if (text < EARLIEST_BUSINESS_DATE) throw new AppError('DATE_OUT_OF_RANGE', `${label} cannot be before ${EARLIEST_BUSINESS_DATE}.`, 422)
  const latest = new Date(`${startOfBusinessDayIso()}T12:00:00.000Z`)
  latest.setUTCDate(latest.getUTCDate() + (options.maxFutureDays ?? 0))
  if (text > latest.toISOString().slice(0, 10)) throw new AppError('DATE_OUT_OF_RANGE', `${label} cannot be in the future.`, 422)
  return text
}

/**
 * A date or an ISO date-time from a screen. A date-only value is read as noon so no time zone can move it to another day.
 * Returns a Date. `maxFutureDays` is how far ahead is allowed (0 = not in the future, e.g. a receipt date).
 */
export function zBusinessDate(options: { maxFutureDays?: number; label?: string } = {}) {
  return z.string().transform((value, ctx) => {
    const text = value.trim()
    try {
      if (CALENDAR_DATE.test(text)) return new Date(`${parseCalendarDate(text, options)}T12:00:00.000Z`)
      const parsed = new Date(text)
      if (Number.isNaN(parsed.getTime())) throw new AppError('INVALID_DATE', `${options.label ?? 'The date'} is not a valid date.`, 422)
      parseCalendarDate(parsed.toISOString().slice(0, 10), options)
      return parsed
    } catch (err) {
      return issue(ctx, err instanceof AppError ? err.message : 'Invalid date.')
    }
  })
}

/** An amount that may be zero or must be positive, up to 2 decimals (see moneyString.ts). */
export function zMoney(options: { allowZero?: boolean } = {}) {
  return z.string().transform((value, ctx) => {
    try {
      return parseMoneyInput(value, options)
    } catch (err) {
      return issue(ctx, err instanceof AppError ? err.message : 'Invalid amount.')
    }
  })
}

export const MAX_RATE_PER_KG = '100000'

/**
 * A rate per kg: positive, up to 4 decimals, at most 100,000.
 * NOTE (decision pending, see docs/BILLING_FORMULA.md): billing still rounds the rate to 2 decimals.
 */
export function zRatePerKg() {
  return z.string().transform((value, ctx) => {
    const text = value.trim().replace(/,/g, '')
    if (!/^\d+(\.\d{1,4})?$/.test(text)) return issue(ctx, 'The rate must be a number with up to 4 decimals (e.g. 7.5).')
    const n = d(text)
    if (n.lte(0)) return issue(ctx, 'The rate must be greater than zero.')
    if (n.gt(MAX_RATE_PER_KG)) return issue(ctx, 'This rate is larger than the system accepts. Check for a typing mistake.')
    return n.toFixed(4)
  })
}

/** Percent from 0 to 100 with up to 3 decimals. */
export function zPercent() {
  return z.string().transform((value, ctx) => {
    const text = value.trim()
    if (!/^\d+(\.\d{1,3})?$/.test(text)) return issue(ctx, 'The percent must be a number from 0 to 100 with up to 3 decimals.')
    if (d(text).gt(100)) return issue(ctx, 'The percent cannot be more than 100.')
    return d(text).toString()
  })
}

/** Whole number inside a range (parcels, pieces, days...). */
export function zWholeNumber(options: { min?: number; max: number; label?: string }) {
  const min = options.min ?? 0
  return z.number({ error: `${options.label ?? 'The number'} must be a whole number.` })
    .int(`${options.label ?? 'The number'} must be a whole number.`)
    .min(min, `${options.label ?? 'The number'} cannot be less than ${min}.`)
    .max(options.max, `${options.label ?? 'The number'} cannot be more than ${options.max}.`)
}

export const zId = () => z.string().uuid('This is not a valid record.')

/**
 * A date or ISO date-time that is checked but left as the text the screen sent (so handlers that convert it keep working).
 * Same window and calendar rules as zBusinessDate.
 */
export function zValidDateString(options: { maxFutureDays?: number; label?: string } = {}) {
  return z.string().transform((value, ctx) => {
    const text = value.trim()
    try {
      if (CALENDAR_DATE.test(text)) parseCalendarDate(text, options)
      else {
        const parsed = new Date(text)
        if (Number.isNaN(parsed.getTime())) throw new AppError('INVALID_DATE', `${options.label ?? 'The date'} is not a valid date.`, 422)
        parseCalendarDate(parsed.toISOString().slice(0, 10), options)
      }
      return text
    } catch (err) {
      return issue(ctx, err instanceof AppError ? err.message : 'Invalid date.')
    }
  })
}

/** Empty text from a screen means "not given". */
export const emptyToUndefined = (value: unknown) => (typeof value === 'string' && value.trim() === '' ? undefined : value)
/** Empty text from a screen means "clear it" (for fields that can be set back to nothing). */
export const emptyToNull = (value: unknown) => (typeof value === 'string' && value.trim() === '' ? null : value)

/** Request key that stops the same request being applied twice. */
export const zClientKey = () => z.string().max(128).optional()
