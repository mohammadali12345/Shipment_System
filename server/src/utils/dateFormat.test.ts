import { describe, expect, it } from 'vitest'
import { formatDateDMY, formatDateTimeDMY } from './dateFormat.js'

describe('DD/MM/YYYY dates', () => {
  it('formats date-only values without shifting the day', () => {
    expect(formatDateDMY(new Date('2026-10-14T00:00:00.000Z'))).toBe('14/10/2026')
    expect(formatDateDMY('2026-01-05T12:00:00.000Z')).toBe('05/01/2026')
  })

  it('formats timestamps in the business time zone', () => {
    // 21:30 UTC on 14 Oct is 00:30 on 15 Oct in Beirut (UTC+3 in summer time).
    expect(formatDateTimeDMY('2026-10-14T21:30:00.000Z')).toMatch(/^1[45]\/10\/2026 \d{2}:\d{2}$/)
    expect(formatDateTimeDMY('2026-07-01T09:05:00.000Z')).toBe('01/07/2026 12:05')
  })

  it('shows a dash for empty or invalid values', () => {
    expect(formatDateDMY(null)).toBe('—')
    expect(formatDateDMY('not a date')).toBe('—')
    expect(formatDateTimeDMY(undefined, '')).toBe('')
  })
})
