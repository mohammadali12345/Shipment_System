import type { GoodsResponsibility, PrismaClient } from '@prisma/client'
import { writeAudit } from '../../middleware/auth.js'
import { AppError } from '../../utils/errors.js'
import { d, money } from '../../utils/decimal.js'
import { assertInternalCashboxAccount } from './cashbox.js'
import { allocateSharedGoods, isSharedReceiving, planGoodsPosting, sharesByCustomer, type CustomerGoodsShare } from './goodsPlan.js'
import { createLedgerEntry, ensureCustomerAccount, ensureMerchantAccount } from './ledger.js'
import { financialTransaction, lockRow } from './concurrency.js'
import { refreshDeliveryPaymentStatuses } from '../customer/paymentStatusRefresh.js'
import { assertCashAvailable, enforceApprovalThreshold } from './limits.js'

/**
 * Confirms who deals with the merchant for the goods on a receiving, and posts the goods
 * money once. Older receivings stay untouched until someone confirms them here.
 */
export async function confirmGoodsPayment(
  prisma: PrismaClient,
  receivingId: string,
  input: {
    responsibility: GoodsResponsibility
    /** Part of the goods value the company funds. Leave out for the whole value. */
    fundedAmount?: string
    /** Commission percent on the funded part. Leave out for none. */
    commissionPercent?: string
    /** Money-transfer fee percent on the funded part, charged to the customer. Leave out for none. */
    transferFeePercent?: string
    /** Cash the company pays the merchant right now (company deals with the merchant only). */
    companyPaidNow?: string
    cashboxAccountId?: string
    createdById: string
    canApprove?: boolean
  },
) {
  return financialTransaction(prisma, async (tx) => {
    // Lock the receiving first and read it afterwards: a second confirmation waits here, then sees it was already posted.
    await lockRow(tx, 'receivings', receivingId)
    const receiving = await tx.receiving.findUnique({
      where: { id: receivingId },
      include: { customer: true, merchant: true, lines: { orderBy: { sortOrder: 'asc' } } },
    })
    if (!receiving) throw new AppError('RECEIVING_NOT_FOUND', 'Receiving not found.', 404)
    if (receiving.noGoodsValue) {
      throw new AppError('NO_GOODS_VALUE', 'This receiving has no goods value, so there is no goods money to confirm.', 422)
    }

    const plan = planGoodsPosting({
      responsibility: input.responsibility,
      invoiceValue: money(receiving.goodsInvoiceValue.toString()),
      fundedAmount: input.fundedAmount ? money(input.fundedAmount) : null,
      commissionPercent: input.commissionPercent ? d(input.commissionPercent) : null,
      transferFeePercent: input.transferFeePercent ? d(input.transferFeePercent) : null,
      companyPaidNow: input.companyPaidNow ? money(input.companyPaidNow) : null,
      alreadyPosted: receiving.goodsPostedAt != null,
    })
    const now = new Date()

    // Acceptance audit D3 (owner decision, 25 Nov 2026): on a shared receiving each customer is charged only for the
    // goods on their own lines, plus the commission on that part. The parts add up exactly to the funded amount and to
    // the commission (allocateSharedGoods). A receiving of one customer is posted exactly as before.
    const shared = isSharedReceiving(receiving)
    let customerParts: CustomerGoodsShare[] =
      [{ customerId: receiving.customerId, funded: plan.customerCharge, commission: plan.commission, transferFee: plan.transferFee, lineIds: [] }]
    let lineSplit: ReturnType<typeof allocateSharedGoods> = []
    if (shared && plan.responsibility === 'COMPANY_ADVANCES') {
      const lineTotal = receiving.lines.reduce((sum, l) => sum.plus(l.noGoodsValue ? 0 : l.goodsInvoiceValue.toString()), money(0))
      if (!money(lineTotal).equals(money(receiving.goodsInvoiceValue.toString()))) {
        throw new AppError(
          'SHARED_VALUES_MISMATCH',
          `The customers' lines add up to ${money(lineTotal).toFixed(2)} but the receiving says ${money(receiving.goodsInvoiceValue.toString()).toFixed(2)}. Correct the goods values before the company funds them.`,
          422,
        )
      }
      if (receiving.lines.some((l) => l.goodsCurrencyId !== receiving.goodsCurrencyId)) {
        throw new AppError('MIXED_CURRENCIES', 'The lines of this receiving are in different currencies. Fund each currency separately.', 422)
      }
      // D10: lines may come from different merchants; each merchant is then owed the funded part of its own lines.
      // Paying "now" at confirmation names one merchant only, so it is refused when there are several.
      if (plan.paidToMerchantNow.gt(0) && new Set(receiving.lines.map((l) => l.merchantId ?? receiving.merchantId)).size > 1) {
        throw new AppError('MULTIPLE_MERCHANTS', 'The goods in this carton come from several merchants. Confirm without paying now, then pay each merchant from Finance.', 422)
      }
      lineSplit = allocateSharedGoods(
        receiving.lines.map((l) => ({ lineId: l.id, customerId: l.customerId, value: l.noGoodsValue ? money(0) : money(l.goodsInvoiceValue.toString()), sortOrder: l.sortOrder })),
        plan.customerCharge,
        plan.commission,
        plan.transferFee,
      )
      customerParts = sharesByCustomer(lineSplit)
    }

    if (plan.responsibility === 'COMPANY_ADVANCES') {
      const merchantAccount = await ensureMerchantAccount(tx, receiving.merchantId, receiving.goodsCurrencyId)
      if (merchantAccount.currencyId !== receiving.goodsCurrencyId) {
        throw new AppError(
          'ACCOUNT_CURRENCY_MISMATCH',
          'This merchant already has an account in another currency, so goods in this currency cannot be added to it.',
          409,
        )
      }
      // What each merchant is owed: the receiving's merchant for an ordinary receiving; on a shared one, the funded part
      // of each merchant's own lines (D10).
      const merchantOf = new Map(receiving.lines.map((l) => [l.id, l.merchantId ?? receiving.merchantId]))
      const merchantParts = new Map<string, typeof plan.merchantPayable>()
      if (lineSplit.length) for (const x of lineSplit) { const m = merchantOf.get(x.lineId)!; merchantParts.set(m, money((merchantParts.get(m) ?? money(0)).plus(x.funded))) }
      else merchantParts.set(receiving.merchantId, plan.merchantPayable)
      const otherMerchants = [...merchantParts.keys()].filter((m) => m !== receiving.merchantId)
      const merchantAccounts = new Map<string, string>([[receiving.merchantId, merchantAccount.id]])
      for (const m of otherMerchants) {
        const acc = await ensureMerchantAccount(tx, m, receiving.goodsCurrencyId)
        if (acc.currencyId !== receiving.goodsCurrencyId) throw new AppError('ACCOUNT_CURRENCY_MISMATCH', 'A merchant of this carton has an account in another currency.', 409)
        merchantAccounts.set(m, acc.id)
      }

      const common = { referenceType: 'RECEIVING' as const, referenceId: receiving.id, currencyId: receiving.goodsCurrencyId, occurredAt: now, createdById: input.createdById }
      const customerAccounts: Array<{ part: (typeof customerParts)[number]; accountId: string }> = []
      for (const part of customerParts) {
        const account = await ensureCustomerAccount(tx, part.customerId, receiving.goodsCurrencyId).catch(() => {
          throw new AppError(
            'ACCOUNT_CURRENCY_MISMATCH',
            'This customer already has an account in another currency, so goods in this currency cannot be added to it.',
            409,
          )
        })
        customerAccounts.push({ part, accountId: account.id })
      }
      const sharedNote = shared ? ' (your goods in a shared carton)' : ''
      for (const { part, accountId } of customerAccounts) {
        if (part.funded.lte(0)) continue
        await createLedgerEntry(tx, {
          ...common, accountId, type: 'GOODS_CHARGE', appliesTo: 'GOODS',
          description: `Goods paid for you — ${receiving.receivingNumber} (${receiving.merchant.name})${sharedNote}`,
          debit: part.funded, credit: 0,
        })
      }
      for (const [m, amount] of merchantParts) {
        if (amount.lte(0)) continue
        await createLedgerEntry(tx, {
          ...common, accountId: merchantAccounts.get(m)!, type: 'GOODS_CHARGE',
          description: shared ? `Goods for ${customerParts.length} customer(s) (shared carton) — ${receiving.receivingNumber}` : `Goods for ${receiving.customer.name} — ${receiving.receivingNumber}`,
          debit: amount, credit: 0,
        })
      }

      for (const { part, accountId } of customerAccounts) {
        if (part.commission.lte(0)) continue
        await createLedgerEntry(tx, {
          ...common, accountId, type: 'COMMISSION', appliesTo: 'GOODS',
          description: `Commission ${plan.commissionPercent.toString()}% on goods we funded — ${receiving.receivingNumber}${sharedNote}`,
          debit: part.commission, credit: 0,
        })
      }

      // The fee for sending the money outside (percent chosen by the Admin): its own line on the account and the invoice.
      for (const { part, accountId } of customerAccounts) {
        if (part.transferFee.lte(0)) continue
        await createLedgerEntry(tx, {
          ...common, accountId, type: 'ADDITIONAL_FEE', appliesTo: 'GOODS',
          description: `Money transfer fee ${plan.transferFeePercent.toString()}% on goods we funded — ${receiving.receivingNumber}${sharedNote}`,
          debit: part.transferFee, credit: 0,
        })
      }

      if (plan.paidToMerchantNow.gt(0)) {
        if (!input.cashboxAccountId) {
          throw new AppError('CASHBOX_REQUIRED', 'Select the cashbox the merchant was paid from.', 422)
        }
        await assertInternalCashboxAccount(tx, input.cashboxAccountId, receiving.goodsCurrencyId, 'MERCHANT_PAID')
        await assertCashAvailable(tx, input.cashboxAccountId, plan.paidToMerchantNow, 'paying the merchant')
        await enforceApprovalThreshold(tx, { currencyId: receiving.goodsCurrencyId, amount: plan.paidToMerchantNow, canApprove: input.canApprove, actorId: input.createdById, what: 'A merchant payment', entityType: 'Receiving', entityId: receiving.id })
        const payment = await createLedgerEntry(tx, {
          ...common, accountId: merchantAccount.id, type: 'PAYMENT',
          description: `Paid to merchant — ${receiving.receivingNumber}`,
          debit: 0, credit: plan.paidToMerchantNow,
        })
        await createLedgerEntry(tx, {
          ...common, accountId: input.cashboxAccountId, type: 'PAYMENT', referenceId: payment.id,
          description: `Cash out — goods paid to ${receiving.merchant.name} (${receiving.receivingNumber})`,
          debit: 0, credit: plan.paidToMerchantNow,
        })
      }
    }

    const paid = plan.paidToMerchantNow
    const invoice = money(receiving.goodsInvoiceValue.toString())
    const updated = await tx.receiving.update({
      where: { id: receiving.id },
      data: {
        goodsResponsibility: plan.responsibility,
        goodsPostedAt: now,
        ...(plan.responsibility === 'COMPANY_ADVANCES'
          ? {
              goodsAmountPaid: paid.toString(),
              goodsPaymentStatus: paid.gte(plan.fundedAmount) ? 'PAID' : paid.gt(0) ? 'PARTIAL' : 'UNPAID',
              goodsFundedAmount: plan.fundedAmount.toString(),
              goodsCommissionRate: plan.commissionPercent.toString(),
              goodsCommissionAmount: plan.commission.toString(),
              goodsTransferFeeRate: plan.transferFeePercent.toString(),
              goodsTransferFeeAmount: plan.transferFee.toString(),
            }
          : {}),
      },
    })

    await writeAudit(tx, {
      userId: input.createdById,
      action: 'PAYMENT',
      entityType: 'Receiving',
      entityId: receiving.id,
      afterJson: {
        goodsResponsibility: plan.responsibility,
        funded: plan.fundedAmount.toFixed(2),
        paidByCustomerDirect: plan.paidByCustomerDirect.toFixed(2),
        commissionPercent: plan.commissionPercent.toString(),
        commission: plan.commission.toFixed(2),
        transferFeePercent: plan.transferFeePercent.toString(),
        transferFee: plan.transferFee.toFixed(2),
        paidToMerchantNow: paid.toFixed(2),
        ...(lineSplit.length ? { sharedSplit: lineSplit.map((x) => ({ lineId: x.lineId, customerId: x.customerId, value: x.value.toFixed(2), funded: x.funded.toFixed(2), commission: x.commission.toFixed(2) })) } : {}),
      },
    })
    // Funded goods are charges a deposit pays first (goods before shipping), so what is left at the door can change.
    if (plan.responsibility === 'COMPANY_ADVANCES') await refreshDeliveryPaymentStatuses(tx, customerParts.map((p) => p.customerId))
    return updated
  })
}
