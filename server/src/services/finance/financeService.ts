import { randomUUID } from 'node:crypto'
import { checkFee, postTransferFee, type FeeBorneBy } from './transferFee.js'
import { SYSTEM_EXPENSE_KEYS } from '../master/settingsService.js'
import type { Prisma, PrismaClient } from '@prisma/client'
import { nextNumber } from '../numberSequence.js'
import { createLedgerEntries, createLedgerEntry, getAccountBalance, ensureCustomerAccount, type LedgerEntryInput } from './ledger.js'
import { buildLedgerWithRunningBalance, getLatestLedgerActivityBatch } from './accountLedger.js'
import { getAccountBalancesBatch, getOutstandingAccountIdsPaginated } from './accountBalance.js'
import { businessDate, dbDateFromDay, expenseDayFilter } from '../../utils/businessDay.js'
import { writeAudit } from '../../middleware/auth.js'
import { AppError } from '../../utils/errors.js'
import { d, money } from '../../utils/decimal.js'
import { paginationMeta, type PaginationParams } from '../../utils/pagination.js'
import { financialTransaction, lockRow, lockRows } from './concurrency.js'
import { assertInternalCashboxAccount } from './cashbox.js'
import { FEE_ON_TOP_PREFIX } from '../analytics/transferFees.js'
import { assertCashAvailable, enforceApprovalThreshold } from './limits.js'
import { refreshDeliveryPaymentStatuses } from '../customer/paymentStatusRefresh.js'

function mapAccountParty(account: {
  type: string
  label?: string | null
  customer?: { id: string; code: string; name: string; phone: string } | null
  merchant?: { id: string; code: string; name: string; phone: string | null } | null
  driver?: { id: string; code: string; name: string; phone: string } | null
  employee?: { id: string; code: string; name: string; phone: string } | null
}) {
  if (account.customer) {
    return {
      partyId: account.customer.id,
      partyType: 'CUSTOMER' as const,
      code: account.customer.code,
      name: account.customer.name,
      phone: account.customer.phone,
    }
  }
  if (account.merchant) {
    return {
      partyId: account.merchant.id,
      partyType: 'MERCHANT' as const,
      code: account.merchant.code,
      name: account.merchant.name,
      phone: account.merchant.phone ?? '',
    }
  }
  if (account.driver) {
    return {
      partyId: account.driver.id,
      partyType: 'DRIVER' as const,
      code: account.driver.code,
      name: account.driver.name,
      phone: account.driver.phone,
    }
  }
  if (account.employee) {
    return {
      partyId: account.employee.id,
      partyType: 'EMPLOYEE' as const,
      code: account.employee.code,
      name: account.employee.name,
      phone: account.employee.phone,
    }
  }
  return {
    partyId: null,
    partyType: account.type as 'INTERNAL',
    code: '—',
    name: account.label?.trim() || 'Internal Account',
    phone: '',
  }
}

function buildAccountWhere(input: {
  type?: string
  search?: string
  outstanding?: boolean
  currencyId?: string
}): Prisma.AccountWhereInput {
  const where: Prisma.AccountWhereInput = {}
  if (input.type) where.type = input.type as Prisma.EnumAccountTypeFilter['equals']
  if (input.currencyId) where.currencyId = input.currencyId

  if (input.search) {
    const q = input.search
    where.OR = [
      { customer: { OR: [{ name: { contains: q, mode: 'insensitive' } }, { code: { contains: q, mode: 'insensitive' } }, { phone: { contains: q, mode: 'insensitive' } }] } },
      { merchant: { OR: [{ name: { contains: q, mode: 'insensitive' } }, { code: { contains: q, mode: 'insensitive' } }] } },
      { driver: { OR: [{ name: { contains: q, mode: 'insensitive' } }, { code: { contains: q, mode: 'insensitive' } }, { phone: { contains: q, mode: 'insensitive' } }] } },
      { employee: { OR: [{ name: { contains: q, mode: 'insensitive' } }, { code: { contains: q, mode: 'insensitive' } }, { phone: { contains: q, mode: 'insensitive' } }] } },
    ]
  }

  return where
}

export async function getAccountsSummary(prisma: PrismaClient, where: Prisma.AccountWhereInput = {}) {
  const accounts = await prisma.account.findMany({
    where,
    include: { currency: true },
  })

  const outstandingByCurrency = new Map<string, ReturnType<typeof money>>()
  const outstandingByType = {
    CUSTOMER: new Map<string, ReturnType<typeof money>>(),
    MERCHANT: new Map<string, ReturnType<typeof money>>(),
    DRIVER: new Map<string, ReturnType<typeof money>>(),
    EMPLOYEE: new Map<string, ReturnType<typeof money>>(),
  }
  let outstandingAccountCount = 0

  // One query for every account's balance (a query per account is very slow on a far database).
  const balances = await getAccountBalancesBatch(prisma, accounts.map((a) => a.id))
  for (const account of accounts) {
    const bal = money(balances.get(account.id)?.balance ?? '0')
    if (bal.lte(0)) continue
    outstandingAccountCount += 1
    const code = account.currency.code
    outstandingByCurrency.set(code, (outstandingByCurrency.get(code) ?? money(0)).plus(bal))
    const typeMap = outstandingByType[account.type as keyof typeof outstandingByType]
    if (typeMap) typeMap.set(code, (typeMap.get(code) ?? money(0)).plus(bal))
  }

  const toArray = (m: Map<string, ReturnType<typeof money>>) =>
    [...m.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([code, amount]) => ({
      code,
      amount: amount.toFixed(2),
    }))

  return {
    accountCount: accounts.length,
    outstandingAccountCount,
    outstandingByCurrency: toArray(outstandingByCurrency),
    receivablesByCurrency: toArray(outstandingByType.CUSTOMER),
    driverBalancesByCurrency: toArray(outstandingByType.DRIVER),
    merchantBalancesByCurrency: toArray(outstandingByType.MERCHANT),
    employeeBalancesByCurrency: toArray(outstandingByType.EMPLOYEE),
  }
}

export async function listAccounts(
  prisma: PrismaClient,
  input: PaginationParams & { type?: string; search?: string; outstanding?: boolean; currencyId?: string },
) {
  const where = buildAccountWhere(input)
  const include = {
    currency: true,
    customer: true,
    merchant: true,
    driver: true,
    employee: true,
  } as const

  const enrichRow = async (
    account: Awaited<ReturnType<typeof prisma.account.findMany>>[number] & {
      currency: { id: string; code: string; name: string }
      customer?: { id: string; code: string; name: string; phone: string } | null
      merchant?: { id: string; code: string; name: string; phone: string | null } | null
      driver?: { id: string; code: string; name: string; phone: string } | null
      employee?: { id: string; code: string; name: string; phone: string } | null
    },
    balanceRow: { debit: string; credit: string; balance: string },
    lastActivityAt: string | null,
  ) => {
    const party = mapAccountParty(account)
    const bal = money(balanceRow.balance)
    return {
      id: account.id,
      type: account.type,
      status: account.status,
      currency: account.currency,
      ...party,
      debit: balanceRow.debit,
      credit: balanceRow.credit,
      balance: balanceRow.balance,
      balanceStatus: bal.gt(0) ? 'outstanding' as const : bal.eq(0) ? 'settled' as const : 'open' as const,
      lastActivityAt,
    }
  }

  if (input.outstanding != null && !input.search && !input.currencyId) {
    const { ids, total } = await getOutstandingAccountIdsPaginated(prisma, {
      type: input.type,
      outstanding: input.outstanding,
      skip: input.skip,
      take: input.take,
    })
    const accounts = ids.length
      ? await prisma.account.findMany({ where: { id: { in: ids } }, include })
      : []
    const orderMap = new Map(ids.map((id, i) => [id, i]))
    accounts.sort((a, b) => (orderMap.get(a.id) ?? 0) - (orderMap.get(b.id) ?? 0))
    const balances = await getAccountBalancesBatch(prisma, ids)
    const latest = await getLatestLedgerActivityBatch(prisma, accounts.map((a) => a.id))
    const data = await Promise.all(
      accounts.map((account, i) =>
        enrichRow(
          account,
          balances.get(account.id) ?? { debit: '0.00', credit: '0.00', balance: '0.00' },
          latest[i]?.occurredAt?.toISOString() ?? null,
        ),
      ),
    )
    const summary = await getAccountsSummary(prisma, where)
    return { data, pagination: paginationMeta(input.page, input.pageSize, total), summary }
  }

  const [total, accounts] = await Promise.all([
    prisma.account.count({ where }),
    prisma.account.findMany({
      where,
      skip: input.skip,
      take: input.take,
      include,
      orderBy: { createdAt: 'desc' },
    }),
  ])

  const balances = await getAccountBalancesBatch(prisma, accounts.map((a) => a.id))
  const latest = await getLatestLedgerActivityBatch(prisma, accounts.map((a) => a.id))

  let data = await Promise.all(
    accounts.map((account, i) =>
      enrichRow(
        account,
        balances.get(account.id) ?? { debit: '0.00', credit: '0.00', balance: '0.00' },
        latest[i]?.occurredAt?.toISOString() ?? null,
      ),
    ),
  )

  if (input.outstanding === true) {
    data = data.filter((a) => money(a.balance).gt(0))
  } else if (input.outstanding === false) {
    data = data.filter((a) => money(a.balance).lte(0))
  }

  const summary = await getAccountsSummary(prisma, where)
  return {
    data,
    pagination: paginationMeta(
      input.page,
      input.pageSize,
      input.outstanding != null && input.search ? data.length : total,
    ),
    summary,
  }
}

export async function getAccountLedger(
  prisma: PrismaClient,
  accountId: string,
  input: PaginationParams & {
    entryType?: string
    from?: Date
    to?: Date
  },
) {
  const account = await prisma.account.findUnique({
    where: { id: accountId },
    include: { currency: true, customer: true, merchant: true, driver: true, employee: true },
  })
  if (!account) throw new AppError('ACCOUNT_NOT_FOUND', 'Account not found.', 404)

  const where: Prisma.LedgerEntryWhereInput = { accountId }
  if (input.entryType) where.type = input.entryType as Prisma.EnumLedgerEntryTypeFilter['equals']
  if (input.from || input.to) {
    where.occurredAt = {}
    if (input.from) where.occurredAt.gte = input.from
    if (input.to) where.occurredAt.lte = input.to
  }

  const allWithBalance = await buildLedgerWithRunningBalance(prisma, accountId)
  const filtered = allWithBalance.filter((entry) => {
    if (input.entryType && entry.type !== input.entryType) return false
    if (input.from && entry.occurredAt < input.from) return false
    if (input.to && entry.occurredAt > input.to) return false
    return true
  })

  const total = filtered.length
  const page = filtered.slice(input.skip, input.skip + input.take)
  // P0-6: mark the two legs of an order deposit, so the screen reverses them as a deposit (not as a plain entry).
  const manualRefs = [...new Set(page.filter((e) => e.referenceType === 'MANUAL' && e.referenceId).map((e) => e.referenceId!))]
  const orderIds = manualRefs.length
    ? new Set((await prisma.customerOrder.findMany({ where: { id: { in: manualRefs } }, select: { id: true } })).map((o) => o.id))
    : new Set<string>()
  const data = page.map((e) => ({
    ...e,
    depositOrderId: e.referenceType === 'MANUAL' && (e.type === 'ADVANCE' || e.type === 'COLLECTION') && e.referenceId && orderIds.has(e.referenceId) ? e.referenceId : null,
  }))
  const balance = await getAccountBalance(prisma, accountId)
  const party = mapAccountParty(account)

  return {
    account: { ...account, ...party },
    balance: {
      debit: balance.debit.toFixed(2),
      credit: balance.credit.toFixed(2),
      balance: balance.balance.toFixed(2),
    },
    data,
    pagination: paginationMeta(input.page, input.pageSize, total),
  }
}

/**
 * Money moving between the company and a customer or a merchant.
 *  - Customer pays us:  customer account is credited, the cashbox receives cash (debit).
 *  - We pay a merchant: merchant account is credited, the cashbox pays cash out (credit).
 * Drivers and employees have their own screens (hand over, advances) so their balances
 * cannot be changed by accident from here.
 */
export async function recordPayment(
  prisma: PrismaClient,
  input: {
    accountId: string
    amount: string
    paymentMethod: string
    reference?: string
    notes?: string
    occurredAt?: Date
    createdById: string
    clientMutationId?: string
    cashboxAccountId?: string
    /** What a customer's payment is for. Required by the API for customers. */
    appliesTo?: 'SHIPPING' | 'GOODS'
    /** The customer pays more than they owe and the extra is to be kept as a clearly recorded credit. */
    allowCredit?: boolean
    /** The person holds the approve right (needed above the Admin-set approval limit). */
    canApprove?: boolean
    /** Fee taken by the money-transfer service on a customer's payment (see transferFee.ts). */
    transferFee?: string
    feeBorneBy?: FeeBorneBy
    /**
     * Fee percent added on top of a customer's payment for sending their money outside (chosen by the Admin). The
     * customer pays amount + fee, all of it reaches the cashbox, and the fee is a line of its own on their account.
     */
    addFeePercent?: string
  },
) {
  return financialTransaction(prisma, async (tx) => {
    await lockRows(tx, 'accounts', [input.accountId, ...(input.cashboxAccountId ? [input.cashboxAccountId] : [])])
    // Acceptance audit D5: a retried payment (same client id, e.g. after a network timeout) returns the payment
    // already recorded instead of re-running the overpayment checks against the new balance and failing.
    if (input.clientMutationId) {
      const done = await tx.ledgerEntry.findUnique({ where: { clientMutationId: input.clientMutationId } })
      if (done) {
        if (done.accountId !== input.accountId) throw new AppError('DUPLICATE_REQUEST_ID', 'This request id was already used for another account.', 409)
        return done
      }
    }
    const account = await tx.account.findUnique({ where: { id: input.accountId } })
    if (!account) throw new AppError('ACCOUNT_NOT_FOUND', 'Account not found.', 404)

    if (account.type !== 'CUSTOMER' && account.type !== 'MERCHANT') {
      throw new AppError(
        'PAYMENT_NOT_SUPPORTED',
        'Use Hand Over Money for drivers and Give Advance / Money Back for employees.',
        422,
      )
    }
    const customerPays = account.type === 'CUSTOMER'

    const baseAmount = money(input.amount)
    if (baseAmount.lte(0)) throw new AppError('INVALID_AMOUNT', 'Amount must be greater than zero.', 400)
    const addPercent = d(input.addFeePercent ?? 0)
    if (addPercent.gt(0) && !customerPays) throw new AppError('FEE_NOT_SUPPORTED', 'A transfer fee applies only to money a customer pays.', 422)
    if (addPercent.gt(0) && input.transferFee && money(input.transferFee).gt(0)) throw new AppError('TWO_TRANSFER_FEES', 'Use one transfer fee: either add a percentage on top, or enter the fee that was taken from the money sent.', 422)
    const addedFee = money(baseAmount.times(addPercent).div(100))
    const amount = money(baseAmount.plus(addedFee))
    const fee = customerPays ? checkFee(amount, input.transferFee, input.feeBorneBy) : money(0)
    if (!customerPays && input.transferFee && money(input.transferFee).gt(0)) throw new AppError('FEE_NOT_SUPPORTED', 'A transfer fee applies only to money a customer sends.', 422)
    if (fee.gt(0) && !input.cashboxAccountId) throw new AppError('CASHBOX_REQUIRED', 'Select the cashbox that received the money (the amount after the fee).', 422)
    // A fee the customer bears is charged too, so it counts in what the customer owes before this payment.
    const feeOwed = fee.gt(0) && input.feeBorneBy === 'CUSTOMER' ? fee : addedFee

    // Every payment goes through its office's cashbox, whatever the method: customers into Lebanon, merchants from Turkey.
    if (!input.cashboxAccountId) {
      throw new AppError('CASHBOX_REQUIRED', customerPays ? 'Select the Lebanon cashbox that receives this payment.' : 'Select the Turkey cashbox this merchant is paid from.', 422)
    }
    await assertInternalCashboxAccount(tx, input.cashboxAccountId, account.currencyId, customerPays ? 'CUSTOMER_PAYS' : 'MERCHANT_PAID')

    // Hard limits (D-2). Money out: the cashbox must hold it and, for a merchant, it cannot exceed what we owe.
    const owedNow = (await getAccountBalance(tx, account.id)).balance
    let creditPart = money(0)
    if (customerPays) {
      const owedWithFee = money(owedNow.plus(feeOwed))
      if (amount.gt(owedWithFee.gt(0) ? owedWithFee : 0)) {
        creditPart = money(amount.minus(owedWithFee.gt(0) ? owedWithFee : 0))
        if (!input.allowCredit) {
          throw new AppError(
            'CUSTOMER_OVERPAYMENT',
            owedNow.gt(0)
              ? `This customer owes ${owedNow.toFixed(2)} and the payment is ${amount.toFixed(2)}. Enter the amount owed, or confirm that the extra ${creditPart.toFixed(2)} is kept as customer credit.`
              : `This customer owes nothing. Confirm that the whole payment of ${amount.toFixed(2)} is kept as customer credit.`,
            422,
          )
        }
      }
    } else {
      if (amount.gt(owedNow.gt(0) ? owedNow : 0)) {
        throw new AppError(
          'MERCHANT_OVERPAYMENT',
          `We owe this merchant ${owedNow.gt(0) ? owedNow.toFixed(2) : '0.00'} and the payment is ${amount.toFixed(2)}. A payment cannot be more than what we owe (paying ahead is not available until an advance process is approved).`,
          422,
        )
      }
      if (input.cashboxAccountId) await assertCashAvailable(tx, input.cashboxAccountId, amount, 'this payment')
      await enforceApprovalThreshold(tx, { currencyId: account.currencyId, amount, canApprove: input.canApprove, actorId: input.createdById, what: 'A merchant payment', entityType: 'Account', entityId: account.id })
    }

    const baseDescription = input.notes?.trim()
      ? `${input.paymentMethod}: ${input.notes}`
      : `Payment via ${input.paymentMethod}`
    const withFee = addedFee.gt(0) ? `${baseDescription} (${baseAmount.toFixed(2)} + ${addedFee.toFixed(2)} transfer fee ${addPercent.toString()}%)` : baseDescription
    const description = creditPart.gt(0) ? `${withFee} (includes ${creditPart.toFixed(2)} kept as customer credit)` : withFee

    const occurredAt = input.occurredAt ?? new Date()
    const entries: LedgerEntryInput[] = [{
      id: randomUUID(),
      accountId: account.id,
      type: 'PAYMENT',
      referenceType: 'MANUAL',
      description,
      debit: 0,
      // Only what goes to the goods or the shipping; an added transfer fee is charged and paid on lines of its own.
      credit: customerPays ? baseAmount : amount,
      currencyId: account.currencyId,
      occurredAt,
      createdById: input.createdById,
      clientMutationId: input.clientMutationId,
      appliesTo: customerPays ? input.appliesTo : undefined,
    }]

    if (input.cashboxAccountId) {
      entries.push({
        accountId: input.cashboxAccountId,
        type: 'PAYMENT',
        referenceType: 'MANUAL',
        referenceId: entries[0].id,
        description: customerPays ? `Cash in — ${description}${fee.gt(0) ? ` (after a ${fee.toFixed(2)} transfer fee)` : ''}` : `Cash out — ${description}`,
        debit: customerPays ? money(amount.minus(fee)) : 0,
        credit: customerPays ? 0 : amount,
        currencyId: account.currencyId,
        occurredAt,
        createdById: input.createdById,
        clientMutationId: input.clientMutationId ? `${input.clientMutationId}-cashbox` : undefined,
      })
    }

    if (addedFee.gt(0)) {
      entries.push({
        accountId: account.id,
        type: 'ADDITIONAL_FEE',
        referenceType: 'MANUAL',
        referenceId: entries[0].id,
        description: `Money transfer fee ${addPercent.toString()}% on ${baseAmount.toFixed(2)}`,
        debit: addedFee,
        credit: 0,
        currencyId: account.currencyId,
        occurredAt,
        createdById: input.createdById,
        clientMutationId: `${FEE_ON_TOP_PREFIX}${entries[0].id}`,
      }, {
        accountId: account.id,
        type: 'ADDITIONAL_FEE',
        referenceType: 'MANUAL',
        referenceId: entries[0].id,
        description: `Money transfer fee paid (${input.paymentMethod})`,
        debit: 0,
        credit: addedFee,
        currencyId: account.currencyId,
        occurredAt,
        createdById: input.createdById,
        clientMutationId: `${FEE_ON_TOP_PREFIX}paid:${entries[0].id}`,
      })
    }

    const [entry] = await createLedgerEntries(tx, entries)

    await writeAudit(tx, {
      userId: input.createdById,
      action: 'PAYMENT',
      entityType: 'LedgerEntry',
      entityId: entry.id,
      afterJson: { ...entry, ...(addedFee.gt(0) ? { addedTransferFee: addedFee.toFixed(2), addedTransferFeePercent: addPercent.toString() } : {}), transferFee: fee.toFixed(2), feeBorneBy: fee.gt(0) ? input.feeBorneBy : null },
    })
    if (fee.gt(0)) {
      await postTransferFee(tx, { customerAccountId: account.id, currencyId: account.currencyId, fee, borneBy: input.feeBorneBy!, referenceId: entry.id, occurredAt: entry.occurredAt, createdById: input.createdById, label: `payment ${entry.entryNumber}`, clientMutationId: input.clientMutationId, sourceType: 'PaymentTransferFee', sourceId: entry.id })
    }

    // P0-2: a shipping payment at the office changes what is left at the door of this customer's deliveries.
    if (customerPays && account.customerId) await refreshDeliveryPaymentStatuses(tx, [account.customerId])

    return entry
  }, () => (input.clientMutationId ? prisma.ledgerEntry.findUnique({ where: { clientMutationId: input.clientMutationId } }) : Promise.resolve(null)))
}

export async function recordCharge(
  prisma: PrismaClient,
  input: {
    accountId: string
    amount: string
    description: string
    type?: 'SHIPPING_CHARGE' | 'GOODS_CHARGE' | 'ADDITIONAL_FEE'
    referenceType?: 'SHIPMENT' | 'MANUAL'
    referenceId?: string
    notes?: string
    occurredAt?: Date
    createdById: string
    clientMutationId?: string
  },
) {
  return financialTransaction(prisma, async (tx) => {
    const account = await tx.account.findUnique({ where: { id: input.accountId } })
    if (!account) throw new AppError('ACCOUNT_NOT_FOUND', 'Account not found.', 404)
    if (account.type !== 'CUSTOMER' && account.type !== 'MERCHANT') {
      throw new AppError(
        'CHARGE_NOT_SUPPORTED',
        'Charges can only be added to customers and merchants.',
        422,
      )
    }

    const amount = money(input.amount)
    if (amount.lte(0)) throw new AppError('INVALID_AMOUNT', 'Amount must be greater than zero.', 400)

    const description = input.notes?.trim()
      ? `${input.description} — ${input.notes}`
      : input.description

    const entry = await createLedgerEntry(tx, {
      accountId: account.id,
      type: input.type ?? 'ADDITIONAL_FEE',
      referenceType: input.referenceType ?? 'MANUAL',
      referenceId: input.referenceId,
      description,
      debit: amount,
      credit: 0,
      currencyId: account.currencyId,
      occurredAt: input.occurredAt ?? new Date(),
      createdById: input.createdById,
      clientMutationId: input.clientMutationId,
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

export async function createExpense(
  prisma: PrismaClient,
  input: {
    /** Built-in key. Optional when `categoryId` is given. */
    category?: import('@prisma/client').ExpenseCategory
    /** Admin-managed category chosen by the person. */
    categoryId?: string
    office?: import('@prisma/client').ExpenseOffice
    expenseType?: 'FIXED' | 'VARIABLE'
    isRecurring?: boolean
    recurrenceDay?: number
    amount: string
    currencyId: string
    expenseDate: Date
    description: string
    loadId?: string
    merchantId?: string
    driverId?: string
    employeeId?: string
    reference?: string
    notes?: string
    createdById: string
    clientMutationId?: string
    role?: import('@prisma/client').UserRole
    cashboxAccountId?: string
    canApprove?: boolean
  },
) {
  if (input.role === 'TURKEY_OPERATIONS' && input.office && input.office !== 'TURKEY') {
    throw new AppError('FORBIDDEN', 'Turkey operations may only record Turkey office expenses.', 403)
  }
  if (input.role === 'LEBANON_OPERATIONS' && input.office && input.office !== 'LEBANON') {
    throw new AppError('FORBIDDEN', 'Lebanon operations may only record Lebanon office expenses.', 403)
  }
  const office =
    input.role === 'TURKEY_OPERATIONS'
      ? 'TURKEY'
      : input.role === 'LEBANON_OPERATIONS'
        ? 'LEBANON'
        : input.office ?? 'COMPANY'

  return financialTransaction(prisma, async (tx) => {
    if (input.clientMutationId) {
      const existing = await tx.expense.findUnique({ where: { clientMutationId: input.clientMutationId } })
      if (existing) return existing
    }

    if (input.cashboxAccountId) {
      await lockRow(tx, 'accounts', input.cashboxAccountId)
      await assertInternalCashboxAccount(tx, input.cashboxAccountId, input.currencyId)
      await assertCashAvailable(tx, input.cashboxAccountId, money(input.amount), 'this expense')
    }
    await enforceApprovalThreshold(tx, { currencyId: input.currencyId, amount: input.amount, canApprove: input.canApprove, actorId: input.createdById, what: 'An expense', entityType: 'Expense' })
    const resolved = await resolveExpenseCategory(tx, input.categoryId, input.category)
    const expenseNumber = await nextNumber(tx, 'expense', 'EXP-', 4)
    const expense = await tx.expense.create({
      data: {
        expenseNumber,
        category: resolved.key,
        categoryId: resolved.id,
        office,
        expenseType: input.expenseType ?? 'VARIABLE',
        isRecurring: input.isRecurring ?? false,
        recurrenceDay: input.recurrenceDay,
        amount: money(input.amount).toString(),
        currencyId: input.currencyId,
        expenseDate: input.expenseDate,
        description: input.description,
        loadId: input.loadId,
        merchantId: input.merchantId,
        driverId: input.driverId,
        employeeId: input.employeeId,
        reference: input.reference,
        notes: input.notes,
        createdById: input.createdById,
        clientMutationId: input.clientMutationId,
      },
      include: { currency: true, load: true, merchant: true, driver: true, employee: true, createdBy: { select: { name: true } } },
    })

    if (input.cashboxAccountId) {
      await createLedgerEntry(tx, {
        accountId: input.cashboxAccountId,
        type: 'EXPENSE',
        referenceType: 'EXPENSE',
        referenceId: expense.id,
        description: `Cash out — ${input.description}`,
        debit: 0,
        credit: money(input.amount),
        currencyId: input.currencyId,
        occurredAt: input.expenseDate,
        createdById: input.createdById,
        clientMutationId: input.clientMutationId ? `${input.clientMutationId}-cashbox` : undefined,
      })
    }

    await writeAudit(tx, {
      userId: input.createdById,
      action: 'EXPENSE',
      entityType: 'Expense',
      entityId: expense.id,
      afterJson: expense,
    })

    return expense
  }, () => (input.clientMutationId ? prisma.expense.findUnique({ where: { clientMutationId: input.clientMutationId } }) : Promise.resolve(null)))
}

export async function listExpenses(
  prisma: PrismaClient,
  input: PaginationParams & {
    search?: string
    loadId?: string
    category?: string
    categoryId?: string
    currencyId?: string
    merchantId?: string
    driverId?: string
    employeeId?: string
    from?: Date
    to?: Date
    loadLinked?: boolean
    office?: string
    role?: import('@prisma/client').UserRole
  },
) {
  const where: Prisma.ExpenseWhereInput = {}
  if (input.role === 'TURKEY_OPERATIONS') where.office = 'TURKEY'
  if (input.role === 'LEBANON_OPERATIONS') where.office = 'LEBANON'
  if (input.office && !input.role) where.office = input.office as Prisma.EnumExpenseOfficeFilter['equals']
  if (input.loadId) where.loadId = input.loadId
  if (input.category) where.category = input.category as Prisma.EnumExpenseCategoryFilter['equals']
  if (input.categoryId) where.categoryId = input.categoryId
  if (input.currencyId) where.currencyId = input.currencyId
  if (input.merchantId) where.merchantId = input.merchantId
  if (input.driverId) where.driverId = input.driverId
  if (input.employeeId) where.employeeId = input.employeeId
  if (input.loadLinked === true) where.loadId = { not: null }
  if (input.loadLinked === false) where.loadId = null
  if (input.from || input.to) {
    where.expenseDate = expenseDayFilter({ gte: input.from, lte: input.to })
  }
  if (input.search) {
    where.OR = [
      { expenseNumber: { contains: input.search, mode: 'insensitive' } },
      { description: { contains: input.search, mode: 'insensitive' } },
      { reference: { contains: input.search, mode: 'insensitive' } },
      { load: { loadNumber: { contains: input.search, mode: 'insensitive' } } },
    ]
  }

  const [total, data] = await Promise.all([
    prisma.expense.count({ where }),
    prisma.expense.findMany({
      where,
      skip: input.skip,
      take: input.take,
      orderBy: { expenseDate: 'desc' },
      include: {
        currency: true,
        load: { select: { id: true, loadNumber: true } },
        merchant: { select: { id: true, code: true, name: true } },
        driver: { select: { id: true, code: true, name: true } },
        employee: { select: { id: true, code: true, name: true } },
                createdBy: { select: { id: true, name: true } },
        categoryDef: { select: { id: true, name: true } },
      },
    }),
  ])
  const builtinNames = new Map(
    (await prisma.expenseCategoryDef.findMany({ where: { key: { not: null } }, select: { key: true, name: true } })).map((c) => [c.key as string, c.name]),
  )
  const labelled = data.map((e) => ({ ...e, categoryLabel: e.categoryDef?.name ?? builtinNames.get(e.category) ?? e.category }))
  const amountRows = await prisma.expense.groupBy({
    by: ['currencyId'],
    where: { ...where, reversedAt: null },
    _sum: { amount: true },
    _count: { _all: true },
  })
  const currencies = await prisma.currency.findMany({
    where: { id: { in: amountRows.map((r) => r.currencyId) } },
  })
  const currencyMap = new Map(currencies.map((c) => [c.id, c.code]))
  const totalsByCurrency = amountRows.map((row) => ({
    code: currencyMap.get(row.currencyId) ?? '?',
    amount: money(row._sum.amount?.toString() ?? '0').toFixed(2),
    count: row._count._all,
  }))

  const loadLinkedCount = await prisma.expense.count({ where: { ...where, loadId: { not: null } } })
  const operatingCount = await prisma.expense.count({ where: { ...where, loadId: null } })

  return {
    data: labelled,
    pagination: paginationMeta(input.page, input.pageSize, total),
    summary: {
      totalExpenses: total,
      loadLinkedCount,
      operatingCount,
      totalsByCurrency,
    },
  }
}

export async function listSettlements(
  prisma: PrismaClient,
  input: PaginationParams & {
    search?: string
    accountId?: string
    accountType?: string
    status?: string
    currencyId?: string
    from?: Date
    to?: Date
  },
) {
  const where: Prisma.SettlementWhereInput = {}
  if (input.accountId) where.accountId = input.accountId
  if (input.status) where.status = input.status as Prisma.EnumSettlementStatusFilter['equals']
  if (input.currencyId) where.currencyId = input.currencyId
  if (input.from || input.to) {
    where.settledAt = {}
    if (input.from) where.settledAt.gte = input.from
    if (input.to) where.settledAt.lte = input.to
  }
  if (input.accountType) {
    where.account = { type: input.accountType as Prisma.EnumAccountTypeFilter['equals'] }
  }
  if (input.search) {
    where.OR = [
      { settlementNumber: { contains: input.search, mode: 'insensitive' } },
      { notes: { contains: input.search, mode: 'insensitive' } },
      { account: { driver: { name: { contains: input.search, mode: 'insensitive' } } } },
      { account: { employee: { name: { contains: input.search, mode: 'insensitive' } } } },
    ]
  }

  const [total, data] = await Promise.all([
    prisma.settlement.count({ where }),
    prisma.settlement.findMany({
      where,
      skip: input.skip,
      take: input.take,
      orderBy: { settledAt: 'desc' },
      include: {
        currency: true,
        account: {
          include: { customer: true, merchant: true, driver: true, employee: true },
        },
      },
    }),
  ])

  const mapped = data.map((s) => {
    const party = s.account ? mapAccountParty(s.account) : null
    return {
      ...s,
      systemBalance: money(s.systemBalance.toString()).toFixed(2),
      submittedAmount: money(s.submittedAmount.toString()).toFixed(2),
      difference: money(s.difference.toString()).toFixed(2),
      accountName: party?.name ?? '—',
      accountCode: party?.code ?? '—',
      accountType: s.account?.type ?? null,
      partyId: party?.partyId ?? null,
    }
  })

  const [pending, matched, difference] = await Promise.all([
    prisma.settlement.count({ where: { ...where, status: 'PENDING' } }),
    prisma.settlement.count({ where: { ...where, status: 'MATCHED' } }),
    prisma.settlement.count({ where: { ...where, status: 'DIFFERENCE' } }),
  ])

  return {
    data: mapped,
    pagination: paginationMeta(input.page, input.pageSize, total),
    summary: { pending, matched, difference, totalSettlements: total },
  }
}

export async function createSettlement(
  prisma: PrismaClient,
  input: {
    accountId: string
    submittedAmount: string
    notes?: string
    settledAt?: Date
    createdById: string
    clientMutationId?: string
  },
) {
  return financialTransaction(prisma, async (tx) => {
    if (input.clientMutationId) {
      const existing = await tx.settlement.findUnique({ where: { clientMutationId: input.clientMutationId } })
      if (existing) return existing
    }

    const account = await tx.account.findUnique({ where: { id: input.accountId } })
    if (!account) throw new AppError('ACCOUNT_NOT_FOUND', 'Account not found.', 404)

    const balance = await getAccountBalance(tx, account.id)
    const submitted = money(input.submittedAmount)
    const systemBalance = balance.balance
    const difference = money(submitted.minus(systemBalance))
    const status = difference.eq(0) ? 'MATCHED' : 'DIFFERENCE'

    const settlementNumber = await nextNumber(tx, 'settlement', 'SET-', 4)
    const settlement = await tx.settlement.create({
      data: {
        settlementNumber,
        accountId: account.id,
        systemBalance: systemBalance.toString(),
        submittedAmount: submitted.toString(),
        difference: difference.toString(),
        currencyId: account.currencyId,
        status,
        notes: input.notes,
        settledAt: input.settledAt ?? new Date(),
        createdById: input.createdById,
        clientMutationId: input.clientMutationId,
      },
      include: { currency: true, account: { include: { driver: true, employee: true } } },
    })

    // A settlement is a count-versus-system record only. It never moves money or clears a
    // balance. Cash from drivers goes through Hand Over Money; employee advances go through
    // Money Back. A difference stays outstanding until someone resolves it explicitly.

    await writeAudit(tx, {
      userId: input.createdById,
      action: 'SETTLEMENT',
      entityType: 'Settlement',
      entityId: settlement.id,
      afterJson: settlement,
    })

    return settlement
  }, () => (input.clientMutationId ? prisma.settlement.findUnique({ where: { clientMutationId: input.clientMutationId } }) : Promise.resolve(null)))
}

export async function recordAdvance(
  prisma: PrismaClient,
  input: {
    employeeAccountId: string
    amount: string
    description: string
    createdById: string
    clientMutationId?: string
    cashboxAccountId?: string
    canApprove?: boolean
  },
) {
  return financialTransaction(prisma, async (tx) => {
    await lockRows(tx, 'accounts', [input.employeeAccountId, ...(input.cashboxAccountId ? [input.cashboxAccountId] : [])])
    const account = await tx.account.findUnique({ where: { id: input.employeeAccountId } })
    if (!account || account.type !== 'EMPLOYEE') {
      throw new AppError('ACCOUNT_NOT_FOUND', 'Employee account not found.', 404)
    }

    const amount = money(input.amount)
    if (amount.lte(0)) throw new AppError('INVALID_AMOUNT', 'Amount must be greater than zero.', 400)

    if (!input.cashboxAccountId) {
      throw new AppError('CASHBOX_REQUIRED', 'Select the cashbox that funds this advance.', 422)
    }
    await assertInternalCashboxAccount(tx, input.cashboxAccountId, account.currencyId)
    await assertCashAvailable(tx, input.cashboxAccountId, amount, 'this advance')
    await enforceApprovalThreshold(tx, { currencyId: account.currencyId, amount, canApprove: input.canApprove, actorId: input.createdById, what: 'An advance', entityType: 'Account', entityId: account.id })

    const entry = await createLedgerEntry(tx, {
      accountId: account.id,
      type: 'ADVANCE',
      referenceType: 'MANUAL',
      description: input.description,
      debit: amount,
      credit: 0,
      currencyId: account.currencyId,
      occurredAt: new Date(),
      createdById: input.createdById,
      clientMutationId: input.clientMutationId,
    })

    await createLedgerEntry(tx, {
      accountId: input.cashboxAccountId,
      type: 'ADVANCE',
      referenceType: 'MANUAL',
      referenceId: entry.id,
      description: `Cash out — ${input.description}`,
      debit: 0,
      credit: amount,
      currencyId: account.currencyId,
      occurredAt: new Date(),
      createdById: input.createdById,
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

export async function recordRepayment(
  prisma: PrismaClient,
  input: {
    employeeAccountId: string
    amount: string
    description: string
    createdById: string
    clientMutationId?: string
    cashboxAccountId?: string
  },
) {
  return financialTransaction(prisma, async (tx) => {
    await lockRows(tx, 'accounts', [input.employeeAccountId, ...(input.cashboxAccountId ? [input.cashboxAccountId] : [])])
    const account = await tx.account.findUnique({ where: { id: input.employeeAccountId } })
    if (!account || account.type !== 'EMPLOYEE') {
      throw new AppError('ACCOUNT_NOT_FOUND', 'Employee account not found.', 404)
    }

    const amount = money(input.amount)
    if (amount.lte(0)) throw new AppError('INVALID_AMOUNT', 'Amount must be greater than zero.', 400)

    if (!input.cashboxAccountId) {
      throw new AppError('CASHBOX_REQUIRED', 'Select the cashbox receiving this repayment.', 422)
    }
    await assertInternalCashboxAccount(tx, input.cashboxAccountId, account.currencyId)

    const balance = await getAccountBalance(tx, account.id)
    if (amount.gt(balance.balance)) {
      throw new AppError(
        'REPAYMENT_EXCEEDS_OUTSTANDING',
        `Repayment exceeds outstanding advance (${balance.balance.toFixed(2)}).`,
        422,
      )
    }

    const entry = await createLedgerEntry(tx, {
      accountId: account.id,
      type: 'REPAYMENT',
      referenceType: 'MANUAL',
      description: input.description,
      debit: 0,
      credit: amount,
      currencyId: account.currencyId,
      occurredAt: new Date(),
      createdById: input.createdById,
      clientMutationId: input.clientMutationId,
    })

    await createLedgerEntry(tx, {
      accountId: input.cashboxAccountId,
      type: 'REPAYMENT',
      referenceType: 'MANUAL',
      referenceId: entry.id,
      description: `Cash in — ${input.description}`,
      debit: amount,
      credit: 0,
      currencyId: account.currencyId,
      occurredAt: new Date(),
      createdById: input.createdById,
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

export async function createTransfer(
  prisma: PrismaClient,
  input: {
    fromAccountId: string
    toAccountId: string
    amount: string
    /** Fee/commission charged on the sending side. The receiver gets (amount - feeAmount). */
    feeAmount?: string
    feeDescription?: string
    reference?: string
    notes?: string
    transferredAt?: string
    createdById: string
    clientMutationId?: string
    canApprove?: boolean
  },
) {
  return financialTransaction(prisma, async (tx) => {
    if (input.fromAccountId === input.toAccountId) {
      throw new AppError('TRANSFER_SAME_ACCOUNT', 'Transfer accounts must differ.', 422)
    }

    if (input.clientMutationId) {
      const existing = await tx.transfer.findUnique({ where: { clientMutationId: input.clientMutationId } })
      if (existing) return existing
    }

    await lockRows(tx, 'accounts', [input.fromAccountId, input.toAccountId])
    const [from, to] = await Promise.all([
      tx.account.findUnique({ where: { id: input.fromAccountId } }),
      tx.account.findUnique({ where: { id: input.toAccountId } }),
    ])
    if (!from || !to) throw new AppError('ACCOUNT_NOT_FOUND', 'Account not found.', 404)
    if (from.currencyId !== to.currencyId) {
      throw new AppError('TRANSFER_CURRENCY_MISMATCH', 'Transfer requires same currency on both accounts.', 422)
    }
    // Finance review 8 Dec 2026: a transfer moved money out of a driver's cash or a customer's account into a cashbox,
    // creating cash that never arrived (and bypassing the hand-over). Cash moves only between cashboxes; balances move
    // only between two accounts of the same non-cash kind; driver money moves only by hand-over, advance or payout.
    if (from.type === 'DRIVER' || to.type === 'DRIVER') {
      throw new AppError('TRANSFER_ACCOUNT_TYPE', 'Driver money moves only by hand over, advance or payout, not by transfer.', 422)
    }
    if ((from.type === 'INTERNAL') !== (to.type === 'INTERNAL') || from.type !== to.type) {
      throw new AppError('TRANSFER_ACCOUNT_TYPE', 'A transfer moves cash between two cashboxes, or a balance between two accounts of the same kind. Record a payment, expense or refund instead.', 422)
    }

    const amount = money(input.amount)
    const fee = input.feeAmount ? money(input.feeAmount) : money(0)
    if (amount.lte(0)) throw new AppError('INVALID_AMOUNT', 'Amount must be greater than zero.', 400)
    if (fee.lt(0)) throw new AppError('INVALID_FEE', 'Fee cannot be negative.', 400)
    if (fee.gte(amount)) throw new AppError('FEE_EXCEEDS_AMOUNT', 'Fee must be less than the transfer amount.', 422)

    const receivedAmount = amount.minus(fee)
    // Cash leaving a cashbox must be there; other accounts are not cash.
    if (from.type === 'INTERNAL') await assertCashAvailable(tx, from.id, amount, 'this transfer')
    await enforceApprovalThreshold(tx, { currencyId: from.currencyId, amount, canApprove: input.canApprove, actorId: input.createdById, what: 'A transfer', entityType: 'Account', entityId: from.id })

    const transferredAt = input.transferredAt ? new Date(input.transferredAt) : new Date()

    const transferNumber = await nextNumber(tx, 'transfer', 'TRF-', 4)
    const transfer = await tx.transfer.create({
      data: {
        transferNumber,
        fromAccountId: from.id,
        toAccountId: to.id,
        amount: amount.toString(),
        receivedAmount: receivedAmount.toString(),
        feeAmount: fee.toString(),
        feeDescription: input.feeDescription,
        currencyId: from.currencyId,
        reference: input.reference,
        notes: input.notes,
        transferredAt,
        createdById: input.createdById,
        clientMutationId: input.clientMutationId,
      },
    })

    // Debit the full amount (including fee) from the sender
    await createLedgerEntry(tx, {
      accountId: from.id,
      type: 'TRANSFER',
      referenceType: 'TRANSFER',
      referenceId: transfer.id,
      description: input.notes ?? `Transfer out ${transferNumber}${fee.gt(0) ? ` (incl. ${fee.toFixed(2)} fee)` : ''}`,
      debit: 0,
      credit: amount,
      currencyId: from.currencyId,
      occurredAt: transfer.transferredAt,
      createdById: input.createdById,
    })

    // Credit only the received amount to the destination
    await createLedgerEntry(tx, {
      accountId: to.id,
      type: 'TRANSFER',
      referenceType: 'TRANSFER',
      referenceId: transfer.id,
      description: input.notes ?? `Transfer in ${transferNumber}`,
      debit: receivedAmount,
      credit: 0,
      currencyId: to.currencyId,
      occurredAt: transfer.transferredAt,
      createdById: input.createdById,
    })

    // When a fee applies, record it as an expense on the sending account (stays in the sender's office)
    if (fee.gt(0)) {
      // The fee left the cashbox inside the transfer legs, so the expense posts no ledger line of its own (nonCash) and
      // is linked to the transfer: reversing the transfer voids it (finance review 8 Dec 2026).
      const expenseNumber = await nextNumber(tx, 'expense', 'EXP-', 4)
      await tx.expense.create({
        data: {
          expenseNumber,
          category: 'OTHER',
          office: from.label?.toLowerCase().includes('turkey') ? 'TURKEY' : 'LEBANON',
          expenseType: 'VARIABLE',
          amount: fee.toString(),
          currencyId: from.currencyId,
          expenseDate: dbDateFromDay(businessDate(transfer.transferredAt)),
          description: input.feeDescription ?? `Transfer fee for ${transferNumber}`,
          reference: transferNumber,
          createdById: input.createdById,
          nonCash: true,
          sourceType: 'Transfer',
          sourceId: transfer.id,
        },
      })
    }

    await writeAudit(tx, {
      userId: input.createdById,
      action: 'TRANSFER',
      entityType: 'Transfer',
      entityId: transfer.id,
      afterJson: transfer,
    })

    return transfer
  }, () => (input.clientMutationId ? prisma.transfer.findUnique({ where: { clientMutationId: input.clientMutationId } }) : Promise.resolve(null)))
}

export async function listCollections(
  prisma: PrismaClient,
  input: PaginationParams & {
    search?: string
    deliveryId?: string
    shipmentId?: string
    customerId?: string
    driverId?: string
    currencyId?: string
    collectedFrom?: Date
    collectedTo?: Date
  },
) {
  const where: Prisma.CollectionWhereInput = {}

  if (input.deliveryId) where.deliveryId = input.deliveryId
  if (input.shipmentId) where.shipmentId = input.shipmentId
  if (input.customerId) where.customerId = input.customerId
  if (input.driverId) where.driverId = input.driverId
  if (input.currencyId) where.currencyId = input.currencyId

  if (input.collectedFrom || input.collectedTo) {
    where.collectedAt = {}
    if (input.collectedFrom) where.collectedAt.gte = input.collectedFrom
    if (input.collectedTo) where.collectedAt.lte = input.collectedTo
  }

  if (input.search) {
    where.OR = [
      { collectionNumber: { contains: input.search, mode: 'insensitive' } },
      { reference: { contains: input.search, mode: 'insensitive' } },
      { notes: { contains: input.search, mode: 'insensitive' } },
      { customer: { name: { contains: input.search, mode: 'insensitive' } } },
      { shipment: { shipmentNumber: { contains: input.search, mode: 'insensitive' } } },
      { delivery: { deliveryNumber: { contains: input.search, mode: 'insensitive' } } },
    ]
  }

  const [total, data] = await Promise.all([
    prisma.collection.count({ where }),
    prisma.collection.findMany({
      where,
      skip: input.skip,
      take: input.take,
      orderBy: { collectedAt: 'desc' },
      include: {
        currency: true,
        customer: { select: { id: true, code: true, name: true, phone: true } },
        driver: { select: { id: true, code: true, name: true } },
        shipment: { select: { id: true, shipmentNumber: true, status: true } },
        delivery: {
          select: {
            id: true,
            deliveryNumber: true,
            deliveryStatus: true,
            paymentStatus: true,
            amountDue: true,
            amountCollected: true,
          },
        },
        createdBy: { select: { id: true, name: true, email: true } },
      },
    }),
  ])

  const amountRows = await prisma.collection.groupBy({
    by: ['currencyId'],
    where: { ...where, reversedAt: null },
    _sum: { amount: true },
    _count: { _all: true },
  })
  const currencies = await prisma.currency.findMany({
    where: { id: { in: amountRows.map((r) => r.currencyId) } },
  })
  const currencyMap = new Map(currencies.map((c) => [c.id, c.code]))
  const totalsByCurrency = amountRows.map((row) => ({
    currencyId: row.currencyId,
    code: currencyMap.get(row.currencyId) ?? '?',
    amount: money(row._sum.amount?.toString() ?? '0').toFixed(2),
    count: row._count._all,
  }))

  return {
    data,
    pagination: paginationMeta(input.page, input.pageSize, total),
    summary: { totalCollections: total, totalsByCurrency },
  }
}

function debtDirection(accountType: string, balance: ReturnType<typeof money>): 'OWES_US' | 'WE_OWE' {
  if (accountType === 'MERCHANT') return balance.gt(0) ? 'WE_OWE' : 'OWES_US'
  return balance.gt(0) ? 'OWES_US' : 'WE_OWE'
}

export async function listOutstandingDebts(
  prisma: PrismaClient,
  input: PaginationParams & {
    accountType?: string
    direction?: 'OWES_US' | 'WE_OWE'
    search?: string
    currencyId?: string
  },
) {
  const where: Prisma.AccountWhereInput = { type: { in: ['CUSTOMER', 'MERCHANT', 'DRIVER', 'EMPLOYEE'] } }
  if (input.accountType) where.type = input.accountType as Prisma.EnumAccountTypeFilter['equals']
  if (input.currencyId) where.currencyId = input.currencyId
  if (input.search) {
    const q = input.search
    where.OR = [
      { customer: { OR: [{ name: { contains: q, mode: 'insensitive' } }, { code: { contains: q, mode: 'insensitive' } }] } },
      { merchant: { name: { contains: q, mode: 'insensitive' } } },
      { driver: { name: { contains: q, mode: 'insensitive' } } },
      { employee: { name: { contains: q, mode: 'insensitive' } } },
    ]
  }

  const accounts = await prisma.account.findMany({
    where,
    include: {
      currency: true,
      customer: true,
      merchant: true,
      driver: true,
      employee: true,
    },
    orderBy: { createdAt: 'asc' },
  })

  const rows: Array<{
    accountId: string
    accountType: string
    party: ReturnType<typeof mapAccountParty>
    partyId: string | null
    direction: string
    status: string
    currency: { id: string; code: string }
    balance: string
    signedBalance: string
    debitTotal: string
    creditTotal: string
    since: string | null
    lastActivity: string | null
    lastEntryType: string | null
    lastDescription: string | null
    lastCreatedBy: string | null
  }> = []
  // Every account is looked at at the same time (a far database makes one-after-another very slow).
  await Promise.all(accounts.map(async (account) => {
    const balanceRow = await getAccountBalance(prisma, account.id)
    const bal = balanceRow.balance
    if (bal.eq(0)) return
    const direction = debtDirection(account.type, bal)
    if (input.direction && direction !== input.direction) return

    const party = mapAccountParty(account)
    const [firstEntry, lastEntry] = await Promise.all([
      prisma.ledgerEntry.findFirst({
      where: { accountId: account.id },
      orderBy: { occurredAt: 'asc' },
      select: { occurredAt: true },
    }),
      prisma.ledgerEntry.findFirst({
      where: { accountId: account.id },
      orderBy: { occurredAt: 'desc' },
      select: {
        occurredAt: true,
        type: true,
        description: true,
        createdBy: { select: { name: true } },
      },
    }),
    ])
    rows.push({
      accountId: account.id,
      accountType: account.type,
      party,
      partyId: party.partyId,
      direction,
      status: 'OPEN',
      currency: account.currency,
      balance: money(bal.abs()).toFixed(2),
      signedBalance: bal.toFixed(2),
      debitTotal: balanceRow.debit.toFixed(2),
      creditTotal: balanceRow.credit.toFixed(2),
      since: firstEntry?.occurredAt?.toISOString() ?? null,
      lastActivity: lastEntry?.occurredAt?.toISOString() ?? null,
      lastEntryType: lastEntry?.type ?? null,
      lastDescription: lastEntry?.description ?? null,
      lastCreatedBy: lastEntry?.createdBy?.name ?? null,
    })
  }))

  rows.sort((a, b) => (b.lastActivity ?? '').localeCompare(a.lastActivity ?? ''))

  const skip = input.skip ?? 0
  const take = input.take ?? rows.length
  const pageRows = rows.slice(skip, skip + take)

  return {
    data: pageRows,
    pagination: paginationMeta(input.page, input.pageSize, rows.length),
    summary: {
      totalOpenAccounts: rows.length,
      owesUs: rows.filter((r) => r.direction === 'OWES_US').length,
      weOwe: rows.filter((r) => r.direction === 'WE_OWE').length,
      byType: ['CUSTOMER', 'MERCHANT', 'DRIVER', 'EMPLOYEE'].map((type) => ({
        type,
        count: rows.filter((r) => r.accountType === type).length,
      })),
    },
  }
}

export { recordCollection } from './ledger.js'
export { ensureCustomerAccount }


/**
 * Works out which category an expense belongs to.
 * - A category the person picked (`categoryId`) must exist and be switched on. Built-in categories keep their
 *   original key (so reports and driver costs behave as before); custom ones are stored as OTHER plus the link.
 * - Older callers that only send the built-in key are linked to that built-in row.
 */
const systemCategory = () => new AppError('SYSTEM_CATEGORY', 'This category is recorded only by the system (cash counts, driver shortages, goods refunds). Choose another one.', 422)

export async function resolveExpenseCategory(
  tx: Prisma.TransactionClient,
  categoryId: string | undefined,
  key: import('@prisma/client').ExpenseCategory | undefined,
): Promise<{ id: string | null; key: import('@prisma/client').ExpenseCategory }> {
  if (categoryId) {
    const row = await tx.expenseCategoryDef.findUnique({ where: { id: categoryId } })
    if (!row) throw new AppError('CATEGORY_NOT_FOUND', 'That expense category does not exist.', 404)
    if (!row.active) throw new AppError('CATEGORY_INACTIVE', 'That expense category is switched off. Choose another one.', 422)
    if (row.key && (SYSTEM_EXPENSE_KEYS as readonly string[]).includes(row.key)) throw systemCategory()
    return { id: row.id, key: row.key ?? 'OTHER' }
  }
  if (!key) throw new AppError('CATEGORY_REQUIRED', 'Choose an expense category.', 422)
  if ((SYSTEM_EXPENSE_KEYS as readonly string[]).includes(key)) throw systemCategory()
  const builtin = await tx.expenseCategoryDef.findUnique({ where: { key } })
  return { id: builtin?.id ?? null, key }
}

// ── Merchant payables ────────────────────────────────────────────────────────
// Shows what the company currently owes each merchant, with the customers whose
// receivings created that obligation.
export async function getMerchantPayables(prisma: PrismaClient) {
  const merchants = await prisma.merchant.findMany({
    where: { status: 'ACTIVE', account: { isNot: null } },
    include: {
      account: { include: { currency: true } },
      receivings: {
        where: { goodsResponsibility: 'COMPANY_ADVANCES', goodsPostedAt: { not: null } },
        include: { customer: { select: { id: true, code: true, name: true } } },
        orderBy: { receivedAt: 'desc' },
      },
    },
    orderBy: { name: 'asc' },
  })

  const result = await Promise.all(
    merchants
      .filter((m) => m.account)
      .map(async (m) => {
        const { balance } = await getAccountBalance(prisma, m.account!.id)
        return {
          merchantId: m.id,
          merchantCode: m.code,
          merchantName: m.name,
          currency: m.account!.currency.code,
          balance: balance.toFixed(2),
          customers: m.receivings.map((r) => ({
            customerId: r.customer.id,
            customerCode: r.customer.code,
            customerName: r.customer.name,
            receivingId: r.id,
            receivingNumber: r.receivingNumber,
            goodsValue: r.goodsInvoiceValue.toFixed(2),
            fundedAmount: (r.goodsFundedAmount ?? r.goodsInvoiceValue).toFixed(2),
            paymentStatus: r.goodsPaymentStatus,
          })),
        }
      }),
  )

  return result.filter((r) => r.customers.length > 0 || Number(r.balance) !== 0)
}

// ── Daily cashbox ─────────────────────────────────────────────────────────────
export async function getDailyCashbox(
  prisma: PrismaClient,
  accountId: string,
  opts: { from?: Date; to?: Date },
) {
  const account = await prisma.account.findUnique({
    where: { id: accountId },
    include: { currency: true },
  })
  if (!account) throw new AppError('ACCOUNT_NOT_FOUND', 'Account not found.', 404)

  const where: Prisma.LedgerEntryWhereInput = { accountId }
  if (opts.from || opts.to) {
    where.occurredAt = {}
    if (opts.from) where.occurredAt.gte = opts.from
    if (opts.to) where.occurredAt.lte = new Date(opts.to.getTime() + 86400000 - 1)
  }

  const entries = await prisma.ledgerEntry.findMany({
    where,
    orderBy: { occurredAt: 'asc' },
    select: { id: true, type: true, description: true, debit: true, credit: true, occurredAt: true, referenceType: true, referenceId: true },
  })

  // Group by calendar day (UTC date YYYY-MM-DD)
  const days = new Map<string, { debit: import('../../utils/decimal.js').Decimal; credit: import('../../utils/decimal.js').Decimal; entries: typeof entries }>()
  for (const e of entries) {
    const day = e.occurredAt.toISOString().slice(0, 10)
    if (!days.has(day)) days.set(day, { debit: money(0), credit: money(0), entries: [] })
    const d = days.get(day)!
    d.debit = d.debit.plus(e.debit.toString())
    d.credit = d.credit.plus(e.credit.toString())
    d.entries.push(e)
  }

  // Calculate opening balance before the first day
  let runningBalance = money(0)
  if (opts.from) {
    const prev = await prisma.ledgerEntry.aggregate({
      where: { accountId, occurredAt: { lt: opts.from } },
      _sum: { debit: true, credit: true },
    })
    runningBalance = money(prev._sum.debit?.toString() ?? '0').minus(prev._sum.credit?.toString() ?? '0')
  }

  const result = []
  for (const [day, data] of Array.from(days.entries()).sort()) {
    const openingBalance = runningBalance.toFixed(2)
    runningBalance = runningBalance.plus(data.debit.toString()).minus(data.credit.toString())
    result.push({
      date: day,
      openingBalance,
      inflow: data.debit.toFixed(2),
      outflow: data.credit.toFixed(2),
      closingBalance: runningBalance.toFixed(2),
      entries: data.entries.map((e) => ({
        id: e.id,
        entryType: e.type,
        amount: e.debit.gt(0) ? e.debit.toFixed(2) : `-${e.credit.toFixed(2)}`,
        isInflow: e.debit.gt(0),
        description: e.description,
        referenceType: e.referenceType,
        referenceId: e.referenceId,
        createdAt: e.occurredAt.toISOString(),
      })),
    })
  }

  return result
}

// ── Office expense report ─────────────────────────────────────────────────────
export async function getOfficeExpenseReport(
  prisma: PrismaClient,
  opts: { office?: 'TURKEY' | 'LEBANON'; expenseType?: 'FIXED' | 'VARIABLE'; from?: Date; to?: Date },
) {
  const where: Prisma.ExpenseWhereInput = { reversedAt: null }
  if (opts.office) where.office = opts.office
  else where.office = { in: ['TURKEY', 'LEBANON'] }
  if (opts.expenseType) where.expenseType = opts.expenseType

  if (opts.from || opts.to) {
    where.expenseDate = expenseDayFilter({ gte: opts.from, lte: opts.to })
  }

  const expenses = await prisma.expense.findMany({
    where,
    include: {
      currency: { select: { code: true } },
      categoryDef: { select: { name: true } },
    },
    orderBy: [{ expenseDate: 'desc' }, { createdAt: 'desc' }],
  })

  // Aggregate totals by office × currency × type
  const summaryMap = new Map<string, { office: string; currency: string; expenseType: string; total: import('../../utils/decimal.js').Decimal }>()
  for (const e of expenses) {
    const k = `${e.office}:${e.currency.code}:${e.expenseType}`
    if (!summaryMap.has(k)) summaryMap.set(k, { office: e.office, currency: e.currency.code, expenseType: e.expenseType, total: money(0) })
    summaryMap.get(k)!.total = summaryMap.get(k)!.total.plus(e.amount.toString())
  }

  return {
    summary: Array.from(summaryMap.values()).map((s) => ({ ...s, total: s.total.toFixed(2) })),
    detail: expenses.map((e) => ({
      id: e.id,
      expenseNumber: e.expenseNumber,
      office: e.office,
      expenseType: e.expenseType,
      isRecurring: e.isRecurring,
      category: e.categoryDef?.name ?? e.category,
      description: e.description,
      amount: e.amount.toFixed(2),
      currency: e.currency.code,
      expenseDate: e.expenseDate.toISOString().slice(0, 10),
      reference: e.reference,
    })),
  }
}
