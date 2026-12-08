import { Decimal, d, money } from '../../utils/decimal.js'
import { AppError } from '../../utils/errors.js'

export interface HandoverInput {
  /** Customer cash the driver is holding (driver's main account balance). */
  held: Decimal
  /** Defaults to everything held when omitted. */
  received?: Decimal | null
  earningsOwed: Decimal
  advanceOutstanding: Decimal
  earningsApplied?: Decimal | null
  advanceApplied?: Decimal | null
  shortage?: Decimal | null
  deductionReason?: string | null
  shortageReason?: string | null
  /** Whether the signed-in user may approve keeping earnings/advances back. */
  canApplyDeductions: boolean
}

export interface HandoverPlan {
  held: Decimal
  received: Decimal
  earningsApplied: Decimal
  advanceApplied: Decimal
  shortage: Decimal
  /** Money the driver is still legitimately holding after this handover. Stays on cash held. */
  stillHolding: Decimal
}

function nonNegative(value: Decimal | null | undefined, label: string): Decimal {
  const v = money(value ?? 0)
  if (v.lt(0)) throw new AppError('INVALID_AMOUNT', `${label} cannot be negative.`, 400)
  return v
}

/**
 * Works out a handover without touching the database.
 * - By default the driver hands over everything held.
 * - Keeping earnings or advances back is a separate, reasoned, authorised choice.
 * - Anything not accounted for stays outstanding. A genuine shortage is recorded separately
 *   from money the driver is still holding. Nothing is ever written off here.
 */
export function planHandover(input: HandoverInput): HandoverPlan {
  const held = money(input.held)
  if (held.lte(0)) {
    throw new AppError('NOTHING_TO_HAND_OVER', 'This driver is not holding any money.', 422)
  }

  const received = input.received == null ? held : nonNegative(input.received, 'Amount received')
  const earningsApplied = nonNegative(input.earningsApplied, 'Earnings kept back')
  const advanceApplied = nonNegative(input.advanceApplied, 'Advance repaid')
  const shortage = nonNegative(input.shortage, 'Shortage')

  // Finance review 8 Dec 2026: keeping customer cash back "as advance repayment" took the cash off the driver AND
  // cleared his advance, with no cash reaching any cashbox (two credits, no debit): the company lost the amount twice.
  // An advance is repaid only with cash that really reaches a cashbox (Advance repayment on the driver's page).
  if (advanceApplied.gt(0)) {
    throw new AppError(
      'ADVANCE_NOT_FROM_HANDOVER',
      'An advance cannot be repaid by keeping cash back at hand-over. Hand over all the cash, then record the advance repayment on the driver’s page.',
      422,
    )
  }

  if (earningsApplied.gt(0) || advanceApplied.gt(0)) {
    if (!input.canApplyDeductions) {
      throw new AppError('FORBIDDEN', 'You are not allowed to keep earnings or advances back from a handover.', 403)
    }
    if ((input.deductionReason ?? '').trim().length < 3) {
      throw new AppError('REASON_REQUIRED', 'Give a reason for keeping earnings or advances back.', 422)
    }
  }
  if (earningsApplied.gt(money(input.earningsOwed))) {
    throw new AppError('EARNINGS_EXCEEDED', `Earnings kept back cannot be more than earnings owed (${money(input.earningsOwed).toFixed(2)}).`, 422)
  }
  if (advanceApplied.gt(money(input.advanceOutstanding))) {
    throw new AppError('ADVANCE_EXCEEDED', `Advance repaid cannot be more than the advance outstanding (${money(input.advanceOutstanding).toFixed(2)}).`, 422)
  }
  if (shortage.gt(0) && (input.shortageReason ?? '').trim().length < 3) {
    throw new AppError('REASON_REQUIRED', 'Give a reason for recording a shortage.', 422)
  }

  const accountedFor = money(received.plus(earningsApplied).plus(advanceApplied).plus(shortage))
  if (accountedFor.gt(held)) {
    throw new AppError(
      'HANDOVER_EXCEEDS_HELD',
      `These amounts add up to ${accountedFor.toFixed(2)}, which is more than the ${held.toFixed(2)} the driver is holding.`,
      422,
    )
  }
  if (received.lte(0) && earningsApplied.lte(0) && advanceApplied.lte(0) && shortage.lte(0)) {
    throw new AppError('NOTHING_TO_HAND_OVER', 'Enter an amount received, or record what happened to the money.', 422)
  }

  return {
    held,
    received,
    earningsApplied,
    advanceApplied,
    shortage,
    stillHolding: money(held.minus(accountedFor)),
  }
}

export const ZERO = d(0)
