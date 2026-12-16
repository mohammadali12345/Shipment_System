import { describe, expect, it } from 'vitest'
import { toInternationalPhone } from './phone.js'

describe('toInternationalPhone', () => {
  it.each([
    ['03 123 456', '9613123456'],
    ['03-123456', '9613123456'],
    ['71 123 456', '96171123456'],
    ['71-123456', '96171123456'],
    ['+961 3 123 456', '9613123456'],
    ['+961 (0)3 123456', '9613123456'],
    ['00961 71 123 456', '96171123456'],
    ['96171123456', '96171123456'],
    ['0532 123 45 67', '905321234567'],
    ['+90 532 123 45 67', '905321234567'],
    ['905321234567', '905321234567'],
  ])('%s -> %s', (raw, expected) => {
    expect(toInternationalPhone(raw)).toBe(expected)
  })

  it.each([[''], [null], ['abc'], ['12'], ['0312345678901234567']])('rejects %s', (raw) => {
    expect(toInternationalPhone(raw as string | null)).toBeNull()
  })

  it('uses Turkey for local numbers when asked', () => {
    expect(toInternationalPhone('0532 123 45 67', '90')).toBe('905321234567')
  })
})
