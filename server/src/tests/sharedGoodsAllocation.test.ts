/**
 * Acceptance audit D3/D6: the split of a shared receiving's goods money between its customers.
 * The parts must add up EXACTLY to the funded amount and to the commission, in every case.
 */
import { describe, expect, it } from 'vitest'
import { allocateSharedGoods, sharesByCustomer } from '../services/finance/goodsPlan.js'
import { d, money } from '../utils/decimal.js'

const line = (lineId: string, customerId: string, value: string, sortOrder: number) => ({ lineId, customerId, value: d(value), sortOrder })
const sum = (xs: Array<{ toString(): string }>) => xs.reduce((t, x) => t.plus(x.toString()), d(0)).toFixed(2)

describe('allocateSharedGoods', () => {
  it('whole value funded: each customer gets exactly their own goods and commission on them', () => {
    const shares = allocateSharedGoods([line('a', 'c4', '300.00', 0), line('b', 'c1', '50.00', 1)], d('350.00'), money(d('350').mul(1).div(100)))
    expect(shares.map((s) => [s.customerId, s.funded.toFixed(2), s.commission.toFixed(2)])).toEqual([['c4', '300.00', '3.00'], ['c1', '50.00', '0.50']])
  })

  it('part funded: same fraction of each line; rounding cents go to the largest remainder; totals exact', () => {
    // 50.01 of 100.00 funded over 33.33 / 33.33 / 33.34; commission 7% of 50.01 = 3.50 (3.5007 rounded).
    const shares = allocateSharedGoods([line('a', 'A', '33.33', 0), line('b', 'B', '33.33', 1), line('c', 'C', '33.34', 2)], d('50.01'), d('3.50'))
    expect(sum(shares.map((s) => s.funded))).toBe('50.01')
    expect(sum(shares.map((s) => s.commission))).toBe('3.50')
    // Exact parts: 16.6683.. / 16.6683.. / 16.6733.. → floors 16.66 16.66 16.67 = 49.99, two cents left:
    // remainders .0083 .0083 .0033 → the first two lines get a cent each.
    expect(shares.map((s) => s.funded.toFixed(2))).toEqual(['16.67', '16.67', '16.67'])
  })

  it('a line without goods value is charged nothing', () => {
    const shares = allocateSharedGoods([line('a', 'A', '80.00', 0), line('b', 'B', '0', 1)], d('80.00'), d('0.80'))
    expect(shares[1].funded.toFixed(2)).toBe('0.00')
    expect(shares[1].commission.toFixed(2)).toBe('0.00')
  })

  it('two lines of the same customer add up per customer', () => {
    const byCustomer = sharesByCustomer(allocateSharedGoods([line('a', 'A', '10.00', 0), line('b', 'B', '20.00', 1), line('c', 'A', '30.00', 2)], d('60.00'), d('0.60')))
    expect(byCustomer.map((x) => [x.customerId, x.funded.toFixed(2), x.commission.toFixed(2), x.lineIds.length])).toEqual([['A', '40.00', '0.40', 2], ['B', '20.00', '0.20', 1]])
  })

  it('never creates or loses a cent (1,000 deterministic random cases)', () => {
    let seed = 7
    const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648 }
    for (let n = 0; n < 1000; n++) {
      const count = 2 + Math.floor(rnd() * 5)
      const lines = Array.from({ length: count }, (_, i) => line(`l${i}`, `c${Math.floor(rnd() * 3)}`, (Math.floor(rnd() * 100000) / 100).toFixed(2), i))
      const total = d(sum(lines.map((l) => l.value)))
      if (total.isZero()) continue
      const funded = money(total.mul(rnd()))
      const commission = money(funded.mul(Math.floor(rnd() * 1000) / 100).div(100))
      const shares = allocateSharedGoods(lines, funded, commission)
      expect(sum(shares.map((s) => s.funded))).toBe(funded.toFixed(2))
      expect(sum(shares.map((s) => s.commission))).toBe(commission.toFixed(2))
      for (const s of shares) {
        expect(s.funded.gte(0) && s.commission.gte(0)).toBe(true)
        expect(s.funded.lte(s.value)).toBe(true) // nobody is charged more goods than their own
      }
    }
  })
})
