import { createLossExpense } from './lossExpense.js'
import type { GoodsRefundMethod, GoodsRefundStatus, GoodsReturnStatus, Prisma, PrismaClient } from '@prisma/client'
import { writeAudit } from '../../middleware/auth.js'
import { AppError } from '../../utils/errors.js'
import { Decimal, d, money } from '../../utils/decimal.js'
import { nextNumber } from '../numberSequence.js'
import { refreshDeliveryPaymentStatuses } from '../customer/paymentStatusRefresh.js'
import { assertInternalCashboxAccount } from './cashbox.js'
import { financialTransaction, lockRow, lockRows } from './concurrency.js'
import { isSharedReceiving, postedSharedShares } from './goodsPlan.js'
import { createLedgerEntry, ensureCustomerAccount, ensureMerchantAccount } from './ledger.js'

/**
 * Merchant goods returns and refunds (owner decisions 26 Nov 2026 — docs/acceptance-audit/GOODS_RETURN_DECISIONS.md).
 *
 *  - A return is recorded on a whole receiving, or on one line of a shared carton (that line's customer and merchant
 *    only). Full or partial: the goods value returned can never exceed the value not already returned.
 *  - The physical return (REQUESTED → SENT_BACK → RECEIVED_BY_MERCHANT / REJECTED_BY_MERCHANT, or CANCELLED) is tracked
 *    apart from the money.
 *  - Goods the customer paid the merchant directly: physical tracking only, no company money (D3).
 *  - Goods the company funded: Admin/Owner approves the returned value. The customer's refund is the company-funded
 *    share of it (approved × funded / value, D4) plus the same share of the commission.
 *  - Nothing is credited at approval. The customer is credited only when the merchant actually settles (D2): by a
 *    deduction from what the company still owes that merchant (never below zero), or by cash into a cashbox. A return
 *    alone never means the merchant has repaid.
 *  - If the merchant refuses or never repays, the claim stays open until Admin/Owner decides, with a reason, case by
 *    case (D1): the company absorbs the unrecovered part (customer credited, no merchant money), or the customer bears
 *    it (nothing credited).
 *  - Refinements (owner decisions 26 Nov 2026, second round):
 *    1. Commission is earned: it is given back only with money actually credited (never when the customer bears it).
 *    2. Admin/Owner approve; Finance may record the merchant's settlement once approved (fully audited).
 *    3. Admin/Owner may re-open a wrong "customer bears it" decision, with a reason; the history is kept in the audit.
 *    4. A merchant settlement needs the goods confirmed as received by the merchant, unless Admin/Owner records an
 *       explicit exception with a reason.
 *  - Original goods charges, commissions and invoices are never changed. Every settlement is its own ledger entries
 *    (reference GOODS_RETURN → the settlement), reversed only through the audited reversal (Admin/Owner).
 */

type Db = Prisma.TransactionClient | PrismaClient
type Tx = Prisma.TransactionClient
export const GOODS_REFUND_ROLES = ['ADMIN', 'OWNER'] as const
/** May record a merchant settlement on an approved refund (refinement 2). */
export const GOODS_SETTLEMENT_ROLES = ['ADMIN', 'OWNER', 'FINANCE'] as const

const zero = () => money(0)
const isRefundRole = (role: string) => (GOODS_REFUND_ROLES as readonly string[]).includes(role)
const requireRefundRole = (role: string, what: string) => {
  if (!isRefundRole(role)) throw new AppError('FORBIDDEN', `Only the Admin or the Owner can ${what}.`, 403)
}
const cleanReason = (text: string | undefined, label = 'reason') => {
  const r = (text ?? '').trim()
  if (r.length < 5) throw new AppError('REASON_REQUIRED', `Write the ${label} (at least 5 characters).`, 422)
  if (r.length > 300) throw new AppError('REASON_TOO_LONG', `The ${label} is too long (300 characters at most).`, 422)
  return r
}

/** Returns that still count against the goods value (not cancelled, refund not rejected). */
const ACTIVE_REFUND: GoodsRefundStatus[] = ['NOT_APPLICABLE', 'PENDING_APPROVAL', 'APPROVED', 'PARTLY_SETTLED', 'SETTLED', 'CLOSED_COMPANY_ABSORBED', 'CLOSED_CUSTOMER_BEARS']
const OPEN_CLAIM: GoodsRefundStatus[] = ['APPROVED', 'PARTLY_SETTLED']

const PHYSICAL_NEXT: Record<GoodsReturnStatus, GoodsReturnStatus[]> = {
  REQUESTED: ['SENT_BACK', 'CANCELLED'],
  SENT_BACK: ['RECEIVED_BY_MERCHANT', 'REJECTED_BY_MERCHANT', 'CANCELLED'],
  RECEIVED_BY_MERCHANT: ['CANCELLED'],
  REJECTED_BY_MERCHANT: ['SENT_BACK', 'CANCELLED'],
  CANCELLED: [],
}

interface Basis {
  lineId: string | null
  customerId: string
  merchantId: string
  currencyId: string
  value: Decimal
  funded: Decimal
  commission: Decimal
}

/** The goods being returned: their customer, merchant, value, company-funded part and commission. */
async function basisFor(tx: Tx, receivingId: string, lineId: string | null | undefined): Promise<Basis & { receivingNumber: string; merchantName: string }> {
  const r = await tx.receiving.findUnique({
    where: { id: receivingId },
    include: { merchant: { select: { name: true } }, lines: { orderBy: { sortOrder: 'asc' } } },
  })
  if (!r) throw new AppError('RECEIVING_NOT_FOUND', 'Receiving not found.', 404)
  if (r.noGoodsValue) throw new AppError('NO_GOODS_VALUE', 'This receiving has no goods value, so there is nothing to return for money.', 422)
  if (!r.goodsPostedAt || !r.goodsResponsibility) {
    throw new AppError('GOODS_NOT_CONFIRMED', 'Confirm who pays the merchant for these goods first, then record the return.', 422)
  }
  const company = r.goodsResponsibility === 'COMPANY_ADVANCES'
  if (isSharedReceiving(r)) {
    if (!lineId) throw new AppError('LINE_REQUIRED', 'This carton is shared. Choose the customer line whose goods are returned.', 422)
    const line = r.lines.find((l) => l.id === lineId)
    if (!line) throw new AppError('LINE_NOT_FOUND', 'That line does not belong to this receiving.', 404)
    if (line.noGoodsValue || d(line.goodsInvoiceValue).lte(0)) throw new AppError('NO_GOODS_VALUE', 'This line has no goods value.', 422)
    const share = company ? postedSharedShares(r)?.find((x) => x.lineId === line.id) : undefined
    return {
      lineId: line.id, customerId: line.customerId, merchantId: line.merchantId ?? r.merchantId, currencyId: r.goodsCurrencyId,
      value: money(line.goodsInvoiceValue.toString()),
      funded: share ? money(share.funded) : zero(),
      commission: share ? money(share.commission) : zero(),
      receivingNumber: r.receivingNumber,
      merchantName: r.merchant.name,
    }
  }
  if (lineId && !(r.lines.length === 1 && r.lines[0].id === lineId)) {
    throw new AppError('LINE_NOT_ALLOWED', 'This receiving is not shared. Record the return on the whole receiving.', 422)
  }
  return {
    lineId: null, customerId: r.customerId, merchantId: r.merchantId, currencyId: r.goodsCurrencyId,
    value: money(r.goodsInvoiceValue.toString()),
    funded: company ? money((r.goodsFundedAmount ?? r.goodsInvoiceValue).toString()) : zero(),
    commission: company ? money(r.goodsCommissionAmount?.toString() ?? '0') : zero(),
    receivingNumber: r.receivingNumber,
    merchantName: r.merchant.name,
  }
}

/** Settled goods and commission on a return (settlements not reversed). */
async function settledOn(tx: Db, goodsReturnId: string) {
  const rows = await tx.goodsReturnSettlement.findMany({ where: { goodsReturnId, reversedAt: null } })
  return {
    goods: money(rows.reduce((t, s) => t.plus(s.goodsAmount.toString()), d(0))),
    commission: money(rows.reduce((t, s) => t.plus(s.commissionAmount.toString()), d(0))),
    rows,
  }
}

const sameBasis = (receivingId: string, lineId: string | null) => ({ receivingId, receivingLineId: lineId })

export async function createGoodsReturn(
  prisma: PrismaClient,
  input: { receivingId: string; receivingLineId?: string | null; returnedValue: string; pieces?: number | null; reason: string; actorId: string; clientMutationId?: string },
) {
  const reason = cleanReason(input.reason)
  const returned = money(input.returnedValue)
  if (returned.lte(0)) throw new AppError('INVALID_AMOUNT', 'The goods value returned must be greater than zero.', 422)
  return financialTransaction(prisma, async (tx) => {
    if (input.clientMutationId) {
      const done = await tx.goodsReturn.findUnique({ where: { clientMutationId: input.clientMutationId } })
      if (done) {
        if (done.receivingId !== input.receivingId) throw new AppError('DUPLICATE_REQUEST_ID', 'This request id was already used for something else.', 409)
        return (await listGoodsReturns(tx, { ids: [done.id] }))[0]
      }
    }
    await lockRow(tx, 'receivings', input.receivingId)
    const basis = await basisFor(tx, input.receivingId, input.receivingLineId)
    const others = await tx.goodsReturn.findMany({ where: { ...sameBasis(input.receivingId, basis.lineId), physicalStatus: { not: 'CANCELLED' }, refundStatus: { in: ACTIVE_REFUND } } })
    const used = money(others.reduce((t, o) => t.plus((o.approvedValue ?? o.returnedValue).toString()), d(0)))
    const left = money(basis.value.minus(used))
    if (returned.gt(left)) {
      throw new AppError(
        'RETURN_EXCEEDS_GOODS',
        left.lte(0)
          ? `All the goods value here (${basis.value.toFixed(2)}) is already returned.`
          : `At most ${left.toFixed(2)} of goods value can still be returned here (goods ${basis.value.toFixed(2)}, already returned ${used.toFixed(2)}).`,
        422,
      )
    }
    const returnNumber = await nextNumber(tx, 'goods_return', 'GR-', 4)
    const row = await tx.goodsReturn.create({
      data: {
        returnNumber, receivingId: input.receivingId, receivingLineId: basis.lineId, customerId: basis.customerId, merchantId: basis.merchantId,
        currencyId: basis.currencyId, basisValue: basis.value.toString(), basisFunded: basis.funded.toString(), basisCommission: basis.commission.toString(),
        returnedValue: returned.toString(), pieces: input.pieces ?? null, reason,
        refundStatus: basis.funded.gt(0) ? 'PENDING_APPROVAL' : 'NOT_APPLICABLE',
        createdById: input.actorId, clientMutationId: input.clientMutationId,
      },
    })
    await writeAudit(tx, {
      userId: input.actorId, action: 'CREATE', entityType: 'GoodsReturn', entityId: row.id,
      afterJson: { returnNumber, receivingId: row.receivingId, receivingLineId: row.receivingLineId, customerId: row.customerId, merchantId: row.merchantId, returnedValue: returned.toFixed(2), basisValue: basis.value.toFixed(2), basisFunded: basis.funded.toFixed(2), basisCommission: basis.commission.toFixed(2), refundStatus: row.refundStatus, reason },
    })
    return (await listGoodsReturns(tx, { ids: [row.id] }))[0]
  })
}

/** Moves the physical return on (sent back, received or refused by the merchant, cancelled). Never touches money. */
export async function updateGoodsReturnPhysical(prisma: PrismaClient, input: { id: string; status: GoodsReturnStatus; note?: string; actorId: string }) {
  return financialTransaction(prisma, async (tx) => {
    const first = await tx.goodsReturn.findUnique({ where: { id: input.id } })
    if (!first) throw new AppError('NOT_FOUND', 'Goods return not found.', 404)
    await lockRow(tx, 'receivings', first.receivingId)
    const gr = await tx.goodsReturn.findUniqueOrThrow({ where: { id: input.id } })
    if (gr.physicalStatus === input.status) return (await listGoodsReturns(tx, { ids: [gr.id] }))[0]
    if (!PHYSICAL_NEXT[gr.physicalStatus].includes(input.status)) {
      throw new AppError('INVALID_STATUS_CHANGE', `A return that is ${gr.physicalStatus.toLowerCase().replace(/_/g, ' ')} cannot become ${input.status.toLowerCase().replace(/_/g, ' ')}.`, 422)
    }
    if (input.status === 'CANCELLED') {
      if (!['NOT_APPLICABLE', 'PENDING_APPROVAL', 'REJECTED'].includes(gr.refundStatus)) {
        throw new AppError('REFUND_IN_PROGRESS', 'This return has an approved refund. Settle, close or reverse the refund first; a return with a refund decision cannot be cancelled.', 422)
      }
      cleanReason(input.note, 'reason for cancelling')
    }
    const updated = await tx.goodsReturn.update({ where: { id: gr.id }, data: { physicalStatus: input.status } })
    await writeAudit(tx, {
      userId: input.actorId, action: 'STATUS_CHANGE', entityType: 'GoodsReturn', entityId: gr.id,
      beforeJson: { physicalStatus: gr.physicalStatus }, afterJson: { physicalStatus: updated.physicalStatus, note: input.note?.trim() || null },
    })
    return (await listGoodsReturns(tx, { ids: [gr.id] }))[0]
  })
}

/** Admin/Owner approves (all or part of the returned value) or rejects the refund. Posts nothing (D2). */
export async function decideGoodsRefund(
  prisma: PrismaClient,
  input: { id: string; approve: boolean; approvedValue?: string; note: string; actorId: string; actorRole: string },
) {
  requireRefundRole(input.actorRole, 'approve or reject a goods refund')
  const note = cleanReason(input.note, input.approve ? 'approval note' : 'reason for rejecting')
  return financialTransaction(prisma, async (tx) => {
    const first = await tx.goodsReturn.findUnique({ where: { id: input.id } })
    if (!first) throw new AppError('NOT_FOUND', 'Goods return not found.', 404)
    await lockRow(tx, 'receivings', first.receivingId)
    const gr = await tx.goodsReturn.findUniqueOrThrow({ where: { id: input.id } })
    if (gr.refundStatus === 'NOT_APPLICABLE') throw new AppError('NO_COMPANY_MONEY', 'The customer paid the merchant directly for these goods. The merchant refunds the customer; the company records no money.', 422)
    if (gr.refundStatus !== 'PENDING_APPROVAL') throw new AppError('ALREADY_DECIDED', 'This refund has already been decided.', 409)
    if (gr.physicalStatus === 'CANCELLED') throw new AppError('RETURN_CANCELLED', 'This return was cancelled.', 422)
    const now = new Date()
    let data: Prisma.GoodsReturnUpdateInput
    if (!input.approve) {
      data = { refundStatus: 'REJECTED', decidedById: input.actorId, decidedAt: now, decisionNote: note }
    } else {
      const approved = money(input.approvedValue ?? gr.returnedValue.toString())
      if (approved.lte(0)) throw new AppError('INVALID_AMOUNT', 'The approved value must be greater than zero.', 422)
      if (approved.gt(gr.returnedValue.toString())) throw new AppError('APPROVAL_EXCEEDS_RETURN', `At most the returned value (${money(gr.returnedValue.toString()).toFixed(2)}) can be approved.`, 422)
      const value = money(gr.basisValue.toString()), funded = money(gr.basisFunded.toString()), commission = money(gr.basisCommission.toString())
      // What other approved returns on the same goods already refund: the shares never add up to more than was funded.
      const others = await tx.goodsReturn.findMany({ where: { ...sameBasis(gr.receivingId, gr.receivingLineId), id: { not: gr.id }, refundGoods: { not: null }, refundStatus: { in: ACTIVE_REFUND }, physicalStatus: { not: 'CANCELLED' } } })
      const otherValue = others.reduce((t, o) => t.plus((o.approvedValue ?? 0).toString()), d(0))
      const otherGoods = money(others.reduce((t, o) => t.plus((o.refundGoods ?? 0).toString()), d(0)))
      const otherCommission = money(others.reduce((t, o) => t.plus((o.refundCommission ?? 0).toString()), d(0)))
      const lastPart = otherValue.plus(approved).gte(value)
      let goods = lastPart ? money(funded.minus(otherGoods)) : money(approved.times(funded).dividedBy(value))
      let comm = lastPart ? money(commission.minus(otherCommission)) : money(approved.times(commission).dividedBy(value))
      if (goods.gt(funded.minus(otherGoods))) goods = money(funded.minus(otherGoods))
      if (comm.gt(commission.minus(otherCommission))) comm = money(commission.minus(otherCommission))
      if (goods.lt(0)) goods = zero()
      if (comm.lt(0)) comm = zero()
      data = { refundStatus: 'APPROVED', approvedValue: approved.toString(), refundGoods: goods.toString(), refundCommission: comm.toString(), decidedById: input.actorId, decidedAt: now, decisionNote: note }
    }
    const updated = await tx.goodsReturn.update({ where: { id: gr.id }, data })
    await writeAudit(tx, {
      userId: input.actorId, action: 'APPROVAL', entityType: 'GoodsReturn', entityId: gr.id,
      beforeJson: { refundStatus: gr.refundStatus },
      afterJson: { refundStatus: updated.refundStatus, approvedValue: updated.approvedValue?.toString() ?? null, refundGoods: updated.refundGoods?.toString() ?? null, refundCommission: updated.refundCommission?.toString() ?? null, note },
    })
    return (await listGoodsReturns(tx, { ids: [gr.id] }))[0]
  })
}

/**
 * Records money the merchant actually gave back (D2), and credits the customer for exactly that part (with the same
 * share of the commission). DEDUCTION: off what the company still owes the merchant, never below zero. CASH: into a
 * cashbox. Admin/Owner only.
 */
export async function settleGoodsRefund(
  prisma: PrismaClient,
  input: { id: string; method: 'MERCHANT_DEDUCTION' | 'MERCHANT_CASH'; amount: string; cashboxAccountId?: string; note?: string; physicalException?: boolean; actorId: string; actorRole: string; clientMutationId?: string },
) {
  if (!(GOODS_SETTLEMENT_ROLES as readonly string[]).includes(input.actorRole)) {
    throw new AppError('FORBIDDEN', 'Only the Admin, the Owner or Finance can record a goods refund from the merchant.', 403)
  }
  if (input.physicalException && !isRefundRole(input.actorRole)) {
    throw new AppError('FORBIDDEN', 'Only the Admin or the Owner can record a refund before the merchant has received the goods.', 403)
  }
  const exceptionReason = input.physicalException ? cleanReason(input.note, 'reason for settling before the merchant received the goods') : null
  const amount = money(input.amount)
  if (amount.lte(0)) throw new AppError('INVALID_AMOUNT', 'The amount must be greater than zero.', 422)
  return financialTransaction(prisma, async (tx) => {
    if (input.clientMutationId) {
      const done = await tx.goodsReturnSettlement.findUnique({ where: { clientMutationId: input.clientMutationId } })
      if (done) {
        if (done.goodsReturnId !== input.id) throw new AppError('DUPLICATE_REQUEST_ID', 'This request id was already used for something else.', 409)
        return (await listGoodsReturns(tx, { ids: [done.goodsReturnId] }))[0]
      }
    }
    const first = await tx.goodsReturn.findUnique({ where: { id: input.id } })
    if (!first) throw new AppError('NOT_FOUND', 'Goods return not found.', 404)
    await lockRow(tx, 'receivings', first.receivingId)
    const gr = await tx.goodsReturn.findUniqueOrThrow({ where: { id: input.id }, include: { merchant: true, receiving: { select: { receivingNumber: true } } } })
    if (!OPEN_CLAIM.includes(gr.refundStatus)) {
      throw new AppError('REFUND_NOT_OPEN', gr.refundStatus === 'PENDING_APPROVAL' ? 'The refund must be approved by the Admin or the Owner first.' : 'This refund is not open (it is settled, closed, rejected or not company money).', 422)
    }
    if (gr.physicalStatus !== 'RECEIVED_BY_MERCHANT' && !input.physicalException) {
      throw new AppError(
        'GOODS_NOT_AT_MERCHANT',
        'Confirm first that the returned goods reached the merchant. Only the Admin or the Owner can record a refund before that, as an exception with a reason.',
        422,
      )
    }
    const settled = await settledOn(tx, gr.id)
    const refundGoods = money(gr.refundGoods!.toString()), refundCommission = money(gr.refundCommission!.toString())
    const outstanding = money(refundGoods.minus(settled.goods))
    if (amount.gt(outstanding)) {
      throw new AppError('REFUND_EXCEEDS_CLAIM', `At most ${outstanding.toFixed(2)} is still to be refunded on this return (refund ${refundGoods.toFixed(2)}, already settled ${settled.goods.toFixed(2)}).`, 422)
    }
    const commLeft = money(refundCommission.minus(settled.commission))
    let commission = amount.equals(outstanding) ? commLeft : money(refundCommission.times(amount).dividedBy(refundGoods))
    if (commission.gt(commLeft)) commission = commLeft

    const customerAccount = await ensureCustomerAccount(tx, gr.customerId, gr.currencyId)
    const merchantAccount = input.method === 'MERCHANT_DEDUCTION' ? await ensureMerchantAccount(tx, gr.merchantId, gr.currencyId) : null
    if (merchantAccount && merchantAccount.currencyId !== gr.currencyId) throw new AppError('ACCOUNT_CURRENCY_MISMATCH', 'The merchant account is in another currency.', 409)
    if (input.method === 'MERCHANT_CASH') {
      if (!input.cashboxAccountId) throw new AppError('CASHBOX_REQUIRED', 'Select the cashbox the merchant paid into.', 422)
      await assertInternalCashboxAccount(tx, input.cashboxAccountId, gr.currencyId)
    }
    await lockRows(tx, 'accounts', [customerAccount.id, merchantAccount?.id ?? input.cashboxAccountId!])
    if (merchantAccount) {
      const agg = await tx.ledgerEntry.aggregate({ where: { accountId: merchantAccount.id }, _sum: { debit: true, credit: true } })
      const owed = money(d(agg._sum.debit?.toString() ?? '0').minus(agg._sum.credit?.toString() ?? '0'))
      if (amount.gt(owed)) {
        throw new AppError(
          'MERCHANT_BALANCE_TOO_LOW',
          owed.lte(0)
            ? `The company owes ${gr.merchant.name} nothing now, so nothing can be deducted. The merchant must pay the refund in cash.`
            : `The company owes ${gr.merchant.name} only ${owed.toFixed(2)}, so at most that can be deducted. The rest must be paid in cash.`,
          422,
        )
      }
    }

    const now = new Date()
    const settlementNumber = await nextNumber(tx, 'goods_return_settlement', 'GRS-', 4)
    const settlement = await tx.goodsReturnSettlement.create({
      data: { settlementNumber, goodsReturnId: gr.id, method: input.method, goodsAmount: amount.toString(), commissionAmount: commission.toString(), cashboxAccountId: input.method === 'MERCHANT_CASH' ? input.cashboxAccountId : null, note: input.note?.trim() || null, occurredAt: now, createdById: input.actorId, clientMutationId: input.clientMutationId },
    })
    const common = { referenceType: 'GOODS_RETURN' as const, referenceId: settlement.id, currencyId: gr.currencyId, occurredAt: now, createdById: input.actorId }
    const label = `${gr.returnNumber} (${gr.receiving.receivingNumber})`
    if (merchantAccount) {
      await createLedgerEntry(tx, { ...common, accountId: merchantAccount.id, type: 'ADJUSTMENT', description: `Returned goods ${label} — refund deducted from what we owe`, debit: 0, credit: amount })
    } else {
      await createLedgerEntry(tx, { ...common, accountId: input.cashboxAccountId!, type: 'REPAYMENT', description: `Cash in — ${gr.merchant.name} refunded returned goods ${label}`, debit: amount, credit: 0 })
    }
    await postCustomerRefund(tx, { ...common, accountId: customerAccount.id, label, goods: amount, commission, how: merchantAccount ? 'deducted from the merchant' : 'refunded by the merchant' })
    const after = money(settled.goods.plus(amount))
    await tx.goodsReturn.update({ where: { id: gr.id }, data: { refundStatus: after.gte(refundGoods) ? 'SETTLED' : 'PARTLY_SETTLED' } })
    await writeAudit(tx, {
      userId: input.actorId, action: 'PAYMENT', entityType: 'GoodsReturn', entityId: gr.id,
      afterJson: { settlementNumber, settlementId: settlement.id, method: input.method, actorRole: input.actorRole, physicalStatus: gr.physicalStatus, physicalException: exceptionReason ? { reason: exceptionReason } : null, goods: amount.toFixed(2), commission: commission.toFixed(2), cashboxAccountId: settlement.cashboxAccountId, settledGoodsAfter: after.toFixed(2), refundGoods: refundGoods.toFixed(2) },
    })
    await refreshDeliveryPaymentStatuses(tx, [gr.customerId])
    return (await listGoodsReturns(tx, { ids: [gr.id] }))[0]
  })
}

async function postCustomerRefund(tx: Tx, x: { accountId: string; referenceType: 'GOODS_RETURN'; referenceId: string; currencyId: string; occurredAt: Date; createdById: string; label: string; goods: Decimal; commission: Decimal; how: string }) {
  const base = { accountId: x.accountId, referenceType: x.referenceType, referenceId: x.referenceId, currencyId: x.currencyId, occurredAt: x.occurredAt, createdById: x.createdById, type: 'ADJUSTMENT' as const, appliesTo: 'GOODS' as const, debit: 0 }
  if (x.goods.gt(0)) await createLedgerEntry(tx, { ...base, description: `Goods refund — returned goods ${x.label}, ${x.how}`, credit: x.goods })
  if (x.commission.gt(0)) await createLedgerEntry(tx, { ...base, description: `Commission refund — returned goods ${x.label}`, credit: x.commission })
}

/**
 * Case-by-case decision when the merchant refuses or never repays (D1), Admin/Owner with a reason.
 * COMPANY_ABSORBS: the customer is credited the unrecovered part now (no merchant money, no cash): a company write-off.
 * CUSTOMER_BEARS: nothing is credited for the unrecovered part; the claim is closed.
 */
export async function closeGoodsRefund(prisma: PrismaClient, input: { id: string; decision: 'COMPANY_ABSORBS' | 'CUSTOMER_BEARS'; reason: string; actorId: string; actorRole: string }) {
  requireRefundRole(input.actorRole, 'decide who bears an unrecovered goods refund')
  const reason = cleanReason(input.reason)
  return financialTransaction(prisma, async (tx) => {
    const first = await tx.goodsReturn.findUnique({ where: { id: input.id } })
    if (!first) throw new AppError('NOT_FOUND', 'Goods return not found.', 404)
    await lockRow(tx, 'receivings', first.receivingId)
    const gr = await tx.goodsReturn.findUniqueOrThrow({ where: { id: input.id }, include: { receiving: { select: { receivingNumber: true } } } })
    if (!OPEN_CLAIM.includes(gr.refundStatus)) throw new AppError('REFUND_NOT_OPEN', 'Only an approved refund that is not fully settled can be closed this way.', 422)
    const settled = await settledOn(tx, gr.id)
    const goods = money(d(gr.refundGoods!.toString()).minus(settled.goods))
    const commission = money(d(gr.refundCommission!.toString()).minus(settled.commission))
    const now = new Date()
    let settlementId: string | null = null
    if (input.decision === 'COMPANY_ABSORBS' && (goods.gt(0) || commission.gt(0))) {
      const customerAccount = await ensureCustomerAccount(tx, gr.customerId, gr.currencyId)
      await lockRow(tx, 'accounts', customerAccount.id)
      const settlementNumber = await nextNumber(tx, 'goods_return_settlement', 'GRS-', 4)
      const s = await tx.goodsReturnSettlement.create({
        data: { settlementNumber, goodsReturnId: gr.id, method: 'COMPANY_WRITE_OFF', goodsAmount: goods.toString(), commissionAmount: commission.toString(), note: reason, occurredAt: now, createdById: input.actorId },
      })
      settlementId = s.id
      // X1a: the goods money the company absorbs is a company loss (the commission part is a commission refund).
      await createLossExpense(tx, { category: 'GOODS_REFUND_WRITE_OFF', amount: goods, currencyId: gr.currencyId, description: `Goods refund written off - ${gr.returnNumber} (${gr.receiving.receivingNumber}): ${reason}`, sourceType: 'GoodsReturnSettlement', sourceId: s.id, createdById: input.actorId, merchantId: gr.merchantId, office: 'TURKEY' })
      await postCustomerRefund(tx, { accountId: customerAccount.id, referenceType: 'GOODS_RETURN', referenceId: s.id, currencyId: gr.currencyId, occurredAt: now, createdById: input.actorId, label: `${gr.returnNumber} (${gr.receiving.receivingNumber})`, goods, commission, how: 'written off by the company (merchant did not repay)' })
    }
    await tx.goodsReturn.update({
      where: { id: gr.id },
      data: { refundStatus: input.decision === 'COMPANY_ABSORBS' ? 'CLOSED_COMPANY_ABSORBED' : 'CLOSED_CUSTOMER_BEARS', closedById: input.actorId, closedAt: now, closeReason: reason },
    })
    await writeAudit(tx, {
      userId: input.actorId, action: 'APPROVAL', entityType: 'GoodsReturn', entityId: gr.id,
      beforeJson: { refundStatus: gr.refundStatus },
      afterJson: { decision: input.decision, reason, unrecoveredGoods: goods.toFixed(2), unrecoveredCommission: commission.toFixed(2), creditedNow: input.decision === 'COMPANY_ABSORBS', settlementId },
    })
    if (settlementId) await refreshDeliveryPaymentStatuses(tx, [gr.customerId])
    return (await listGoodsReturns(tx, { ids: [gr.id] }))[0]
  })
}

/**
 * Refinement 3: Admin/Owner re-open a "customer bears it" decision made by mistake, with a reason. The claim is open
 * again for what the merchant has not refunded; the earlier decision (who, when, why) stays in the audit log.
 */
export async function reopenGoodsRefund(prisma: PrismaClient, input: { id: string; reason: string; actorId: string; actorRole: string }) {
  requireRefundRole(input.actorRole, 're-open a closed goods refund')
  const reason = cleanReason(input.reason)
  return financialTransaction(prisma, async (tx) => {
    const first = await tx.goodsReturn.findUnique({ where: { id: input.id } })
    if (!first) throw new AppError('NOT_FOUND', 'Goods return not found.', 404)
    await lockRow(tx, 'receivings', first.receivingId)
    const gr = await tx.goodsReturn.findUniqueOrThrow({ where: { id: input.id } })
    if (gr.refundStatus !== 'CLOSED_CUSTOMER_BEARS') {
      throw new AppError('NOT_REOPENABLE', gr.refundStatus === 'CLOSED_COMPANY_ABSORBED'
        ? 'A company write-off is undone by reversing the write-off, not by re-opening.'
        : 'Only a refund closed as "the customer bears it" can be re-opened.', 422)
    }
    const settled = await settledOn(tx, gr.id)
    const status: GoodsRefundStatus = settled.goods.gt(0) ? 'PARTLY_SETTLED' : 'APPROVED'
    await tx.goodsReturn.update({ where: { id: gr.id }, data: { refundStatus: status, closedById: null, closedAt: null, closeReason: null } })
    await writeAudit(tx, {
      userId: input.actorId, action: 'REVERSAL', entityType: 'GoodsReturn', entityId: gr.id,
      beforeJson: { refundStatus: gr.refundStatus, closedById: gr.closedById, closedAt: gr.closedAt?.toISOString() ?? null, closeReason: gr.closeReason },
      afterJson: { refundStatus: status, reopenReason: reason },
    })
    return (await listGoodsReturns(tx, { ids: [gr.id] }))[0]
  })
}

/** Called by the audited reversal of one settlement (reversalService, kind GOODS_RETURN_SETTLEMENT). */
export async function restoreAfterSettlementReversal(tx: Tx, settlementId: string) {
  const s = await tx.goodsReturnSettlement.findUniqueOrThrow({ where: { id: settlementId } })
  await tx.goodsReturnSettlement.update({ where: { id: s.id }, data: { reversedAt: new Date() } })
  const gr = await tx.goodsReturn.findUniqueOrThrow({ where: { id: s.goodsReturnId } })
  // The claim is open again for what is no longer settled. Reversing the write-off undoes the company decision too.
  // (A merchant settlement on a closed return cannot be reversed: assertSettlementReversible.)
  const settled = await settledOn(tx, gr.id)
  const status: GoodsRefundStatus = settled.goods.gt(0) && settled.goods.gte(gr.refundGoods!.toString()) ? 'SETTLED' : settled.goods.gt(0) ? 'PARTLY_SETTLED' : 'APPROVED'
  await tx.goodsReturn.update({ where: { id: gr.id }, data: { refundStatus: status, closedById: null, closedAt: null, closeReason: null } })
}

/** A settlement can be reversed (a mistake) only while its return is not closed, except the write-off itself. */
export async function assertSettlementReversible(tx: Tx, settlementId: string) {
  const s = await tx.goodsReturnSettlement.findUnique({ where: { id: settlementId }, include: { goodsReturn: true } })
  if (!s) throw new AppError('NOT_FOUND', 'Goods refund settlement not found.', 404)
  await lockRow(tx, 'receivings', s.goodsReturn.receivingId)
  const fresh = await tx.goodsReturnSettlement.findUniqueOrThrow({ where: { id: settlementId }, include: { goodsReturn: true } })
  if (fresh.reversedAt) throw new AppError('ALREADY_REVERSED', 'This has already been reversed. A reversal cannot be reversed again; record a new entry instead.', 409)
  const st = fresh.goodsReturn.refundStatus
  if (st === 'CLOSED_CUSTOMER_BEARS' || (st === 'CLOSED_COMPANY_ABSORBED' && fresh.method !== 'COMPANY_WRITE_OFF')) {
    throw new AppError('REFUND_CLOSED', st === 'CLOSED_CUSTOMER_BEARS'
      ? 'This refund was closed (the customer bears the rest). Its settlements can no longer be reversed.'
      : 'This refund was closed with a company write-off. Reverse the write-off first.', 422)
  }
  return fresh
}

export interface GoodsReturnView {
  id: string
  returnNumber: string
  receivingId: string
  receivingNumber: string
  receivingLineId: string | null
  customer: { id: string; code: string; name: string }
  merchant: { id: string; code: string; name: string }
  currencyCode: string
  goodsValue: string
  fundedValue: string
  commissionValue: string
  returnedValue: string
  pieces: number | null
  reason: string
  physicalStatus: GoodsReturnStatus
  refundStatus: GoodsRefundStatus
  approvedValue: string | null
  refundGoods: string | null
  refundCommission: string | null
  settledGoods: string
  settledCommission: string
  /** Goods money the merchant still has to give back (an open claim, not a ledger balance). */
  outstandingGoods: string
  decisionNote: string | null
  closeReason: string | null
  createdAt: string
  settlements: Array<{ id: string; number: string; method: GoodsRefundMethod; goods: string; commission: string; at: string; reversed: boolean; note: string | null }>
}

export async function listGoodsReturns(db: Db, filter: { ids?: string[]; receivingId?: string; customerId?: string; merchantId?: string; openClaimsOnly?: boolean; pendingOnly?: boolean }): Promise<GoodsReturnView[]> {
  const rows = await db.goodsReturn.findMany({
    where: {
      ...(filter.ids ? { id: { in: filter.ids } } : {}),
      ...(filter.receivingId ? { receivingId: filter.receivingId } : {}),
      ...(filter.customerId ? { customerId: filter.customerId } : {}),
      ...(filter.merchantId ? { merchantId: filter.merchantId } : {}),
      ...(filter.openClaimsOnly ? { refundStatus: { in: OPEN_CLAIM } } : {}),
      ...(filter.pendingOnly ? { refundStatus: 'PENDING_APPROVAL', physicalStatus: { not: 'CANCELLED' } } : {}),
    },
    include: {
      receiving: { select: { receivingNumber: true } },
      customer: { select: { id: true, code: true, name: true } },
      merchant: { select: { id: true, code: true, name: true } },
      settlements: { orderBy: { occurredAt: 'asc' } },
    },
    orderBy: [{ createdAt: 'desc' }, { returnNumber: 'desc' }],
  })
  const currencies = rows.length ? await db.currency.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.currencyId))] } }, select: { id: true, code: true } }) : []
  return rows.map((r) => {
    const live = r.settlements.filter((s) => !s.reversedAt)
    const sg = money(live.reduce((t, s) => t.plus(s.goodsAmount.toString()), d(0)))
    const sc = money(live.reduce((t, s) => t.plus(s.commissionAmount.toString()), d(0)))
    const outstanding = OPEN_CLAIM.includes(r.refundStatus) && r.refundGoods ? money(d(r.refundGoods.toString()).minus(sg)) : zero()
    return {
      id: r.id, returnNumber: r.returnNumber, receivingId: r.receivingId, receivingNumber: r.receiving.receivingNumber, receivingLineId: r.receivingLineId,
      customer: r.customer, merchant: r.merchant, currencyCode: currencies.find((c) => c.id === r.currencyId)?.code ?? '',
      goodsValue: money(r.basisValue.toString()).toFixed(2), fundedValue: money(r.basisFunded.toString()).toFixed(2), commissionValue: money(r.basisCommission.toString()).toFixed(2),
      returnedValue: money(r.returnedValue.toString()).toFixed(2), pieces: r.pieces, reason: r.reason,
      physicalStatus: r.physicalStatus, refundStatus: r.refundStatus,
      approvedValue: r.approvedValue ? money(r.approvedValue.toString()).toFixed(2) : null,
      refundGoods: r.refundGoods ? money(r.refundGoods.toString()).toFixed(2) : null,
      refundCommission: r.refundCommission ? money(r.refundCommission.toString()).toFixed(2) : null,
      settledGoods: sg.toFixed(2), settledCommission: sc.toFixed(2), outstandingGoods: outstanding.toFixed(2),
      decisionNote: r.decisionNote, closeReason: r.closeReason, createdAt: r.createdAt.toISOString(),
      settlements: r.settlements.map((s) => ({ id: s.id, number: s.settlementNumber, method: s.method, goods: money(s.goodsAmount.toString()).toFixed(2), commission: money(s.commissionAmount.toString()).toFixed(2), at: s.occurredAt.toISOString(), reversed: Boolean(s.reversedAt), note: s.note })),
    }
  })
}

/**
 * Goods refunds credited to customers (settlements in force), per `receivingId|customerId`: the goods and commission
 * given back. Used by the customer-credit allocation so a refund settles its own goods charge first.
 */
export async function goodsRefundsByItem(db: Db, customerIds: string[]): Promise<Map<string, Array<{ amount: Decimal; at: Date; receivingId: string; customerId: string; currencyId: string }>>> {
  const out = new Map<string, Array<{ amount: Decimal; at: Date; receivingId: string; customerId: string; currencyId: string }>>()
  if (customerIds.length === 0) return out
  const entries = await db.ledgerEntry.findMany({
    where: { type: 'ADJUSTMENT', referenceType: 'GOODS_RETURN', reversalId: null, reversesEntryId: null, credit: { gt: 0 }, account: { type: 'CUSTOMER', customerId: { in: customerIds } } },
    select: { referenceId: true, credit: true, occurredAt: true, currencyId: true, entryNumber: true },
    orderBy: [{ occurredAt: 'asc' }, { entryNumber: 'asc' }],
  })
  if (entries.length === 0) return out
  const settlements = await db.goodsReturnSettlement.findMany({ where: { id: { in: [...new Set(entries.map((e) => e.referenceId!))] } }, select: { id: true, goodsReturn: { select: { receivingId: true, customerId: true } } } })
  const of = new Map(settlements.map((s) => [s.id, s.goodsReturn]))
  for (const e of entries) {
    const gr = of.get(e.referenceId!)
    if (!gr) continue
    const k = `${gr.receivingId}|${gr.customerId}`
    const list = out.get(k) ?? []
    list.push({ amount: money(e.credit.toString()), at: e.occurredAt, receivingId: gr.receivingId, customerId: gr.customerId, currencyId: e.currencyId })
    out.set(k, list)
  }
  return out
}

/** True when the receiving has goods returns that are not cancelled (its goods funding must not be reversed then). */
export async function hasLiveGoodsReturns(db: Db, receivingId: string) {
  return (await db.goodsReturn.count({ where: { receivingId, physicalStatus: { not: 'CANCELLED' } } })) > 0
}

export const goodsReturnRoles = { isRefundRole }
