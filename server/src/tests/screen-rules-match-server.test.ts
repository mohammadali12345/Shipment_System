/**
 * The screens and the server must accept and refuse exactly the same numbers. These tests run the screen helpers
 * (src/lib) and the server helpers side by side on the same inputs. No database.
 */
import { describe, expect, it } from 'vitest'
import { parseMoneyInput as serverMoney } from '../utils/moneyString.js'
import { parseWeightInput as serverWeight, resolveGoodsValue } from '../utils/validation.js'
import { calculateShippingCharge, d, money, weight } from '../utils/decimal.js'
import { parseMoneyInput as screenMoney } from '../../../src/lib/moneyInput.js'
import { goodsValueInput, parseWeightInput as screenWeight } from '../../../src/lib/weightInput.js'
import { multiplyMoney, sumWeightsKg } from '../../../src/lib/decimalMath.js'
import { dateError, emailError, nameError, phoneError } from '../../../src/lib/inputRules.js'
import { parseCalendarDate, parseEmail, parsePhone, zName } from '../utils/inputRules.js'

const attempt = <T>(fn: () => T): T | null => {
  try {
    return fn()
  } catch {
    return null
  }
}

describe('amounts: the screen and the server agree', () => {
  const inputs = ['200', '50.5', '50.50', '1,250.75', '0', '0.00', '-5', '+5', '1,5', '12 000', '1.234', 'abc', '', ' 7 ', '1e3', '5.', '.5', '1,25,000', '1000000000.00', '1000000000.01', '99999999999999']
  it.each(inputs)('"%s"', (raw) => {
    expect(screenMoney(raw)).toBe(attempt(() => serverMoney(raw)))
  })
})

describe('weights: the screen and the server agree', () => {
  const inputs = ['8', '0.01', '0.001', '12.345', '1,250.5', '0', '0.000', '-1', '+1', '8.0005', '0.0004', 'abc', '', '1,5', '1e3', '12 000', '1000000', '1000000.001', '5.']
  it.each(inputs)('"%s"', (raw) => {
    expect(screenWeight(raw)).toBe(attempt(() => serverWeight(raw)))
  })
})

describe('goods value: the screen and the server agree', () => {
  const cases: Array<[string, boolean]> = [['120', false], ['', false], ['0', false], ['0.00', false], ['-5', false], ['1.234', false], ['abc', false], ['1,250.50', false], ['', true], ['0', true], ['100', true]]
  it.each(cases)('value "%s", no goods value = %s', (raw, flag) => {
    const server = attempt(() => resolveGoodsValue({ value: raw, noGoodsValue: flag }))
    const screen = goodsValueInput(raw, flag)
    if (server === null) expect(screen.error).toBeTruthy()
    else {
      expect(screen.error).toBeUndefined()
      // with "No goods value" the screen sends nothing and the server stores 0.00
      expect(flag ? '0.00' : screen.value).toBe(server)
    }
  })
})

describe('exact arithmetic on the screen', () => {
  it('adds weights without floating point or cutting decimals', () => {
    expect(sumWeightsKg(['0.1', '0.2'])).toBe('0.300')
    expect(sumWeightsKg(['0.001', '0.002'])).toBe('0.003')
    expect(sumWeightsKg(['1.005', 2.005, null, 'x'])).toBe('3.010')
    expect(sumWeightsKg([])).toBe('0.000')
  })

  it('previews weight × rate exactly like the server (half up to 2 decimals)', () => {
    const rates = ['7.5000', '6.1300', '5.5', '0.07', '12.3456']
    const weights = ['8.46', '0.01', '0.015', '10', '1234.567', '0.333']
    for (const w of weights) {
      for (const r of rates) {
        const server = money(weight(w).mul(r)).toFixed(2)
        expect(multiplyMoney(w, r), `${w} × ${r}`).toBe(server)
      }
    }
    expect(multiplyMoney('8.46', '7.5')).toBe('63.45')
    expect(multiplyMoney('0.01', '7.5')).toBe('0.08')
    expect(multiplyMoney('abc', '7.5')).toBeNull()
    // the server's full formula, for reference
    expect(calculateShippingCharge({ weightKg: d('8.46'), ratePerKg: d('7.5'), deliveryFee: d('1'), discount: d('0.5') }).toFixed(2)).toBe('63.95')
  })
})

describe('phone numbers, emails, names and dates: the screen and the server agree', () => {
  const phones = ['+961 70 123 456', '03/123456', '(01) 234-567', '+90 555 123 45 67', '70123456', '', 'abc', '12345', '+', '1234567890123456', '70 123 abc', '++961 70', '0 0 0 0 0', ' 70123456 ']
  it.each(phones)('phone "%s"', (raw) => {
    expect(phoneError(raw) === null).toBe(attempt(() => parsePhone(raw)) !== null)
  })
  const emails = ['a@b.co', ' Admin@Example.COM ', '', 'x', 'a@b', 'a b@c.de', '@c.de', 'a@@c.de']
  it.each(emails)('email "%s"', (raw) => {
    expect(emailError(raw) === null).toBe(attempt(() => parseEmail(raw)) !== null)
  })
  const names = ['Ali', '', '   ', 'x'.repeat(120), 'x'.repeat(121)]
  it.each(names)('name of %s characters', (raw) => {
    const server = zName().safeParse(raw).success
    expect(nameError(raw) === null).toBe(server)
  })
  const dates = ['2026-02-28', '2026-02-30', '2026-13-01', '2026-1-1', '2019-12-31', 'abc', '', '2999-01-01']
  it.each(dates)('date "%s"', (raw) => {
    expect(dateError(raw, new Date().toISOString().slice(0, 10)) === null).toBe(attempt(() => parseCalendarDate(raw)) !== null)
  })
})
