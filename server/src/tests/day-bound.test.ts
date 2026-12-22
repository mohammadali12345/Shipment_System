import { describe, expect, it } from 'vitest'
import { dayBound } from '../utils/businessDay.js'

describe('a date filter in the address', () => {
  it('accepts a day or a timestamp, and refuses nonsense with a clear message instead of a server error', () => {
    expect(dayBound(undefined, 'from')).toBeUndefined()
    expect(dayBound('2026-12-01', 'from')?.toISOString()).toBe('2026-11-30T22:00:00.000Z')
    expect(dayBound('2026-12-01T10:00:00Z', 'to')?.toISOString()).toBe('2026-12-01T10:00:00.000Z')
    expect(() => dayBound('words', 'from')).toThrow(/not a valid date/)
  })
})
