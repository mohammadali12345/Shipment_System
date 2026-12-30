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
  /** Money-transfer fee percent used (e.g. 2 = 2%). */
  transferFeePercent: Decimal
  /** Customer account: debit for sending the money outside, calculated on the funded part only. */
  transferFee: Decimal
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
  /** Money-transfer fee percent on the funded part. Leave out for none. */
  transferFeePercent?: Decimal | null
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
      customerCharge: zero, commissionPercent: d(0), commission: zero, transferFeePercent: d(0), transferFee: zero, merchantPayable: zero, paidToMerchantNow: zero,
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
  const feePercent = d(input.transferFeePercent ?? 0)
  if (feePercent.lt(0) || feePercent.gt(100)) {
    throw new AppError('INVALID_TRANSFER_FEE', 'The transfer fee must be between 0% and 100%.', 422)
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
    transferFeePercent: feePercent,
    transferFee: money(funded.mul(feePercent).div(100)),
    merchantPayable: funded,
    paidToMerchantNow: paid,
  }
}

/** One customer's part of a shared (multi-customer) receiving. */
export interface SharedGoodsLine {
  lineId: string
  customerId: string
  /** Goods value of this line (0 when the line has no goods value). */
  value: Decimal
  sortOrder: number
}

export interface SharedGoodsShare {
  lineId: string
  customerId: string
  value: Decimal
  /** Part of the funded amount that belongs to this line. */
  funded: Decimal
  /** Part of the commission that belongs to this line. */
  commission: Decimal
  /** Part of the money-transfer fee that belongs to this line. */
  transferFee: Decimal
}

/**
 * Splits the goods money of a shared receiving between its lines, so each customer is charged only for their own goods
 * (owner decision, 25 Nov 2026 — acceptance audit D3/D6).
 *
 *  - Whole value funded (the usual case): each line is funded exactly its own value.
 *  - Part funded: each line gets the same fraction of its own value.
 *  - The commission and the money-transfer fee are split the same way.
 *  - Amounts are in cents. The cents left over by rounding go one by one to the lines with the largest remainder
 *    (ties: line order). So the parts always add up exactly to the funded amount and to the commission — never a cent
 *    more, never a cent less.
 *
 * Pure function: posting (goodsService) and the invoice both use it, so they can never disagree.
 */
export function allocateSharedGoods(lines: SharedGoodsLine[], funded: Decimal, commission: Decimal, transferFee: Decimal = d(0)): SharedGoodsShare[] {
  const ordered = [...lines].sort((a, b) => a.sortOrder - b.sortOrder || a.lineId.localeCompare(b.lineId))
  const values = ordered.map((l) => money(l.value))
  const total = values.reduce((s, v) => s.plus(v), d(0))
  const split = (amount: Decimal, weights: Decimal[], weightTotal: Decimal): Decimal[] => {
    const cents = money(amount).mul(100).toNumber()
    if (cents === 0 || weightTotal.lte(0)) return weights.map(() => d(0))
    const exact = weights.map((w) => d(cents).mul(w).div(weightTotal))
    const floors = exact.map((x) => x.floor())
    let left = cents - floors.reduce((s, x) => s + x.toNumber(), 0)
    const byRemainder = exact
      .map((x, i) => ({ i, r: x.minus(floors[i]) }))
      .sort((a, b) => b.r.comparedTo(a.r) || a.i - b.i)
    const out = floors.map((x) => x.toNumber())
    for (const { i } of byRemainder) {
      if (left <= 0) break
      out[i] += 1
      left -= 1
    }
    return out.map((c) => d(c).div(100))
  }
  const fundedParts = money(funded).equals(money(total)) ? values : split(funded, values, total)
  const fundedTotal = fundedParts.reduce((s, v) => s.plus(v), d(0))
  const commissionParts = split(commission, fundedParts, fundedTotal)
  const feeParts = split(transferFee, fundedParts, fundedTotal)
  return ordered.map((l, i) => ({
    lineId: l.lineId,
    customerId: l.customerId,
    value: values[i],
    funded: money(fundedParts[i]),
    commission: money(commissionParts[i]),
    transferFee: money(feeParts[i]),
  }))
}

/** Adds the line parts up per customer, in line order. */
export interface CustomerGoodsShare { customerId: string; funded: Decimal; commission: Decimal; transferFee: Decimal; lineIds: string[] }

export function sharesByCustomer(shares: SharedGoodsShare[]): CustomerGoodsShare[] {
  const map = new Map<string, CustomerGoodsShare>()
  for (const s of shares) {
    const row = map.get(s.customerId) ?? { customerId: s.customerId, funded: d(0), commission: d(0), transferFee: d(0), lineIds: [] }
    row.funded = money(row.funded.plus(s.funded))
    row.commission = money(row.commission.plus(s.commission))
    row.transferFee = money(row.transferFee.plus(s.transferFee))
    row.lineIds.push(s.lineId)
    map.set(s.customerId, row)
  }
  return [...map.values()]
}

/** True when a receiving's goods belong to more than one customer (its lines name another customer). */
export function isSharedReceiving(receiving: { customerId: string; merchantId?: string; lines: Array<{ customerId: string; merchantId?: string | null }> }): boolean {
  return receiving.lines.length > 1 && receiving.lines.some((l) => l.customerId !== receiving.customerId || (l.merchantId != null && l.merchantId !== receiving.merchantId))
}

/**
 * The posted split of a funded shared receiving, recomputed from what was stored at posting time (funded amount and
 * commission) with the same allocation. Null when the receiving is not shared or no company funding was posted.
 */
export function postedSharedShares(receiving: {
  customerId: string
  goodsInvoiceValue: Decimal.Value
  goodsFundedAmount: Decimal.Value | null
  goodsCommissionAmount: Decimal.Value | null
  goodsTransferFeeAmount: Decimal.Value | null
  goodsResponsibility: GoodsResponsibility | null
  goodsPostedAt: Date | null
  lines: Array<{ id: string; customerId: string; goodsInvoiceValue: Decimal.Value; noGoodsValue: boolean; sortOrder: number }>
}): SharedGoodsShare[] | null {
  if (!isSharedReceiving(receiving) || !receiving.goodsPostedAt || receiving.goodsResponsibility !== 'COMPANY_ADVANCES') return null
  return allocateSharedGoods(
    receiving.lines.map((l) => ({ lineId: l.id, customerId: l.customerId, value: l.noGoodsValue ? d(0) : d(l.goodsInvoiceValue), sortOrder: l.sortOrder })),
    d(receiving.goodsFundedAmount ?? receiving.goodsInvoiceValue),
    d(receiving.goodsCommissionAmount ?? 0),
    d(receiving.goodsTransferFeeAmount ?? 0),
  )
}
