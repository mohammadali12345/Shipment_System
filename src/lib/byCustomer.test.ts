import { describe, expect, it } from 'vitest'
import { byCustomer, totalMoney, totalWeight } from './byCustomer'

describe('one entry per customer', () => {
  it('puts rows of the same customer together and keeps the order', () => {
    const rows = [{ n: 1, customer: { id: 'b' } }, { n: 2, customer: { id: 'a' } }, { n: 3, customer: { id: 'b' } }]
    expect(byCustomer(rows).map((g) => [g.customer.id, g.rows.map((r) => r.n)])).toEqual([['b', [1, 3]], ['a', [2]]])
  })
  it('adds weights and money exactly, per currency', () => {
    expect(totalWeight(['0.100', '0.200', null])).toBe('0.300')
    expect(totalMoney([{ amount: '0.10', currency: 'USD' }, { amount: '0.20', currency: 'USD' }, { amount: '5.00', currency: 'EUR' }, { amount: '0.00', currency: 'TRY' }]))
      .toEqual([{ currency: 'USD', amount: '0.30' }, { currency: 'EUR', amount: '5.00' }])
  })
})
