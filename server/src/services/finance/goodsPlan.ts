import type { GoodsResponsibility } from '@prisma/client'
import { Decimal, d, money } from '../../utils/decimal.js'
import { AppError } from '../../utils/errors.js'

/**
 * Who owes what for the goods on a receiving.
 *
 * CUSTOMER_DIRECT   The customer deals with the merchant. The company records nothing.
 * COMPANY_ADVANCES  The company funds all or part of the goods (F). The rest of the invoice is paid by the
 *                   customer to the merchant directly and never touches the company's books.
 *                   - The customer owes the company F (goods charge) plus commission on F only.
 *                   - The company owes the merchant F (merchant payable), never the whole invoice.
 *                   - If the company already paid the merchant part of F, that part is cash out of a
 *                     cashbox and reduces the merchant payable.
 *                   - The commission is earned when the funding is posted. It is the company's income;
 *                     F is money to recover and is never income.
 *
 * This is the only place goods money is posted, and it happens once per receiving, so the
 * same invoice cannot become a debt twice.
 */
export interface GoodsPlan {
  responsibility: GoodsResponsibility
  /** Part of the invoice the company funds. */
  fundedAmount: Decimal
  /** Part of the invoice the customer pays the merchant directly. Information only, never posted. */
  paidByCustomerDirect: Decimal
  /** Customer account: debit (customer owes the company the funded part). */
  customerCharge: Decimal
  /** Commission percent used (e.g. 1 = 1%). */
  commissionPercent: Decimal
  /** Customer account: debit for the commission, calculated on the funded part only. */
  commission: Decimal
  /** Merchant account: debit (company owes the merchant the funded part). */
  merchantPayable: Decimal
  /** Merchant account credit and cashbox credit: company paid the merchant now. */
  paidToMerchantNow: Decimal
}

export function planGoodsPosting(input: {
  responsibility: GoodsResponsibility
  invoiceValue: Decimal
  /** Part of the invoice the company funds. Leave out for the whole invoice (the original behaviour). */
  fundedAmount?: Decimal | null
  /** Commission percent on the funded part. Leave out for none (the original behaviour). */
  commissionPercent?: Decimal | null
  /** Amount the company is paying the merchant right now (COMPANY_ADVANCES only). */
  companyPaidNow?: Decimal | null
  alreadyPosted: boolean
}): GoodsPlan {
  if (input.alreadyPosted) {
    throw new AppError('GOODS_ALREADY_POSTED', 'Goods money was already confirmed for this receiving.', 409)
  }
  const invoice = money(input.invoiceValue)
  if (invoice.lte(0)) {
    throw new AppError('INVALID_AMOUNT', 'The goods value must be greater than zero.', 422)
  }
  const paid = money(input.companyPaidNow ?? 0)
  if (paid.lt(0)) throw new AppError('INVALID_AMOUNT', 'Amount paid cannot be negative.', 400)
  const zero = money(0)

  if (input.responsibility === 'CUSTOMER_DIRECT') {
    if (paid.gt(0)) {
      throw new AppError(
        'PAYMENT_NOT_ALLOWED',
        'The company is not dealing with the merchant for this receiving, so it cannot pay the merchant here.',
        422,
      )
    }
    if (input.fundedAmount != null && money(input.fundedAmount).gt(0)) {
      throw new AppError('FUNDING_NOT_ALLOWED', 'The company is not funding any goods for this receiving.', 422)
    }
    return {
      responsibility: 'CUSTOMER_DIRECT', fundedAmount: zero, paidByCustomerDirect: invoice,
      customerCharge: zero, commissionPercent: d(0), commission: zero, merchantPayable: zero, paidToMerchantNow: zero,
    }
  }

  const funded = input.fundedAmount == null ? invoice : money(input.fundedAmount)
  if (funded.lte(0)) {
    throw new AppError('INVALID_AMOUNT', 'The amount we fund must be greater than zero. If the customer pays everything, choose "The customer deals with the merchant".', 422)
  }
  if (funded.gt(invoice)) {
    throw new AppError('FUNDING_EXCEEDS_INVOICE', 'We cannot fund more than the goods value.', 422)
  }
  const percent = d(input.commissionPercent ?? 0)
  if (percent.lt(0) || percent.gt(100)) {
    throw new AppError('INVALID_COMMISSION', 'The commission must be between 0% and 100%.', 422)
  }
  if (paid.gt(funded)) {
    throw new AppError('PAYMENT_EXCEEDS_INVOICE', 'The company cannot pay the merchant more than the amount it funds.', 422)
  }
  return {
    responsibility: 'COMPANY_ADVANCES',
    fundedAmount: funded,
    paidByCustomerDirect: money(invoice.minus(funded)),
    customerCharge: funded,
    commissionPercent: percent,
    commission: money(funded.mul(percent).div(100)),
    merchantPayable: funded,
    paidToMerchantNow: paid,
  }
}
