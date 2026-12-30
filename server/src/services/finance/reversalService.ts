import { adjustmentEntries } from './goodsCostService.js'
import { guardCashboxDate } from './cashboxDayService.js'
import { voidLossExpense } from './lossExpense.js'
import type { LedgerEntry, Prisma, PrismaClient } from '@prisma/client'
import { writeAudit } from '../../middleware/auth.js'
import { AppError } from '../../utils/errors.js'
import { Decimal, computePaymentStatus, d, money } from '../../utils/decimal.js'
import { paginationMeta, type PaginationParams } from '../../utils/pagination.js'
import { nextNumber } from '../numberSequence.js'
import { financialTransaction, isUniqueViolation, lockRow, lockRows } from './concurrency.js'
import { naturalRange, rangeViolation } from './limits.js'
import { refreshOrderPayments } from '../operations/orderPayment.js'
import { refreshDeliveryPaymentStatuses } from '../customer/paymentStatusRefresh.js'
import { assertSettlementReversible, hasLiveGoodsReturns, restoreAfterSettlementReversal } from './goodsReturnService.js'

/**
 * Audited reversals (approved decision D-1).
 *
 * A reversal never edits or deletes the original. It adds cancelling ledger entries (same account, same type, the
 * debit and credit swapped), links them to the originals, records who did it and the written reason, and puts the
 * business record back (for example the amount collected on a delivery). It is all-or-nothing in one transaction.
 *
 * Rules:
 *  - one reversal per original (database unique key); a reversal can never itself be reversed (no chains);
 *  - it is refused when later activity depends on the original, i.e. when it would push any account outside its
 *    normal range (a cashbox below zero, a merchant paid beyond what we owe, a driver holding negative cash, ...).
 *    The message names the account so the later entries can be reversed first, in the right order;
 *  - the Admin's authority does not bypass those dependency checks;
 *  - the reversal is dated when it is made, so earlier days and closed reports are never rewritten.
 */

export const REVERSAL_KINDS = ['COLLECTION', 'EXPENSE', 'TRANSFER', 'HANDOVER', 'GOODS_FUNDING', 'CASH_MOVEMENT', 'LEDGER_ENTRY', 'ORDER_DEPOSIT', 'CREDIT_NOTE', 'GOODS_RETURN_SETTLEMENT', 'DRIVER_SHORTAGE_ACTION', 'HANDOVER_SHORTAGE', 'GOODS_COST_ADJUSTMENT'] as const

/** P0-6 (owner decision): only the Admin and the Owner may reverse an order deposit, always with a written reason. */
export const ORDER_DEPOSIT_REVERSER_ROLES = ['ADMIN', 'OWNER'] as const
export type ReversalKind = (typeof REVERSAL_KINDS)[number]

/** Manual entries that can be reversed through LEDGER_ENTRY (customer/merchant payment, advances, repayments, driver payouts). */
const REVERSIBLE_MANUAL_TYPES = ['PAYMENT', 'ADVANCE', 'REPAYMENT', 'DRIVER_EARNING'] as const

type Tx = Prisma.TransactionClient

interface Resolved {
  /** Stored with the reversal so the same event cannot be reversed twice. */
  originalId: string
  entries: LedgerEntry[]
  describe: string
  /** Puts the business record back, inside the same transaction. */
  restore: (tx: Tx) => Promise<void>
}

const notReversible = (message: string, code = 'NOT_REVERSIBLE') => new AppError(code, message, 422)
const alreadyReversed = () => new AppError('ALREADY_REVERSED', 'This has already been reversed. A reversal cannot be reversed again; record a new entry instead.', 409)

async function loadEntries(tx: Tx, where: Prisma.LedgerEntryWhereInput) {
  return tx.ledgerEntry.findMany({ where, orderBy: [{ createdAt: 'asc' }, { entryNumber: 'asc' }] })
}

/** Finds the original event and the ledger entries that belong to it. Locks the business record first. */
async function resolveOriginal(tx: Tx, kind: ReversalKind, id: string): Promise<Resolved> {
  switch (kind) {
    case 'COLLECTION': {
      const first = await tx.collection.findUnique({ where: { id } })
      if (!first) throw new AppError('NOT_FOUND', 'Collection not found.', 404)
      await lockRow(tx, 'deliveries', first.deliveryId)
      const collection = await tx.collection.findUniqueOrThrow({ where: { id } })
      if (collection.reversedAt) throw alreadyReversed()
      const entries = await loadEntries(tx, { referenceType: 'COLLECTION', referenceId: id })
      return {
        originalId: id,
        entries,
        describe: `collection ${collection.collectionNumber}`,
        restore: async (t) => {
          const delivery = await t.delivery.findUniqueOrThrow({ where: { id: collection.deliveryId } })
          // Only the part applied to the delivery comes off it. An overpayment was posted as an ADVANCE on the
          // customer account (reversed with the other entries) and never added to the delivery's collected amount.
          // Goods money taken with the collection (a goods payment) was never part of the delivery's amount either.
          const advance = entries
            .filter((e) => (e.type === 'ADVANCE' || (e.type === 'PAYMENT' && e.appliesTo === 'GOODS')) && e.referenceType === 'COLLECTION' && e.credit.gt(0))
            .reduce((sum, e) => sum.plus(e.credit.toString()), d(0))
          const applied = money(d(collection.amount.toString()).minus(advance))
          const newCollected = money(d(delivery.amountCollected.toString()).minus(applied))
          if (newCollected.lt(0)) throw new AppError('REVERSAL_BLOCKED', 'The delivery shows less collected than this collection, so it cannot be reversed. Contact support.', 409)
          await t.delivery.update({
            where: { id: delivery.id },
            data: { amountCollected: newCollected.toString(), paymentStatus: computePaymentStatus(d(delivery.amountDue.toString()), newCollected) },
          })
          await t.collection.update({ where: { id }, data: { reversedAt: new Date() } })
        },
      }
    }
    case 'EXPENSE': {
      const expense = await tx.expense.findUnique({ where: { id } })
      if (!expense) throw new AppError('NOT_FOUND', 'Expense not found.', 404)
      if (expense.reversedAt) throw alreadyReversed()
      if (expense.nonCash) throw notReversible('This expense records a company loss from another record (a cash count, a driver shortage write-off, a goods-refund write-off or a transfer fee). Reverse that record instead; this expense follows it.', 'LINKED_LOSS')
      const earning = await tx.delivery.findFirst({ where: { driverEarningExpenseId: id }, select: { deliveryNumber: true } })
      if (earning) throw notReversible('This expense is the driver earning of a delivered shipment. Correct it from the delivery, not here.', 'LINKED_TO_DELIVERY')
      const entries = await loadEntries(tx, { referenceType: 'EXPENSE', referenceId: id })
      return {
        originalId: id,
        entries,
        describe: `expense ${expense.expenseNumber}`,
        restore: async (t) => {
          await t.expense.update({ where: { id }, data: { reversedAt: new Date() } })
        },
      }
    }
    case 'TRANSFER': {
      const transfer = await tx.transfer.findUnique({ where: { id } })
      if (!transfer) throw new AppError('NOT_FOUND', 'Transfer not found.', 404)
      const entries = await loadEntries(tx, { referenceType: 'TRANSFER', referenceId: id })
      // Its fee expense follows the transfer (finance review 8 Dec 2026).
      return { originalId: id, entries, describe: `transfer ${transfer.transferNumber}`, restore: async (t) => { await voidLossExpense(t, 'Transfer', id) } }
    }
    case 'HANDOVER': {
      const handover = await tx.handover.findUnique({ where: { id } })
      if (!handover) throw new AppError('NOT_FOUND', 'Hand over not found.', 404)
      // A shortage line already corrected on its own (HANDOVER_SHORTAGE) is not reversed again with the rest.
      const entries = await loadEntries(tx, { referenceType: 'HANDOVER', referenceId: id, reversalId: null, reversesEntryId: null })
      if (entries.length === 0) throw alreadyReversed()
      return { originalId: id, entries, describe: `hand over ${handover.handoverNumber}`, restore: async () => {} }
    }
    case 'HANDOVER_SHORTAGE': {
      // Owner decision S5a: a shortage recorded by mistake in a hand-over is corrected on its own: the amount goes back
      // to the cash the driver holds; the rest of the hand-over stands. `id` is the hand-over.
      const handover = await tx.handover.findUnique({ where: { id } })
      if (!handover) throw new AppError('NOT_FOUND', 'Hand over not found.', 404)
      const all = await loadEntries(tx, { referenceType: 'HANDOVER', referenceId: id, reversesEntryId: null })
      const shortageLeg = all.find((e) => e.type === 'SHORTAGE')
      if (!shortageLeg) throw notReversible('This hand-over recorded no shortage.')
      if (shortageLeg.reversalId) throw alreadyReversed()
      const heldLeg = all.find((e) => e.type === 'HANDOVER' && !e.reversalId && e.credit.equals(shortageLeg.debit) && e.description.includes('moved to shortage'))
      if (!heldLeg) throw notReversible('The cash-held side of this shortage could not be found, so it cannot be corrected safely. Contact support.')
      return { originalId: `${id}`, entries: [heldLeg, shortageLeg], describe: `shortage of hand over ${handover.handoverNumber}`, restore: async () => {} }
    }
    case 'DRIVER_SHORTAGE_ACTION': {
      const action = await tx.driverShortageAction.findUnique({ where: { id } })
      if (!action) throw new AppError('NOT_FOUND', 'Shortage action not found.', 404)
      if (action.reversedAt) throw alreadyReversed()
      const entries = await loadEntries(tx, { referenceType: 'DRIVER_SHORTAGE', referenceId: id, reversalId: null, reversesEntryId: null })
      return {
        originalId: id, entries, describe: `driver shortage ${action.kind.toLowerCase().replace(/_/g, ' ')} ${action.actionNumber}`,
        restore: async (t) => {
          await t.driverShortageAction.update({ where: { id }, data: { reversedAt: new Date() } })
          await voidLossExpense(t, 'DriverShortageAction', id)
        },
      }
    }
    case 'CASH_MOVEMENT': {
      const movement = await tx.cashMovement.findUnique({ where: { id } })
      if (!movement) throw new AppError('NOT_FOUND', 'Cash movement not found.', 404)
      if (movement.reversedAt) throw alreadyReversed()
      const entries = await loadEntries(tx, { referenceType: 'CASH_MOVEMENT', referenceId: id })
      return {
        originalId: id,
        entries,
        describe: `cash movement ${movement.movementNumber}`,
        restore: async (t) => {
          await t.cashMovement.update({ where: { id }, data: { reversedAt: new Date() } })
        },
      }
    }
    case 'GOODS_FUNDING': {
      await lockRow(tx, 'receivings', id)
      const receiving = await tx.receiving.findUnique({ where: { id } })
      if (!receiving) throw new AppError('NOT_FOUND', 'Receiving not found.', 404)
      if (!receiving.goodsPostedAt) throw notReversible('Goods money has not been confirmed for this receiving.')
      if (await hasLiveGoodsReturns(tx, id)) {
        throw notReversible('Goods returns are recorded on this receiving. Reverse their refunds and cancel the returns first.', 'GOODS_RETURNS_EXIST')
      }
      if (receiving.goodsResponsibility !== 'COMPANY_ADVANCES') {
        throw notReversible('Nothing was posted for this receiving (the customer deals with the merchant), so there is nothing to reverse.')
      }
      const own = await loadEntries(tx, { referenceType: 'RECEIVING', referenceId: id, reversalId: null, reversesEntryId: null })
      if (own.length === 0) {
        const done = await tx.ledgerEntry.findFirst({ where: { referenceType: 'RECEIVING', referenceId: id, reversalId: { not: null } } })
        throw done ? alreadyReversed() : notReversible('No goods postings were found for this receiving.')
      }
      const paymentIds = own.filter((e) => e.type === 'PAYMENT').map((e) => e.id)
      const cash = paymentIds.length ? await loadEntries(tx, { referenceType: 'RECEIVING', referenceId: { in: paymentIds }, reversalId: null }) : []
      // Live additional goods costs on this receiving are reversed with the funding.
      const liveAdjustments = await tx.goodsCostAdjustment.findMany({ where: { receivingId: id, reversedAt: null }, select: { id: true } })
      const extra = (await Promise.all(liveAdjustments.map((a) => adjustmentEntries(tx, a.id)))).flat().filter((e) => !e.reversalId)
      const entries = [...own, ...cash, ...extra]
      const anchor = own.find((e) => e.type === 'GOODS_CHARGE') ?? own[0]
      return {
        originalId: anchor.id,
        entries,
        describe: `goods funding for receiving ${receiving.receivingNumber}`,
        restore: async (t) => {
          await t.receiving.update({
            where: { id },
            data: {
              goodsResponsibility: null,
              goodsPostedAt: null,
              goodsAmountPaid: '0',
              goodsPaymentStatus: 'UNCONFIRMED',
              goodsFundedAmount: null,
              goodsCommissionRate: null,
              goodsCommissionAmount: null,
              goodsTransferFeeRate: null,
              goodsTransferFeeAmount: null,
            },
          })
          // Additional goods costs were posted on the receiving and are reversed with it.
          await t.goodsCostAdjustment.updateMany({ where: { receivingId: id, reversedAt: null }, data: { reversedAt: new Date() } })
        },
      }
    }
    case 'GOODS_COST_ADJUSTMENT': {
      const adj = await tx.goodsCostAdjustment.findUnique({ where: { id } })
      if (!adj) throw new AppError('NOT_FOUND', 'Additional goods cost not found.', 404)
      await lockRow(tx, 'receivings', adj.receivingId)
      const fresh = await tx.goodsCostAdjustment.findUniqueOrThrow({ where: { id } })
      if (fresh.reversedAt) throw alreadyReversed()
      const entries = (await adjustmentEntries(tx, id)).filter((e) => !e.reversalId)
      if (entries.length === 0) throw notReversible('The postings of this additional cost could not be found.')
      return {
        originalId: id,
        entries,
        describe: `additional goods cost ${fresh.adjustmentNumber}`,
        restore: async (t) => { await t.goodsCostAdjustment.update({ where: { id }, data: { reversedAt: new Date() } }) },
      }
    }
    case 'CREDIT_NOTE': {
      // A shipping credit note (creditNoteService.ts): one customer ADJUSTMENT credit referencing the shipment. Reversing
      // it (a mistake) puts the shipping charge back; the original stays in the history.
      const entry = await tx.ledgerEntry.findUnique({ where: { id }, include: { account: { select: { type: true } } } })
      if (!entry || entry.type !== 'ADJUSTMENT' || entry.referenceType !== 'SHIPMENT' || entry.account.type !== 'CUSTOMER' || !entry.credit.gt(0)) {
        if (entry?.reversesEntryId) throw notReversible('This entry is itself a reversal. A reversal cannot be reversed; record a new entry instead.', 'REVERSAL_OF_REVERSAL')
        throw new AppError('NOT_FOUND', 'Credit note not found.', 404)
      }
      if (entry.reversalId) throw alreadyReversed()
      return { originalId: entry.id, entries: [entry], describe: `credit note ${entry.description.split(' — ')[0].replace('Credit note ', '')}`, restore: async () => {} }
    }
    case 'GOODS_RETURN_SETTLEMENT': {
      // A goods-refund settlement (goodsReturnService.ts): its customer credits and the merchant deduction or cashbox
      // cash-in all reference the settlement. Reversing it (a mistake) re-opens that part of the merchant claim.
      const settlement = await assertSettlementReversible(tx, id)
      const entries = await loadEntries(tx, { referenceType: 'GOODS_RETURN', referenceId: id, reversalId: null, reversesEntryId: null })
      return {
        originalId: id,
        entries,
        describe: `goods refund ${settlement.settlementNumber} (${settlement.goodsReturn.returnNumber})`,
        restore: async (t) => { await restoreAfterSettlementReversal(t, id); await voidLossExpense(t, 'GoodsReturnSettlement', id) },
      }
    }
    case 'ORDER_DEPOSIT': {
      // `id` is either leg of one deposit: the customer's ADVANCE credit or the cashbox's COLLECTION debit. Both carry
      // the order id as their reference and are written in the same instant with the same amount.
      const leg = await tx.ledgerEntry.findUnique({ where: { id } })
      if (!leg || leg.referenceType !== 'MANUAL' || !leg.referenceId || !['ADVANCE', 'COLLECTION'].includes(leg.type)) {
        throw new AppError('NOT_FOUND', 'Deposit not found.', 404)
      }
      const orderId = leg.referenceId
      await lockRow(tx, 'customer_orders', orderId)
      const order = await tx.customerOrder.findUnique({ where: { id: orderId } })
      if (!order) throw new AppError('NOT_FOUND', 'Deposit not found (it does not belong to a customer order).', 404)
      if (leg.reversesEntryId) throw notReversible('This entry is itself a reversal. A reversal cannot be reversed; record a new entry instead.', 'REVERSAL_OF_REVERSAL')
      if (leg.reversalId) throw alreadyReversed()
      const customerLeg = leg.type === 'ADVANCE' ? leg : await tx.ledgerEntry.findFirst({
        where: { referenceType: 'MANUAL', referenceId: orderId, type: 'ADVANCE', occurredAt: leg.occurredAt, reversalId: null, reversesEntryId: null, account: { type: 'CUSTOMER' } },
        orderBy: { entryNumber: 'asc' },
      })
      // With a transfer fee the cashbox received less than the deposit: match the leg by order and time, not amount.
      const cashLeg = leg.type === 'COLLECTION' ? leg : await tx.ledgerEntry.findFirst({
        where: { referenceType: 'MANUAL', referenceId: orderId, type: 'COLLECTION', occurredAt: leg.occurredAt, reversalId: null, reversesEntryId: null, account: { type: 'INTERNAL' } },
        orderBy: { entryNumber: 'asc' },
      })
      if (!customerLeg || !cashLeg) throw notReversible('Both postings of this deposit (customer and cashbox) could not be found, so it cannot be reversed safely. Contact support.')
      const feeLeg = await tx.ledgerEntry.findFirst({ where: { referenceType: 'MANUAL', referenceId: orderId, type: 'ADDITIONAL_FEE', occurredAt: customerLeg.occurredAt, reversalId: null, reversesEntryId: null } })
      return {
        originalId: customerLeg.id,
        entries: [customerLeg, cashLeg, ...(feeLeg ? [feeLeg] : [])],
        describe: `deposit ${customerLeg.entryNumber} on order ${order.orderNumber}`,
        restore: async (t) => {
          const fresh = await t.customerOrder.findUniqueOrThrow({ where: { id: orderId } })
          const before = money(fresh.depositCollected.toString())
          const after = money(before.minus(customerLeg.credit.toString()))
          if (after.lt(0)) throw new AppError('REVERSAL_BLOCKED', 'The order shows less deposit than this entry, so it cannot be reversed. Contact support.', 409)
          await t.customerOrder.update({ where: { id: orderId }, data: { depositCollected: after.toString() } })
          await voidLossExpense(t, 'DepositTransferFee', customerLeg.id)
          await refreshOrderPayments(t, [orderId])
        },
      }
    }
    case 'LEDGER_ENTRY': {
      const primary = await tx.ledgerEntry.findUnique({ where: { id } })
      if (!primary) throw new AppError('NOT_FOUND', 'Entry not found.', 404)
      if (primary.reversesEntryId) throw notReversible('This entry is itself a reversal. A reversal cannot be reversed; record a new entry instead.', 'REVERSAL_OF_REVERSAL')
      if (primary.reversalId) throw alreadyReversed()
      const manual = primary.referenceType === 'MANUAL' && !primary.referenceId && (REVERSIBLE_MANUAL_TYPES as readonly string[]).includes(primary.type)
      if (!manual) throw notReversible('Only payments, advances, repayments and driver payouts can be reversed this way. Use the matching reversal for collections, expenses, transfers, hand overs and goods funding.')
      const legs = await loadEntries(tx, { referenceType: 'MANUAL', referenceId: id, reversalId: null })
      return { originalId: id, entries: [primary, ...legs], describe: `entry ${primary.entryNumber}`, restore: async (t) => { await voidLossExpense(t, 'PaymentTransferFee', id) } }
    }
  }
}

async function accountLabel(tx: Tx, accountId: string) {
  const a = await tx.account.findUnique({
    where: { id: accountId },
    include: { customer: true, merchant: true, driver: true, employee: true },
  })
  if (!a) return 'an account'
  const who = a.customer?.name ?? a.merchant?.name ?? a.driver?.name ?? a.employee?.name ?? a.label ?? 'cashbox'
  const what = a.type === 'INTERNAL' ? `the cashbox "${who}"` : a.type === 'DRIVER' ? `driver ${who} (${a.purpose.toLowerCase().replace('driver_', '').replace('main', 'cash held')})` : `${a.type.toLowerCase()} ${who}`
  return what
}

export interface ReverseInput {
  kind: ReversalKind
  id: string
  reason: string
  actorId: string
  /** Role of the person reversing. Required for ORDER_DEPOSIT (Admin or Owner only). */
  actorRole?: string
}

export async function reverseEvent(prisma: PrismaClient, input: ReverseInput) {
  const reason = input.reason.trim()
  if (reason.length < 5) throw new AppError('REASON_REQUIRED', 'Write the reason for the reversal (at least 5 characters).', 422)
  if (reason.length > 500) throw new AppError('REASON_TOO_LONG', 'The reason is too long (500 characters at most).', 422)
  if (!(REVERSAL_KINDS as readonly string[]).includes(input.kind)) throw new AppError('INVALID_KIND', 'This kind of record cannot be reversed.', 422)
  if (input.kind === 'ORDER_DEPOSIT' && !(ORDER_DEPOSIT_REVERSER_ROLES as readonly string[]).includes(input.actorRole ?? '')) {
    throw new AppError('FORBIDDEN', 'Only the Admin or the Owner can reverse an order deposit.', 403)
  }
  if (input.kind === 'CREDIT_NOTE' && !(ORDER_DEPOSIT_REVERSER_ROLES as readonly string[]).includes(input.actorRole ?? '')) {
    throw new AppError('FORBIDDEN', 'Only the Admin or the Owner can reverse a credit note.', 403)
  }
  if (input.kind === 'GOODS_RETURN_SETTLEMENT' && !(ORDER_DEPOSIT_REVERSER_ROLES as readonly string[]).includes(input.actorRole ?? '')) {
    throw new AppError('FORBIDDEN', 'Only the Admin or the Owner can reverse a goods refund.', 403)
  }

  try {
    return await financialTransaction(prisma, async (tx) => {
      const original = await resolveOriginal(tx, input.kind, input.id)
      if (original.entries.length === 0 && input.kind !== 'EXPENSE') {
        throw notReversible('No money postings were found for this record, so there is nothing to reverse.')
      }

      // Lock every account touched (ascending order), then read again under the lock.
      await lockRows(tx, 'accounts', original.entries.map((e) => e.accountId))
      const fresh = original.entries.length ? await tx.ledgerEntry.findMany({ where: { id: { in: original.entries.map((e) => e.id) } }, orderBy: [{ createdAt: 'asc' }, { entryNumber: 'asc' }] }) : []
      if (fresh.some((e) => e.reversalId || e.reversesEntryId)) throw alreadyReversed()

      // Dependency check: no account may end further outside its normal range than it is now.
      const byAccount = new Map<string, Decimal>()
      for (const e of fresh) {
        const change = d(e.credit.toString()).minus(e.debit.toString()) // the mirror entry flips the sides
        byAccount.set(e.accountId, (byAccount.get(e.accountId) ?? d(0)).plus(change))
      }
      for (const [accountId, change] of byAccount) {
        const account = await tx.account.findUniqueOrThrow({ where: { id: accountId } })
        const agg = await tx.ledgerEntry.aggregate({ where: { accountId }, _sum: { debit: true, credit: true } })
        const before = d(agg._sum.debit?.toString() ?? '0').minus(agg._sum.credit?.toString() ?? '0')
        const after = before.plus(change)
        const range = naturalRange(account)
        if (rangeViolation(after, range).gt(rangeViolation(before, range))) {
          const label = await accountLabel(tx, accountId)
          throw new AppError(
            'REVERSAL_BLOCKED',
            `This cannot be reversed yet: it would leave ${label} with ${money(after).toFixed(2)}. Later entries depend on it. Reverse or correct the later entries first, then try again.`,
            409,
          )
        }
      }

      const reversalNumber = await nextNumber(tx, 'reversal', 'REV-', 4)
      const reversal = await tx.financialReversal.create({
        data: { reversalNumber, originalType: input.kind, originalId: original.originalId, reason, createdById: input.actorId },
      })

      const now = new Date()
      const mirrors: LedgerEntry[] = []
      // A reversal is dated now; if today's cashbox day is already closed it cannot post there (reopen first).
      for (const e of fresh) await guardCashboxDate(tx, e.accountId, now)
      for (const e of fresh) {
        const entryNumber = await nextNumber(tx, 'ledger', 'LED-', 5)
        mirrors.push(
          await tx.ledgerEntry.create({
            data: {
              accountId: e.accountId,
              entryNumber,
              type: e.type,
              referenceType: 'REVERSAL',
              referenceId: reversal.id,
              description: `Reversal of ${e.entryNumber} — ${reason}`,
              debit: e.credit.toString(),
              credit: e.debit.toString(),
              currencyId: e.currencyId,
              occurredAt: now,
              appliesTo: e.appliesTo,
              createdById: input.actorId,
              reversesEntryId: e.id,
              reversalId: reversal.id,
            },
          }),
        )
      }
      if (fresh.length) await tx.ledgerEntry.updateMany({ where: { id: { in: fresh.map((e) => e.id) } }, data: { reversalId: reversal.id } })

      await original.restore(tx)

      // P0-2: reversing a payment or collection changes what is left at the door of the customer's deliveries.
      const customerIds = (await tx.account.findMany({ where: { id: { in: [...byAccount.keys()] }, type: 'CUSTOMER' }, select: { customerId: true } }))
        .map((a) => a.customerId).filter((x): x is string => Boolean(x))
      if (customerIds.length) await refreshDeliveryPaymentStatuses(tx, customerIds)

      await writeAudit(tx, {
        userId: input.actorId,
        action: 'REVERSAL',
        entityType: 'FinancialReversal',
        entityId: reversal.id,
        afterJson: {
          reversalNumber,
          kind: input.kind,
          originalId: input.id,
          reason,
          reversedEntries: fresh.map((e) => e.entryNumber),
          reversalEntries: mirrors.map((m) => m.entryNumber),
        },
      })

      if (input.kind === 'ORDER_DEPOSIT') {
        const orderId = fresh[0]?.referenceId
        if (orderId) {
          await writeAudit(tx, {
            userId: input.actorId,
            action: 'REVERSAL',
            entityType: 'CustomerOrder',
            entityId: orderId,
            afterJson: { reversalNumber, depositEntry: original.originalId, amount: fresh[0].credit.toString(), reason },
          })
        }
      }

      return { ...reversal, describe: original.describe, entries: mirrors }
    })
  } catch (error) {
    if (isUniqueViolation(error)) throw alreadyReversed()
    throw error
  }
}

export async function listReversals(
  prisma: PrismaClient,
  input: PaginationParams & { kind?: string; originalId?: string },
) {
  const where: Prisma.FinancialReversalWhereInput = {}
  if (input.kind) where.originalType = input.kind
  if (input.originalId) where.originalId = input.originalId
  const [total, rows] = await Promise.all([
    prisma.financialReversal.count({ where }),
    prisma.financialReversal.findMany({
      where,
      skip: input.skip,
      take: input.take,
      orderBy: { createdAt: 'desc' },
      include: { createdBy: { select: { id: true, name: true } }, entries: { select: { id: true, entryNumber: true, reversesEntryId: true } } },
    }),
  ])
  return { data: rows, pagination: paginationMeta(input.page, input.pageSize, total) }
}

/** Which of these records have been reversed (for list screens). */
export async function reversedIds(prisma: PrismaClient | Tx, kind: ReversalKind, ids: string[]): Promise<Set<string>> {
  if (ids.length === 0) return new Set()
  const rows = await prisma.financialReversal.findMany({ where: { originalType: kind, originalId: { in: ids } }, select: { originalId: true } })
  return new Set(rows.map((r) => r.originalId))
}
