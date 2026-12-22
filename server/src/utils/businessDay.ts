import { AppError } from './errors.js'

/**
 * The company's business day: one calendar day in Asia/Beirut for every cashbox (owner decision X2a, 27 Nov 2026).
 */
export const BUSINESS_TIME_ZONE = 'Asia/Beirut'

const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: BUSINESS_TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' })
const partsFmt = new Intl.DateTimeFormat('en-US', { timeZone: BUSINESS_TIME_ZONE, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' })

/** The business day (YYYY-MM-DD) an instant belongs to. */
export function businessDate(at: Date): string {
  return fmt.format(at)
}

/** Offset of the business time zone from UTC at an instant, in milliseconds. */
function offsetAt(at: Date): number {
  const p = Object.fromEntries(partsFmt.formatToParts(at).map((x) => [x.type, x.value]))
  const asUtc = Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day), Number(p.hour), Number(p.minute), Number(p.second))
  return asUtc - Math.floor(at.getTime() / 1000) * 1000
}

/** First instant of a business day (local midnight), as a UTC Date. */
export function startOfBusinessDay(day: string): Date {
  const [y, m, d] = day.split('-').map(Number)
  const guess = Date.UTC(y, m - 1, d)
  let start = guess - offsetAt(new Date(guess))
  start = guess - offsetAt(new Date(start)) // second pass settles daylight-saving changes
  return new Date(start)
}

/** First instant of the following business day (exclusive end of `day`). */
export function endOfBusinessDay(day: string): Date {
  const [y, m, d] = day.split('-').map(Number)
  const next = new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10)
  return startOfBusinessDay(next)
}


/**
 * Expense dates are calendar days (a DATE column). Report bounds are Beirut-midnight instants (e.g. 30 Nov 22:00Z for
 * 1 Dec), which the database would read as 30 Nov: turn each bound into its business day first (finance review 8 Dec 2026).
 */
export function expenseDayFilter(f: { gte?: Date; lte?: Date } | undefined): { gte?: Date; lte?: Date } | undefined {
  if (!f || (!f.gte && !f.lte)) return undefined
  return {
    ...(f.gte ? { gte: dbDateFromDay(businessDate(f.gte)) } : {}),
    ...(f.lte ? { lte: dbDateFromDay(businessDate(f.lte)) } : {}),
  }
}

/** A `YYYY-MM-DD` business day stored in a DATE column (Prisma gives it back at 00:00 UTC). */
export const dayFromDbDate = (d: Date) => d.toISOString().slice(0, 10)
export const dbDateFromDay = (day: string) => new Date(`${day}T00:00:00.000Z`)

/**
 * A date filter from a query string. A bare day (YYYY-MM-DD) means the whole business day: "from" is its first instant,
 * "to" its last (so the last day is included). A full timestamp is used as given.
 */
export function dayBound(value: string | undefined, edge: 'from' | 'to'): Date | undefined {
  if (!value) return undefined
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return edge === 'from' ? startOfBusinessDay(value) : new Date(endOfBusinessDay(value).getTime() - 1)
  const at = new Date(value)
  if (Number.isNaN(at.getTime())) throw new AppError('INVALID_DATE', `The "${edge}" date is not a valid date.`, 422)
  return at
}
