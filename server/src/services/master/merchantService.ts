import type { Prisma, PrismaClient } from '@prisma/client'
import { nextNumber } from '../numberSequence.js'
import { writeAudit } from '../../middleware/auth.js'
import { AppError } from '../../utils/errors.js'
import { money } from '../../utils/decimal.js'
import { ensureMerchantAccount, getAccountBalance } from '../finance/ledger.js'
import { getAccountBalancesBatch } from '../finance/accountBalance.js'
import { buildLedgerWithRunningBalance } from '../finance/accountLedger.js'
import { paginationMeta, type PaginationParams } from '../../utils/pagination.js'

function buildMerchantWhere(input: {
  search?: string
  status?: string
  merchantType?: string
}): Prisma.MerchantWhereInput {
  const where: Prisma.MerchantWhereInput = {}
  if (input.status) where.status = input.status as Prisma.EnumMerchantStatusFilter['equals']
  if (input.merchantType) where.merchantType = input.merchantType as Prisma.EnumMerchantTypeFilter['equals']
  if (input.search) {
    where.OR = [
      { name: { contains: input.search, mode: 'insensitive' } },
      { code: { contains: input.search, mode: 'insensitive' } },
      { phone: { contains: input.search, mode: 'insensitive' } },
    ]
  }
  return where
}

export async function listMerchants(
  prisma: PrismaClient,
  input: PaginationParams & { search?: string; status?: string; merchantType?: string },
) {
  const where = buildMerchantWhere(input)

  const [total, data] = await Promise.all([
    prisma.merchant.count({ where }),
    prisma.merchant.findMany({
      where,
      skip: input.skip,
      take: input.take,
      orderBy: { name: 'asc' },
      include: { account: { include: { currency: true } } },
    }),
  ])

  // Everything the page needs is asked at the same time and in a few grouped queries (a query per merchant is very
  // slow on a far database).
  const merchantIds = data.map((m) => m.id)
  const [shipmentCounts, balances, active] = await Promise.all([
    prisma.shipment.groupBy({ by: ['merchantId'], where: { merchantId: { in: merchantIds } }, _count: { _all: true } }),
    getAccountBalancesBatch(prisma, data.flatMap((m) => (m.account ? [m.account.id] : []))),
    prisma.merchant.count({ where: { ...where, status: 'ACTIVE' } }),
  ])
  const shipmentsOf = new Map(shipmentCounts.map((r) => [r.merchantId, r._count._all]))
  const linkedShipments = shipmentCounts.reduce((sum, r) => sum + r._count._all, 0)
  const enriched = data.map((merchant) => {
    const balance = merchant.account ? balances.get(merchant.account.id) : undefined
    return {
      ...merchant,
      accountId: merchant.account?.id ?? null,
      shipmentCount: shipmentsOf.get(merchant.id) ?? 0,
      balance: balance ? balance.balance : '0.00',
      debit: balance ? balance.debit : '0.00',
      credit: balance ? balance.credit : '0.00',
      currency: merchant.account?.currency ?? null,
    }
  })

  const outstandingByCurrency = new Map<string, ReturnType<typeof money>>()
  for (const row of enriched) {
    if (money(row.balance).lte(0) || !row.currency) continue
    const code = row.currency.code
    outstandingByCurrency.set(code, (outstandingByCurrency.get(code) ?? money(0)).plus(row.balance))
  }

  return {
    data: enriched,
    pagination: paginationMeta(input.page, input.pageSize, total),
    summary: {
      totalMerchants: total,
      activeMerchants: active,
      linkedShipments,
      outstandingByCurrency: [...outstandingByCurrency.entries()]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([code, amount]) => ({ code, amount: amount.toFixed(2) })),
    },
  }
}

export async function getMerchantDetail(prisma: PrismaClient, id: string) {
  const merchant = await prisma.merchant.findUnique({
    where: { id },
    include: { account: { include: { currency: true } } },
  })
  if (!merchant) throw new AppError('MERCHANT_NOT_FOUND', 'Merchant not found.', 404)

  const [shipments, receivings, balance, ledgerEntries] = await Promise.all([
    prisma.shipment.findMany({
      where: { merchantId: id },
      orderBy: { createdAt: 'desc' },
      take: 20,
      include: { customer: { select: { name: true, code: true } } },
    }),
    prisma.receiving.findMany({
      where: { merchantId: id },
      orderBy: { receivedAt: 'desc' },
      take: 20,
      include: { customer: { select: { name: true, code: true } } },
    }),
    merchant.account ? getAccountBalance(prisma, merchant.account.id) : null,
    merchant.account ? buildLedgerWithRunningBalance(prisma, merchant.account.id) : Promise.resolve([]),
  ])

  return {
    merchant: {
      ...merchant,
      accountId: merchant.account?.id ?? null,
      shipmentCount: shipments.length,
      balance: balance ? balance.balance.toFixed(2) : '0.00',
      debit: balance ? balance.debit.toFixed(2) : '0.00',
      credit: balance ? balance.credit.toFixed(2) : '0.00',
      currency: merchant.account?.currency ?? null,
    },
    accountId: merchant.account?.id ?? null,
    balance: balance
      ? { debit: balance.debit.toFixed(2), credit: balance.credit.toFixed(2), balance: balance.balance.toFixed(2) }
      : null,
    shipments,
    receivings,
    ledgerEntries,
  }
}

export async function createMerchant(
  prisma: PrismaClient,
  input: {
    name: string
    phone?: string
    address?: string
    notes?: string
    merchantType?: 'MERCHANT' | 'SUPPLIER' | 'TRADER'
    userId: string
  },
) {
  return prisma.$transaction(async (tx) => {
    const usd = await tx.currency.findUniqueOrThrow({ where: { code: 'USD' } })
    const code = await nextNumber(tx, 'merchant', 'M-', 3)
    const merchant = await tx.merchant.create({
      data: {
        code,
        name: input.name,
        phone: input.phone,
        address: input.address,
        notes: input.notes,
        merchantType: input.merchantType ?? 'MERCHANT',
        status: 'ACTIVE',
      },
    })

    await ensureMerchantAccount(tx, merchant.id, usd.id)

    await writeAudit(prisma, {
      userId: input.userId,
      action: 'CREATE',
      entityType: 'Merchant',
      entityId: merchant.id,
      afterJson: merchant,
    })

    return merchant
  })
}

export async function updateMerchant(
  prisma: PrismaClient,
  id: string,
  input: {
    name?: string
    phone?: string
    address?: string
    notes?: string
    status?: 'ACTIVE' | 'INACTIVE'
    merchantType?: 'MERCHANT' | 'SUPPLIER' | 'TRADER'
    userId: string
  },
) {
  const existing = await prisma.merchant.findUnique({ where: { id } })
  if (!existing) throw new AppError('MERCHANT_NOT_FOUND', 'Merchant not found.', 404)

  const merchant = await prisma.merchant.update({
    where: { id },
    data: {
      name: input.name,
      phone: input.phone,
      address: input.address,
      notes: input.notes,
      status: input.status,
      merchantType: input.merchantType,
    },
  })

  await writeAudit(prisma, {
    userId: input.userId,
    action: 'UPDATE',
    entityType: 'Merchant',
    entityId: id,
    beforeJson: existing,
    afterJson: merchant,
  })

  return merchant
}

export async function getMerchantDeleteEligibility(prisma: PrismaClient, id: string) {
  const merchant = await prisma.merchant.findUnique({ where: { id } })
  if (!merchant) throw new AppError('MERCHANT_NOT_FOUND', 'Merchant not found.', 404)

  const [shipments, receivings, expenses, ledgerCount] = await Promise.all([
    prisma.shipment.count({ where: { merchantId: id } }),
    prisma.receiving.count({ where: { merchantId: id } }),
    prisma.expense.count({ where: { merchantId: id } }),
    prisma.ledgerEntry.count({ where: { account: { merchantId: id, type: 'MERCHANT' } } }),
  ])

  const blockers: string[] = []
  if (shipments) blockers.push(`${shipments} shipment(s)`)
  if (receivings) blockers.push(`${receivings} receiving(s)`)
  if (expenses) blockers.push(`${expenses} expense(s)`)
  if (ledgerCount) blockers.push(`${ledgerCount} ledger entry(ies)`)

  return {
    canHardDelete: blockers.length === 0,
    blockers,
    suggestArchive: blockers.length > 0,
  }
}

export async function deleteMerchantSafe(prisma: PrismaClient, id: string, userId: string) {
  const eligibility = await getMerchantDeleteEligibility(prisma, id)
  if (!eligibility.canHardDelete) {
    throw new AppError(
      'MERCHANT_DELETE_BLOCKED',
      `Cannot delete this merchant because they have ${eligibility.blockers.join(', ')}. Archive instead.`,
      409,
      { blockers: eligibility.blockers },
    )
  }

  const merchant = await prisma.merchant.findUnique({
    where: { id },
    include: { account: true },
  })
  if (!merchant) throw new AppError('MERCHANT_NOT_FOUND', 'Merchant not found.', 404)

  await prisma.$transaction(async (tx) => {
    if (merchant.account) {
      await tx.account.delete({ where: { id: merchant.account.id } })
    }
    await tx.merchant.delete({ where: { id } })
  })

  await writeAudit(prisma, {
    userId,
    action: 'DELETE',
    entityType: 'Merchant',
    entityId: id,
    beforeJson: merchant,
  })
}
