import { describe, expect, it } from 'vitest'
import { d } from '../../utils/decimal.js'
import { AppError } from '../../utils/errors.js'
import { planHandover } from './handoverPlan.js'
import { planGoodsPosting } from './goodsPlan.js'
import { summarizeDriverMoney, driverMoneyToStrings } from './driverMoney.js'
import { decideCreateShipment, decideReleaseDelivery } from '../customer/customerPolicy.js'

function code(fn: () => unknown): string | null {
  try {
    fn()
    return null
  } catch (err) {
    return err instanceof AppError ? err.code : 'OTHER'
  }
}

describe('driver handover', () => {
  const base = { earningsOwed: d(0), advanceOutstanding: d(0), canApplyDeductions: false }

  it('hands over everything held by default', () => {
    const plan = planHandover({ ...base, held: d('250.50') })
    expect(plan.received.toFixed(2)).toBe('250.50')
    expect(plan.stillHolding.toFixed(2)).toBe('0.00')
    expect(plan.shortage.toFixed(2)).toBe('0.00')
  })

  it('keeps money not handed over as still holding, never as a shortage', () => {
    const plan = planHandover({ ...base, held: d('300'), received: d('200') })
    expect(plan.stillHolding.toFixed(2)).toBe('100.00')
    expect(plan.shortage.toFixed(2)).toBe('0.00')
  })

  it('records a confirmed shortage separately and needs a reason', () => {
    expect(code(() => planHandover({ ...base, held: d('300'), received: d('250'), shortage: d('50') }))).toBe('REASON_REQUIRED')
    const plan = planHandover({ ...base, held: d('300'), received: d('250'), shortage: d('50'), shortageReason: 'Customer paid short' })
    expect(plan.shortage.toFixed(2)).toBe('50.00')
    expect(plan.stillHolding.toFixed(2)).toBe('0.00')
  })

  it('never nets earnings or advances unless authorised, explicit and reasoned', () => {
    const owed = { held: d('300'), earningsOwed: d('40'), advanceOutstanding: d('60'), earningsApplied: d('40') }
    expect(code(() => planHandover({ ...owed, canApplyDeductions: false, deductionReason: 'agreed' }))).toBe('FORBIDDEN')
    expect(code(() => planHandover({ ...owed, canApplyDeductions: true }))).toBe('REASON_REQUIRED')
    const plan = planHandover({ ...owed, canApplyDeductions: true, deductionReason: 'Agreed with owner', received: d('260') })
    expect(plan.earningsApplied.toFixed(2)).toBe('40.00')
    expect(plan.advanceApplied.toFixed(2)).toBe('0.00')
    expect(plan.stillHolding.toFixed(2)).toBe('0.00')
    // An advance is never cleared by keeping cash back: no cash would reach a cashbox.
    expect(code(() => planHandover({ ...owed, advanceApplied: d('60'), canApplyDeductions: true, deductionReason: 'Agreed', received: d('200') }))).toBe('ADVANCE_NOT_FROM_HANDOVER')
  })

  it('rejects amounts above what the driver holds, earnings owed or advances outstanding', () => {
    expect(code(() => planHandover({ ...base, held: d('100'), received: d('150') }))).toBe('HANDOVER_EXCEEDS_HELD')
    expect(
      code(() => planHandover({ ...base, held: d('100'), canApplyDeductions: true, deductionReason: 'x y z', earningsApplied: d('5'), received: d('50') })),
    ).toBe('EARNINGS_EXCEEDED')
    expect(
      code(() => planHandover({ ...base, held: d('100'), canApplyDeductions: true, deductionReason: 'x y z', advanceApplied: d('5'), received: d('50') })),
    ).toBe('ADVANCE_NOT_FROM_HANDOVER')
  })

  it('rejects a handover when the driver holds nothing, or when nothing is recorded', () => {
    expect(code(() => planHandover({ ...base, held: d('0') }))).toBe('NOTHING_TO_HAND_OVER')
    expect(code(() => planHandover({ ...base, held: d('50'), received: d('0') }))).toBe('NOTHING_TO_HAND_OVER')
  })
})

describe('driver money stays separate', () => {
  it('reads each balance on its own account', () => {
    const summary = summarizeDriverMoney({
      MAIN: d('120'),
      DRIVER_SHORTAGE: d('10'),
      DRIVER_ADVANCE: d('30'),
      DRIVER_EARNINGS: d('-45'),
    })
    expect(driverMoneyToStrings(summary)).toEqual({
      cashHeld: '120.00',
      shortage: '10.00',
      advanceOutstanding: '30.00',
      earningsOwed: '45.00',
      owedByDriver: '160.00',
    })
  })

  it('treats a missing account as zero', () => {
    expect(driverMoneyToStrings(summarizeDriverMoney({})).earningsOwed).toBe('0.00')
  })
})

describe('goods money', () => {
  it('posts nothing when the customer deals with the merchant directly', () => {
    const plan = planGoodsPosting({ responsibility: 'CUSTOMER_DIRECT', invoiceValue: d('1000'), alreadyPosted: false })
    expect(plan.customerCharge.toFixed(2)).toBe('0.00')
    expect(plan.merchantPayable.toFixed(2)).toBe('0.00')
  })

  it('does not let the company pay the merchant when it is not involved', () => {
    expect(
      code(() => planGoodsPosting({ responsibility: 'CUSTOMER_DIRECT', invoiceValue: d('1000'), companyPaidNow: d('100'), alreadyPosted: false })),
    ).toBe('PAYMENT_NOT_ALLOWED')
  })

  it('creates one customer debt and one merchant payable when the company advances', () => {
    const plan = planGoodsPosting({ responsibility: 'COMPANY_ADVANCES', invoiceValue: d('1000'), companyPaidNow: d('400'), alreadyPosted: false })
    expect(plan.customerCharge.toFixed(2)).toBe('1000.00')
    expect(plan.merchantPayable.toFixed(2)).toBe('1000.00')
    expect(plan.paidToMerchantNow.toFixed(2)).toBe('400.00')
  })

  it('cannot be posted twice, or overpay the merchant', () => {
    expect(code(() => planGoodsPosting({ responsibility: 'COMPANY_ADVANCES', invoiceValue: d('10'), alreadyPosted: true }))).toBe('GOODS_ALREADY_POSTED')
    expect(
      code(() => planGoodsPosting({ responsibility: 'COMPANY_ADVANCES', invoiceValue: d('10'), companyPaidNow: d('11'), alreadyPosted: false })),
    ).toBe('PAYMENT_EXCEEDS_INVOICE')
  })
})

describe('customer rules', () => {
  const ok = { creditLimit: null, currentBalance: d(0), unbilledCharges: d(0), newCharge: d('100') }

  it('allows active customers and stops on hold, blocked and inactive ones', () => {
    expect(decideCreateShipment({ ...ok, status: 'ACTIVE' }).allowed).toBe(true)
    const hold = decideCreateShipment({ ...ok, status: 'ON_HOLD' })
    const blocked = decideCreateShipment({ ...ok, status: 'BLOCKED' })
    const inactive = decideCreateShipment({ ...ok, status: 'INACTIVE' })
    expect(hold.allowed === false && hold.overridable).toBe(true)
    expect(blocked.allowed === false && blocked.overridable).toBe(true)
    expect(inactive.allowed === false && inactive.overridable).toBe(false)
  })

  it('stops a shipment that would pass the credit limit, counting unbilled shipments', () => {
    const within = decideCreateShipment({ ...ok, status: 'ACTIVE', creditLimit: d('500'), currentBalance: d('300'), unbilledCharges: d('100') })
    expect(within.allowed).toBe(true)
    const over = decideCreateShipment({ ...ok, status: 'ACTIVE', creditLimit: d('500'), currentBalance: d('300'), unbilledCharges: d('101') })
    expect(over.allowed === false && over.code).toBe('CREDIT_LIMIT_EXCEEDED')
  })

  it('makes pay-before-release customers pay before goods are released', () => {
    const unpaid = decideReleaseDelivery({ status: 'ACTIVE', paymentRule: 'PAY_BEFORE_RELEASE', amountDue: d('100'), amountCollected: d('99.99') })
    expect(unpaid.allowed === false && unpaid.code).toBe('PAYMENT_REQUIRED_BEFORE_RELEASE')
    const paid = decideReleaseDelivery({ status: 'ACTIVE', paymentRule: 'PAY_BEFORE_RELEASE', amountDue: d('100'), amountCollected: d('100') })
    expect(paid.allowed).toBe(true)
  })

  it('lets pay-on-delivery, pay-later and partial customers be released unpaid', () => {
    for (const paymentRule of ['PAY_ON_DELIVERY', 'PAY_LATER', 'PARTIAL_ALLOWED'] as const) {
      expect(decideReleaseDelivery({ status: 'ACTIVE', paymentRule, amountDue: d('100'), amountCollected: d('0') }).allowed).toBe(true)
    }
  })

  it('stops release for a blocked customer even when the payment rule is satisfied', () => {
    expect(decideReleaseDelivery({ status: 'BLOCKED', paymentRule: 'PAY_LATER', amountDue: d('1'), amountCollected: d('1') }).allowed).toBe(false)
  })
})
