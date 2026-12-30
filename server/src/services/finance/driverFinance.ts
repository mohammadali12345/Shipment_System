import type { AccountPurpose, Prisma, PrismaClient } from '@prisma/client'
import { writeAudit } from '../../middleware/auth.js'
import { AppError } from '../../utils/errors.js'
import { money } from '../../utils/decimal.js'
import { paginationMeta, type PaginationParams } from '../../utils/pagination.js'
import { nextNumber } from '../numberSequence.js'
import { assertInternalCashboxAccount } from './cashbox.js'
import { driverMoneyToStrings, getDriverMoney, summarizeDriverMoney } from './driverMoney.js'
import { planHandover } from './handoverPlan.js'
import { createLedgerEntry, ensureDriverAccount, getAccountBalance } from './ledger.js'
import { financialTransaction, lockRows } from './concurrency.js'
import { assertCashAvailable, enforceApprovalThreshold } from './limits.js'

async function lockAccount(tx: Prisma.TransactionClient, accountId: string) {
  // Stops two people recording a hand over for the same driver at the same moment.
  await tx.$queryRaw`SELECT id FROM accounts WHERE id = ${accountId}::uuid FOR UPDATE`
}

async function driverMainAccount(tx: Prisma.TransactionClient, driverId: string) {
  const driver = await tx.driver.findUnique({ where: { id: driverId } })
  if (!driver) throw new AppError('DRIVER_NOT_FOUND', 'Driver not found.', 404)
  const main = await tx.account.findUnique({ where: { driverId_purpose: { driverId, purpose: 'MAIN' } } })
  if (!main) throw new AppError('ACCOUNT_NOT_FOUND', 'This driver has no money account yet.', 404)
  return { driver, main }
}

async function balanceOf(tx: Prisma.TransactionClient, accountId: string | undefined) {
  if (!accountId) return money(0)
  return (await getAccountBalance(tx, accountId)).balance
}

export async function getDriverMoneyOverview(prisma: PrismaClient, driverId: string) {
  const driver = await prisma.driver.findUnique({ where: { id: driverId } })
  if (!driver) throw new AppError('DRIVER_NOT_FOUND', 'Driver not found.', 404)
  return getDriverMoney(prisma, driverId)
}

export async function recordHandover(
  prisma: PrismaClient,
  input: {
    driverId: string
    cashboxAccountId: string
    /** Leave empty to hand over everything the driver is holding. */
    amountReceived?: string
    earningsApplied?: string
    advanceApplied?: string
    shortage?: string
    deductionReason?: string
    shortageReason?: string
    notes?: string
    handedOverAt?: Date
    createdById: string
    canApplyDeductions: boolean
    clientMutationId?: string
  },
) {
  return financialTransaction(prisma, async (tx) => {
    if (input.clientMutationId) {
      const existing = await tx.handover.findUnique({ where: { clientMutationId: input.clientMutationId } })
      if (existing) return existing
    }

    const { main } = await driverMainAccount(tx, input.driverId)
    await lockAccount(tx, main.id)
    // What a driver hands over is customers' money, so it goes into the Lebanon cashbox.
    await assertInternalCashboxAccount(tx, input.cashboxAccountId, main.currencyId, 'CUSTOMER_PAYS')

    const accounts = await tx.account.findMany({ where: { driverId: input.driverId } })
    // Finance review 8 Dec 2026: lock every account of the driver (after MAIN, in id order) before reading balances,
    // so a payout of earnings at the same moment cannot pay the same earnings twice.
    await lockRows(tx, 'accounts', accounts.filter((a) => a.id !== main.id).map((a) => a.id))
    const idFor = (purpose: AccountPurpose) => accounts.find((a) => a.purpose === purpose)?.id
    const money_ = summarizeDriverMoney({
      MAIN: await balanceOf(tx, main.id),
      DRIVER_SHORTAGE: await balanceOf(tx, idFor('DRIVER_SHORTAGE')),
      DRIVER_ADVANCE: await balanceOf(tx, idFor('DRIVER_ADVANCE')),
      DRIVER_EARNINGS: await balanceOf(tx, idFor('DRIVER_EARNINGS')),
    })

    const plan = planHandover({
      held: money_.cashHeld,
      received: input.amountReceived == null || input.amountReceived === '' ? null : money(input.amountReceived),
      earningsOwed: money_.earningsOwed,
      advanceOutstanding: money_.advanceOutstanding,
      earningsApplied: input.earningsApplied ? money(input.earningsApplied) : null,
      advanceApplied: input.advanceApplied ? money(input.advanceApplied) : null,
      shortage: input.shortage ? money(input.shortage) : null,
      deductionReason: input.deductionReason,
      shortageReason: input.shortageReason,
      canApplyDeductions: input.canApplyDeductions,
    })

    const at = input.handedOverAt ?? new Date()
    const handoverNumber = await nextNumber(tx, 'handover', 'HOV-', 4)
    const handover = await tx.handover.create({
      data: {
        handoverNumber,
        driverId: input.driverId,
        cashHeldAccountId: main.id,
        cashboxAccountId: input.cashboxAccountId,
        currencyId: main.currencyId,
        heldBefore: plan.held.toString(),
        amountReceived: plan.received.toString(),
        earningsApplied: plan.earningsApplied.toString(),
        advanceApplied: plan.advanceApplied.toString(),
        shortageRecorded: plan.shortage.toString(),
        stillHolding: plan.stillHolding.toString(),
        deductionReason: input.deductionReason?.trim() || null,
        shortageReason: input.shortageReason?.trim() || null,
        notes: input.notes,
        handedOverAt: at,
        createdById: input.createdById,
        clientMutationId: input.clientMutationId,
      },
    })

    const common = {
      referenceType: 'HANDOVER' as const,
      referenceId: handover.id,
      currencyId: main.currencyId,
      occurredAt: at,
      createdById: input.createdById,
    }
    const key = (suffix: string) => (input.clientMutationId ? `${input.clientMutationId}-${suffix}` : undefined)

    if (plan.received.gt(0)) {
      await createLedgerEntry(tx, {
        ...common, accountId: main.id, type: 'HANDOVER',
        description: `Hand over ${handoverNumber} — cash given to the office`,
        debit: 0, credit: plan.received, clientMutationId: key('held-cash'),
      })
      await createLedgerEntry(tx, {
        ...common, accountId: input.cashboxAccountId, type: 'HANDOVER',
        description: `Cash in — hand over ${handoverNumber}`,
        debit: plan.received, credit: 0, clientMutationId: key('cashbox'),
      })
    }
    if (plan.earningsApplied.gt(0)) {
      const earnings = await ensureDriverAccount(tx, input.driverId, main.currencyId, 'DRIVER_EARNINGS')
      await createLedgerEntry(tx, {
        ...common, accountId: main.id, type: 'HANDOVER',
        description: `Hand over ${handoverNumber} — earnings kept back: ${input.deductionReason}`,
        debit: 0, credit: plan.earningsApplied, clientMutationId: key('earn-held'),
      })
      await createLedgerEntry(tx, {
        ...common, accountId: earnings.id, type: 'DRIVER_EARNING',
        description: `Hand over ${handoverNumber} — earnings paid by keeping cash back: ${input.deductionReason}`,
        debit: plan.earningsApplied, credit: 0, clientMutationId: key('earn'),
      })
    }
    if (plan.advanceApplied.gt(0)) {
      const advance = await ensureDriverAccount(tx, input.driverId, main.currencyId, 'DRIVER_ADVANCE')
      await createLedgerEntry(tx, {
        ...common, accountId: main.id, type: 'HANDOVER',
        description: `Hand over ${handoverNumber} — advance repaid: ${input.deductionReason}`,
        debit: 0, credit: plan.advanceApplied, clientMutationId: key('adv-held'),
      })
      await createLedgerEntry(tx, {
        ...common, accountId: advance.id, type: 'REPAYMENT',
        description: `Hand over ${handoverNumber} — advance repaid from cash held: ${input.deductionReason}`,
        debit: 0, credit: plan.advanceApplied, clientMutationId: key('adv'),
      })
    }
    if (plan.shortage.gt(0)) {
      const shortage = await ensureDriverAccount(tx, input.driverId, main.currencyId, 'DRIVER_SHORTAGE')
      await createLedgerEntry(tx, {
        ...common, accountId: main.id, type: 'HANDOVER',
        description: `Hand over ${handoverNumber} — moved to shortage: ${input.shortageReason}`,
        debit: 0, credit: plan.shortage, clientMutationId: key('short-held'),
      })
      await createLedgerEntry(tx, {
        ...common, accountId: shortage.id, type: 'SHORTAGE',
        description: `Hand over ${handoverNumber} — shortage: ${input.shortageReason}`,
        debit: plan.shortage, credit: 0, clientMutationId: key('short'),
      })
    }

    await writeAudit(tx, {
      userId: input.createdById,
      action: 'HANDOVER',
      entityType: 'Handover',
      entityId: handover.id,
      afterJson: handover,
    })

    return handover
  }, () => (input.clientMutationId ? prisma.handover.findUnique({ where: { clientMutationId: input.clientMutationId } }) : Promise.resolve(null)))
}

export async function listHandovers(
  prisma: PrismaClient,
  input: PaginationParams & { driverId?: string; from?: Date; to?: Date },
) {
  const where: Prisma.HandoverWhereInput = {}
  if (input.driverId) where.driverId = input.driverId
  if (input.from || input.to) {
    where.handedOverAt = {}
    if (input.from) where.handedOverAt.gte = input.from
    if (input.to) where.handedOverAt.lte = input.to
  }
  const [total, data] = await Promise.all([
    prisma.handover.count({ where }),
    prisma.handover.findMany({
      where,
      skip: input.skip,
      take: input.take,
      orderBy: { handedOverAt: 'desc' },
      include: {
        currency: true,
        driver: { select: { id: true, code: true, name: true } },
        createdBy: { select: { id: true, name: true } },
      },
    }),
  ])
  return { data, pagination: paginationMeta(input.page, input.pageSize, total) }
}

/** Shared by driver advances, repayments and earnings payouts. */
async function driverCashLeg(
  prisma: PrismaClient,
  input: {
    driverId: string
    purpose: Extract<AccountPurpose, 'DRIVER_ADVANCE' | 'DRIVER_EARNINGS'>
    cashboxAccountId: string
    amount: string
    description: string
    createdById: string
    clientMutationId?: string
    /** `out`: cash leaves the cashbox. `in`: cash enters the cashbox. */
    direction: 'out' | 'in'
    limit?: 'advance-outstanding' | 'earnings-owed'
    canApprove?: boolean
  },
) {
  return financialTransaction(prisma, async (tx) => {
    if (input.clientMutationId) {
      const existing = await tx.ledgerEntry.findUnique({ where: { clientMutationId: input.clientMutationId } })
      if (existing) return existing
    }
    const { main } = await driverMainAccount(tx, input.driverId)
    // Same lock order as the hand-over (driver MAIN first), so the two serialize and cannot deadlock.
    await lockAccount(tx, main.id)
    const amount = money(input.amount)
    if (amount.lte(0)) throw new AppError('INVALID_AMOUNT', 'Amount must be greater than zero.', 400)
    await assertInternalCashboxAccount(tx, input.cashboxAccountId, main.currencyId)
    await lockAccount(tx, input.cashboxAccountId)

    const account = await ensureDriverAccount(tx, input.driverId, main.currencyId, input.purpose)
    await lockAccount(tx, account.id)
    const balance = (await getAccountBalance(tx, account.id)).balance

    if (input.limit === 'advance-outstanding' && amount.gt(balance)) {
      throw new AppError('REPAYMENT_EXCEEDS_OUTSTANDING', `This is more than the advance outstanding (${balance.toFixed(2)}).`, 422)
    }
    if (input.limit === 'earnings-owed' && amount.gt(balance.negated())) {
      throw new AppError('PAYOUT_EXCEEDS_OWED', `This is more than the earnings owed (${balance.negated().toFixed(2)}).`, 422)
    }

    if (input.direction === 'out') {
      await assertCashAvailable(tx, input.cashboxAccountId, amount, input.purpose === 'DRIVER_ADVANCE' ? 'this advance' : 'this payout')
      await enforceApprovalThreshold(tx, { currencyId: main.currencyId, amount, canApprove: input.canApprove, actorId: input.createdById, what: input.purpose === 'DRIVER_ADVANCE' ? 'A driver advance' : 'A driver payout', entityType: 'Account', entityId: account.id })
    }

    const isAdvance = input.purpose === 'DRIVER_ADVANCE'
    const now = new Date()
    const common = { currencyId: main.currencyId, occurredAt: now, createdById: input.createdById, referenceType: 'MANUAL' as const }
    const entry = await createLedgerEntry(tx, {
      ...common,
      accountId: account.id,
      type: isAdvance ? (input.direction === 'out' ? 'ADVANCE' : 'REPAYMENT') : 'DRIVER_EARNING',
      description: input.description,
      // Advance given: driver owes more (debit). Repaid: credit. Earnings paid out: debit (we owe less).
      debit: input.direction === 'out' ? amount : 0,
      credit: input.direction === 'out' ? 0 : amount,
      clientMutationId: input.clientMutationId,
    })
    await createLedgerEntry(tx, {
      ...common,
      accountId: input.cashboxAccountId,
      type: isAdvance ? (input.direction === 'out' ? 'ADVANCE' : 'REPAYMENT') : 'DRIVER_EARNING',
      referenceId: entry.id,
      description: `${input.direction === 'out' ? 'Cash out' : 'Cash in'} — ${input.description}`,
      debit: input.direction === 'out' ? 0 : amount,
      credit: input.direction === 'out' ? amount : 0,
      clientMutationId: input.clientMutationId ? `${input.clientMutationId}-cashbox` : undefined,
    })

    await writeAudit(tx, {
      userId: input.createdById,
      action: 'PAYMENT',
      entityType: 'LedgerEntry',
      entityId: entry.id,
      afterJson: entry,
    })
    return entry
  }, () => (input.clientMutationId ? prisma.ledgerEntry.findUnique({ where: { clientMutationId: input.clientMutationId } }) : Promise.resolve(null)))
}

export const giveDriverAdvance = (
  prisma: PrismaClient,
  input: { driverId: string; cashboxAccountId: string; amount: string; description: string; createdById: string; clientMutationId?: string; canApprove?: boolean },
) => driverCashLeg(prisma, { ...input, purpose: 'DRIVER_ADVANCE', direction: 'out' })

export const repayDriverAdvance = (
  prisma: PrismaClient,
  input: { driverId: string; cashboxAccountId: string; amount: string; description: string; createdById: string; clientMutationId?: string },
) => driverCashLeg(prisma, { ...input, purpose: 'DRIVER_ADVANCE', direction: 'in', limit: 'advance-outstanding' })

export const payDriverEarnings = (
  prisma: PrismaClient,
  input: { driverId: string; cashboxAccountId: string; amount: string; description: string; createdById: string; clientMutationId?: string; canApprove?: boolean },
) => driverCashLeg(prisma, { ...input, purpose: 'DRIVER_EARNINGS', direction: 'out', limit: 'earnings-owed' })

export { driverMoneyToStrings }

/** Every driver with their four separate balances, for the Hand Over Money screen. */
export async function listDriverMoneyOverview(prisma: PrismaClient, input: { activeOnly?: boolean } = {}) {
  const drivers = await prisma.driver.findMany({
    where: input.activeOnly ? { status: { not: 'OFF_DUTY' } } : undefined,
    orderBy: { name: 'asc' },
    select: { id: true, code: true, name: true, phone: true, status: true },
  })
  const rows = await Promise.all(
    drivers.map(async (driver) => {
      const [moneySummary, lastHandover] = await Promise.all([
        getDriverMoney(prisma, driver.id),
        prisma.handover.findFirst({
          where: { driverId: driver.id },
          orderBy: { handedOverAt: 'desc' },
          select: { handedOverAt: true, handoverNumber: true },
        }),
      ])
      return { driver, money: moneySummary, lastHandover }
    }),
  )
  return { data: rows }
}
