import { describe, expect, it } from 'vitest'
import { formatCartons, parseCartons, rangeLabel } from './cartons'

describe('carton numbers', () => {
  it('writes numbers as ranges', () => {
    expect(formatCartons([6, 4, 5, 9])).toBe('4-6, 9')
    expect(formatCartons([])).toBe('')
    expect(rangeLabel({ from: 4, to: 6 })).toBe('#4–#6')
    expect(rangeLabel({ from: 4, to: 4 })).toBe('#4')
  })
  it('reads ranges back, without duplicates', () => {
    expect(parseCartons('4-6, 9, 5', { from: 1, to: 10 })).toEqual([4, 5, 6, 9])
    expect(parseCartons('#4 – #6', { from: 1, to: 10 })).toEqual([4, 5, 6])
    expect(parseCartons('#4–#6', { from: 1, to: 10 })).toEqual([4, 5, 6])
    expect(parseCartons('', { from: 1, to: 10 })).toEqual([])
  })
  it('refuses numbers outside the shipment, reversed ranges and text', () => {
    expect(parseCartons('11', { from: 1, to: 10 })).toBeNull()
    expect(parseCartons('1-999999999', { from: 1, to: 10 })).toBeNull()
    expect(parseCartons('6-4', { from: 1, to: 10 })).toBeNull()
    expect(parseCartons('all', { from: 1, to: 10 })).toBeNull()
  })
})
