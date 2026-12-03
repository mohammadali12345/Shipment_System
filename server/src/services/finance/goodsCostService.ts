import type { PrismaClient, Prisma } from '@prisma/client'
import { writeAudit } from '../../middleware/auth.js'
import { AppError } from '../../utils/errors.js'
import { money } from '../../utils/decimal.js'
import { createLedgerEntry, ensureCustomerAccount, ensureMerchantAccount } from './ledger.js'
import { financialTransaction, lockRow } from './concurrency.js'
import { nextNumber } from '../numberSequence.js'
import { refreshDeliveryPaymentStatuses } from '../customer/paymentStatusRefresh.js'

/**
 * Additional goods cost (3 Dec 2026): the merchant's real price was higher than the goods value recorded on a carton the
 * company funds. Posted once, as two legs referencing the adjustment (a reversal of the goods funding takes them too):
 *  - the line's customer is charged the extra as goods (GOODS_CHARGE, appliesTo GOODS) — no commission is added;
 *  - the merchant is owed the extra (GOODS_CHARGE on the merchant account).
 * On a shared carton the extra belongs to one customer's own line only — another customer is never charged for it.
 * The legs carry `gca:<adjustment id>:…` keys so a single adjustment can be reversed on its own.
 */
export const adjustmentKey = (id: string, leg: 'customer' | 'merchant') => `gca:${id}:${leg}`

export async function addGoodsCostAdjustment(
  prisma: PrismaClient,
  receivingId: string,
  input: { amount: string; reason: string; reference?: string | null; receivingLineId?: string | null; merchantId?: string | null; createdById: string; clientMutationId?: string | null },
) {
  return financialTransaction(prisma, async (tx) => {
    if (input.clientMutationId) {
      const done = await tx.goodsCostAdjustment.findUnique({ where: { clientMutationId: input.clientMutationId } })
      if (done) return done
    }
    await lockRow(tx, 'receivings', receivingId)
    const receiving = await tx.receiving.findUnique({ where: { id: receivingId }, include: { merchant: true, lines: { orderBy: { sortOrder: 'asc' } } } })
    if (!receiving) throw new AppError('RECEIVING_NOT_FOUND', 'Receiving not found.', 404)
    if (!receiving.goodsPostedAt || receiving.goodsResponsibility !== 'COMPANY_ADVANCES') {
      throw new AppError('GOODS_NOT_FUNDED', 'An additional goods cost applies only to goods the company funds, after the goods money is confirmed.', 422)
    }
    const amount = money(input.amount)
    if (amount.lte(0)) throw new AppError('INVALID_AMOUNT', 'The additional cost must be greater than zero.', 422)
    const reason = input.reason?.trim() ?? ''
    if (reason.length < 3) throw new AppError('REASON_REQUIRED', 'Write why the goods cost more (at least 3 characters).', 422)

    const shared = receiving.lines.length > 0 && new Set(receiving.lines.map((l) => l.customerId)).size > 1
    const line = input.receivingLineId ? receiving.lines.find((l) => l.id === input.receivingLineId) : null
    if (input.receivingLineId && !line) throw new AppError('LINE_NOT_FOUND', 'That goods line is not on this receiving.', 422)
    if (shared && !line) throw new AppError('LINE_REQUIRED', 'This carton is shared by several customers. Choose the goods line the extra cost belongs to.', 422)
    const customerId = line?.customerId ?? receiving.customerId
    const merchantId = input.merchantId ?? line?.merchantId ?? receiving.merchantId
    const cartonMerchants = new Set([receiving.merchantId, ...receiving.lines.map((l) => l.merchantId).filter((m): m is string => Boolean(m))])
    if (!cartonMerchants.has(merchantId)) throw new AppError('MERCHANT_NOT_ON_RECEIVING', 'The merchant must be one of the merchants of this carton.', 422)

    const currencyId = receiving.goodsCurrencyId
    const customerAccount = await ensureCustomerAccount(tx, customerId, currencyId).catch(() => {
      throw new AppError('ACCOUNT_CURRENCY_MISMATCH', 'This customer has an account in another currency.', 409)
    })
    const merchantAccount = await ensureMerchantAccount(tx, merchantId, currencyId)
    if (merchantAccount.currencyId !== currencyId) throw new AppError('ACCOUNT_CURRENCY_MISMATCH', 'This merchant has an account in another currency.', 409)
    const merchant = merchantId === receiving.merchantId ? receiving.merchant : await tx.merchant.findUniqueOrThrow({ where: { id: merchantId } })

    const adjustmentNumber = await nextNumber(tx, 'goods_cost_adjustment', 'GCA-', 4)
    const row = await tx.goodsCostAdjustment.create({
      data: {
        adjustmentNumber, receivingId, receivingLineId: line?.id ?? null, customerId, merchantId, currencyId,
        amount: amount.toString(), reason, reference: input.reference?.trim() || null, createdById: input.createdById,
        clientMutationId: input.clientMutationId ?? null,
      },
    })
    const now = new Date()
    // MANUAL + the adjustment id: the receiving's own goods charge is unique per account (index ux_ledger_goods_and_commission).
    const common = { referenceType: 'MANUAL' as const, referenceId: row.id, currencyId, occurredAt: now, createdById: input.createdById }
    await createLedgerEntry(tx, {
      ...common, accountId: customerAccount.id, type: 'GOODS_CHARGE', appliesTo: 'GOODS', clientMutationId: adjustmentKey(row.id, 'customer'),
      description: `Additional goods cost ${adjustmentNumber} — ${receiving.receivingNumber} (${merchant.name}): ${reason}`,
      debit: amount, credit: 0,
    })
    await createLedgerEntry(tx, {
      ...common, accountId: merchantAccount.id, type: 'GOODS_CHARGE', clientMutationId: adjustmentKey(row.id, 'merchant'),
      description: `Additional goods cost ${adjustmentNumber} — ${receiving.receivingNumber}${input.reference ? ` (ref ${input.reference.trim()})` : ''}`,
      debit: amount, credit: 0,
    })
    await writeAudit(tx, { userId: input.createdById, action: 'CREATE', entityType: 'GoodsCostAdjustment', entityId: row.id, afterJson: row })
    await refreshDeliveryPaymentStatuses(tx, [customerId])
    return row
  })
}

/** Ledger legs of one adjustment (for the reversal service). */
export async function adjustmentEntries(tx: Prisma.TransactionClient, id: string) {
  return tx.ledgerEntry.findMany({ where: { clientMutationId: { in: [adjustmentKey(id, 'customer'), adjustmentKey(id, 'merchant')] } }, orderBy: { entryNumber: 'asc' } })
}

export async function listGoodsCostAdjustments(prisma: PrismaClient, receivingId: string) {
  return prisma.goodsCostAdjustment.findMany({ where: { receivingId }, orderBy: { createdAt: 'asc' } })
}
