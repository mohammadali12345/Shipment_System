import { d, money } from '../../../utils/decimal.js'

/**
 * Sign semantics (documented for Phase I17):
 *
 * Customer: positive imported balance = customer owes company (receivable)
 *   → debit on customer account (assets/receivable increase in debit-normal view used by ledger running balance: debit - credit)
 *
 * Merchant/Driver/Employee liability: positive = company owes party
 *   → credit on party account
 *
 * Negative imported amounts invert the above.
 */
export function customerOpeningBalanceEntry(
  accountType: 'CUSTOMER' | 'MERCHANT' | 'DRIVER' | 'EMPLOYEE',
  amountStr: string,
  _currency: string,
): { debit: string; credit: string } {
  const amt = money(d(amountStr).abs())
  const negative = d(amountStr).isNegative()
  const zero = { debit: '0.00', credit: '0.00' }

  if (amt.isZero()) return zero

  if (accountType === 'CUSTOMER') {
    if (!negative) return { debit: amt.toFixed(2), credit: '0.00' }
    return { debit: '0.00', credit: amt.toFixed(2) }
  }
  // Merchant, driver, employee — liability / payable orientation
  if (!negative) return { debit: '0.00', credit: amt.toFixed(2) }
  return { debit: amt.toFixed(2), credit: '0.00' }
}
