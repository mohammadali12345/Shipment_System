import type { Prisma } from '@prisma/client'
import { AppError } from '../../utils/errors.js'
import { money, type Decimal } from '../../utils/decimal.js'
import { createLedgerEntry } from './ledger.js'
import { createLossExpense } from './lossExpense.js'

/**
 * Transfer fees on money a customer sends (3 Dec 2026). The customer is credited the full amount sent; the cashbox
 * receives only what actually arrived (amount − fee). Who bore the fee is chosen per payment by the person recording
 * it, from what really happened — it is not a company policy:
 *  - CUSTOMER: the fee is charged to the customer as a separate, labelled ADDITIONAL_FEE (so it is never hidden in a
 *    smaller credit, and the allocation treats it as a fee like any other);
 *  - COMPANY: the company absorbs it — a non-cash company expense "Transfer fee" (the cash simply never arrived).
 * The fee is never counted twice: it exists once, either as the customer's fee or as the company's expense.
 */
export type FeeBorneBy = 'CUSTOMER' | 'COMPANY'

export function checkFee(amount: Decimal, feeRaw: string | undefined, borneBy: FeeBorneBy | undefined): Decimal {
  if (!feeRaw) return money(0)
  const fee = money(feeRaw)
  if (fee.lt(0)) throw new AppError('INVALID_FEE', 'The transfer fee cannot be negative.', 422)
  if (fee.eq(0)) return fee
  if (fee.gte(amount)) throw new AppError('INVALID_FEE', 'The transfer fee must be less than the amount sent.', 422)
  if (!borneBy) throw new AppError('FEE_BEARER_REQUIRED', 'Choose who bore the transfer fee (the customer or the company).', 422)
  return fee
}

export async function postTransferFee(
  tx: Prisma.TransactionClient,
  input: { customerAccountId: string; currencyId: string; fee: Decimal; borneBy: FeeBorneBy; referenceId: string; occurredAt: Date; createdById: string; label: string; clientMutationId?: string; sourceType: 'PaymentTransferFee' | 'DepositTransferFee'; sourceId: string },
) {
  if (input.fee.lte(0)) return
  if (input.borneBy === 'CUSTOMER') {
    await createLedgerEntry(tx, {
      accountId: input.customerAccountId, type: 'ADDITIONAL_FEE', referenceType: 'MANUAL', referenceId: input.referenceId,
      description: `Transfer fee — ${input.label}`, debit: input.fee, credit: 0, currencyId: input.currencyId, occurredAt: input.occurredAt,
      createdById: input.createdById, clientMutationId: input.clientMutationId ? `${input.clientMutationId}-fee` : undefined,
    })
  } else {
    // Reported as a company cost; no ledger leg of its own (the cashbox received only the net amount).
    await createLossExpense(tx, { category: 'OTHER', amount: input.fee, currencyId: input.currencyId, description: `Transfer fee absorbed by the company — ${input.label}`, sourceType: input.sourceType, sourceId: input.sourceId, createdById: input.createdById })
  }
}
