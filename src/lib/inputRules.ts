/**
 * The same input rules as the server (server/src/utils/inputRules.ts). A test runs both on the same inputs.
 * Each function returns an error message in plain words, or null when the value is fine.
 */

const PHONE_SHAPE = /^\+?[0-9 ()./-]+$/
const EMAIL_SHAPE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/
const CALENDAR_DATE = /^\d{4}-\d{2}-\d{2}$/
// eslint-disable-next-line no-control-regex
const CONTROL_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/

export const MAX_NAME = 120
export const MAX_NOTE = 500
export const MAX_ADDRESS = 300
export const EARLIEST_BUSINESS_DATE = '2020-01-01'

/** A required name or title: 1 to `max` characters, no control characters. */
export function nameError(raw: string | null | undefined, label = 'The name', max = MAX_NAME): string | null {
  const text = (raw ?? '').trim()
  if (!text) return `${label} is required.`
  if (CONTROL_CHARS.test(text)) return `${label} contains characters that are not allowed.`
  if (text.length > max) return `${label} is too long (${max} characters at most).`
  return null
}

/** Optional text with a length limit. */
export function textError(raw: string | null | undefined, label: string, max = MAX_NOTE): string | null {
  const text = (raw ?? '').trim()
  if (!text) return null
  if (CONTROL_CHARS.test(text)) return `${label} contains characters that are not allowed.`
  if (text.length > max) return `${label} is too long (${max} characters at most).`
  return null
}

/** Digits with an optional leading +, spaces, brackets, dots, dashes or slashes; 6 to 15 digits. */
export function phoneError(raw: string | null | undefined, required = true): string | null {
  const text = (raw ?? '').trim()
  if (!text) return required ? 'Enter a phone number.' : null
  if (!PHONE_SHAPE.test(text)) return 'Enter a phone number with digits only (it may start with + and may have spaces or dashes).'
  const digits = text.replace(/\D/g, '')
  if (digits.length < 6 || digits.length > 15) return 'A phone number has 6 to 15 digits.'
  if (text.length > 30) return 'This phone number is too long.'
  return null
}

export function emailError(raw: string | null | undefined): string | null {
  const text = (raw ?? '').trim().toLowerCase()
  if (text.length > 254 || !EMAIL_SHAPE.test(text)) return 'Enter a valid email address.'
  return null
}

/** A real calendar day written YYYY-MM-DD, not before 2020 and not more than `maxFutureDays` ahead of `today` (YYYY-MM-DD). */
export function dateError(raw: string | null | undefined, today: string, maxFutureDays = 0, label = 'The date'): string | null {
  const text = (raw ?? '').trim()
  if (!CALENDAR_DATE.test(text)) return `${label} must be a date.`
  const parsed = new Date(`${text}T12:00:00.000Z`)
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== text) return `${label} is not a real date.`
  if (text < EARLIEST_BUSINESS_DATE) return `${label} cannot be before ${EARLIEST_BUSINESS_DATE}.`
  const latest = new Date(`${today}T12:00:00.000Z`)
  latest.setUTCDate(latest.getUTCDate() + maxFutureDays)
  if (text > latest.toISOString().slice(0, 10)) return `${label} cannot be in the future.`
  return null
}

/** The first problem in a list of checks, or null. */
export function firstError(...results: Array<string | null>): string | null {
  return results.find((r) => r) ?? null
}
