import type { GoodsResponsibility, PrismaClient } from '@prisma/client'
import { writeAudit } from '../../middleware/auth.js'
import { AppError } from '../../utils/errors.js'
import { d, money } from '../../utils/decimal.js'
import { assertInternalCashboxAccount } from './cashbox.js'
import { planGoodsPosting } from './goodsPlan.js'
import { createLedgerEntry, ensureCustomerAccount, ensureMerchantAccount } from './ledger.js'
import { financialTransaction, lockRow } from './concurrency.js'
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
      include: { customer: true, merchant: true },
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
      companyPaidNow: input.companyPaidNow ? money(input.companyPaidNow) : null,
      alreadyPosted: receiving.goodsPostedAt != null,
    })
    const now = new Date()

    if (plan.responsibility === 'COMPANY_ADVANCES') {
      const customerAccount = await ensureCustomerAccount(tx, receiving.customerId, receiving.goodsCurrencyId).catch(() => {
        throw new AppError(
          'ACCOUNT_CURRENCY_MISMATCH',
          'This customer already has an account in another currency, so goods in this currency cannot be added to it.',
          409,
        )
      })
      const merchantAccount = await ensureMerchantAccount(tx, receiving.merchantId, receiving.goodsCurrencyId)
      if (merchantAccount.currencyId !== receiving.goodsCurrencyId) {
        throw new AppError(
          'ACCOUNT_CURRENCY_MISMATCH',
          'This merchant already has an account in another currency, so goods in this currency cannot be added to it.',
          409,
        )
      }

      const common = { referenceType: 'RECEIVING' as const, referenceId: receiving.id, currencyId: receiving.goodsCurrencyId, occurredAt: now, createdById: input.createdById }
      await createLedgerEntry(tx, {
        ...common, accountId: customerAccount.id, type: 'GOODS_CHARGE', appliesTo: 'GOODS',
        description: `Goods paid for you — ${receiving.receivingNumber} (${receiving.merchant.name})`,
        debit: plan.customerCharge, credit: 0,
      })
      await createLedgerEntry(tx, {
        ...common, accountId: merchantAccount.id, type: 'GOODS_CHARGE',
        description: `Goods for ${receiving.customer.name} — ${receiving.receivingNumber}`,
        debit: plan.merchantPayable, credit: 0,
      })

      if (plan.commission.gt(0)) {
        await createLedgerEntry(tx, {
          ...common, accountId: customerAccount.id, type: 'COMMISSION', appliesTo: 'GOODS',
          description: `Commission ${plan.commissionPercent.toString()}% on goods we funded — ${receiving.receivingNumber}`,
          debit: plan.commission, credit: 0,
        })
      }

      if (plan.paidToMerchantNow.gt(0)) {
        if (!input.cashboxAccountId) {
          throw new AppError('CASHBOX_REQUIRED', 'Select the cashbox the merchant was paid from.', 422)
        }
        await assertInternalCashboxAccount(tx, input.cashboxAccountId, receiving.goodsCurrencyId)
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
        paidToMerchantNow: paid.toFixed(2),
      },
    })
    return updated
  })
}
