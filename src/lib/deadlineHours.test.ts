import { describe, expect, it } from 'vitest'
import { formatDeadlineHours, hoursUntilDeadline } from './deadlineHours'

describe('hoursUntilDeadline (requirement 17)', () => {
  const now = new Date(2026, 10, 21, 10, 0, 0) // 21 Nov 2026, 10:00 local
  it('counts the deadline day as due at its end', () => {
    expect(hoursUntilDeadline('2026-11-21T00:00:00.000Z', now)).toBe(13)
    expect(hoursUntilDeadline('2026-11-23', now)).toBe(61)
  })
  it('is negative once the day has passed', () => {
    expect(hoursUntilDeadline('2026-11-20', now)).toBe(-11)
  })
  it('formats hours, never days', () => {
    expect(formatDeadlineHours(61)).toBe('61h left')
    expect(formatDeadlineHours(-11)).toBe('11h overdue')
  })
})
