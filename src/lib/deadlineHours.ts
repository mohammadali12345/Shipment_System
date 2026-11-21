/**
 * Hours left until a date-only deadline (e.g. a Customer Order's expected completion date), counting the deadline
 * day as due at its end (23:59:59 local time). Negative when overdue. Display only: the stored deadline never changes.
 */
export function hoursUntilDeadline(deadline: string, now: Date = new Date()): number {
  const [y, m, d] = deadline.slice(0, 10).split('-').map(Number)
  const end = new Date(y, m - 1, d, 23, 59, 59, 999)
  const ms = end.getTime() - now.getTime()
  return ms >= 0 ? Math.floor(ms / 3_600_000) : -Math.ceil(-ms / 3_600_000)
}

/** "36h left", "0h left" (due within the hour) or "5h overdue". */
export function formatDeadlineHours(hours: number): string {
  return hours >= 0 ? `${hours}h left` : `${-hours}h overdue`
}
