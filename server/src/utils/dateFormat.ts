/**
 * Dates shown to people are always DD/MM/YYYY.
 * - Date-only values (loads, expense dates) are stored as midnight/noon UTC, so read them in UTC.
 * - Timestamps are shown in the business time zone, not the server's.
 */
const BUSINESS_TIME_ZONE = 'Asia/Beirut'

function toDate(value: Date | string | null | undefined): Date | null {
  if (!value) return null
  const d = value instanceof Date ? value : new Date(value)
  return Number.isNaN(d.getTime()) ? null : d
}

export function formatDateDMY(value: Date | string | null | undefined, empty = '—'): string {
  const d = toDate(value)
  if (!d) return empty
  const dd = String(d.getUTCDate()).padStart(2, '0')
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0')
  return `${dd}/${mm}/${d.getUTCFullYear()}`
}

export function formatDateTimeDMY(value: Date | string | null | undefined, empty = '—'): string {
  const d = toDate(value)
  if (!d) return empty
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: BUSINESS_TIME_ZONE,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(d)
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? ''
  return `${get('day')}/${get('month')}/${get('year')} ${get('hour')}:${get('minute')}`
}
