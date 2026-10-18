import { describe, expect, it } from 'vitest'
import { d } from '../../utils/decimal.js'
import { allocateOldestFirst, formatInvoiceAmount, formatInvoiceRate, formatInvoiceWeight } from './invoiceMath.js'

describe('invoice display helpers', () => {
  it('shows the weight that was billed: one decimal when exact, more only when the weight has them (never rounded)', () => {
    expect(formatInvoiceWeight('8')).toBe('8.0')
    expect(formatInvoiceWeight('8.000')).toBe('8.0')
    expect(formatInvoiceWeight('8.500')).toBe('8.5')
    expect(formatInvoiceWeight('12.349')).toBe('12.349')
    expect(formatInvoiceWeight('12.35')).toBe('12.35')
    expect(formatInvoiceWeight('0.010')).toBe('0.01')
    expect(formatInvoiceWeight('1250.5')).toBe('1250.5')
  })

  it('shows the rate with at least two decimals and no needless zeros', () => {
    expect(formatInvoiceRate('6')).toBe('6.00')
    expect(formatInvoiceRate('6.2500')).toBe('6.25')
    expect(formatInvoiceRate('6.125')).toBe('6.125')
  })

  it('groups thousands', () => {
    expect(formatInvoiceAmount('1234.5')).toBe('1,234.50')
    expect(formatInvoiceAmount('0')).toBe('0.00')
    expect(formatInvoiceAmount('-1234567.891')).toBe('-1,234,567.89')
  })
})

describe('estimated payment allocation (display only)', () => {
  const items = [
    { key: 'new', order: '2026-03-01', owed: d('100') },
    { key: 'old', order: '2026-01-01', owed: d('300') },
    { key: 'mid', order: '2026-02-01', owed: d('50') },
  ]

  it('pays the oldest receiving first and never gives an item more than it owes', () => {
    const a = allocateOldestFirst(items, d('320'))
    expect(a.byKey.get('old')!.toFixed(2)).toBe('300.00')
    expect(a.byKey.get('mid')!.toFixed(2)).toBe('20.00')
    expect(a.byKey.get('new')!.toFixed(2)).toBe('0.00')
    expect(a.unallocated.toFixed(2)).toBe('0.00')
  })

  it('keeps what is left over as unallocated credit', () => {
    const a = allocateOldestFirst(items, d('1000'))
    expect([...a.byKey.values()].reduce((s, v) => s.plus(v), d(0)).toFixed(2)).toBe('450.00')
    expect(a.unallocated.toFixed(2)).toBe('550.00')
  })

  it('does nothing for no payment or a negative pool', () => {
    expect(allocateOldestFirst(items, d('0')).byKey.get('old')!.toFixed(2)).toBe('0.00')
    expect(allocateOldestFirst(items, d('-5')).unallocated.toFixed(2)).toBe('0.00')
  })
})
