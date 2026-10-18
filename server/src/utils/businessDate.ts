/** The business runs on Beirut time. Dates shown and compared as "today" must follow it, not the server's clock zone. */
export const BUSINESS_TIME_ZONE = 'Asia/Beirut'

/** Today's date as YYYY-MM-DD in the business time zone. */
export function startOfBusinessDayIso(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: BUSINESS_TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now)
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? ''
  return `${get('year')}-${get('month')}-${get('day')}`
}
