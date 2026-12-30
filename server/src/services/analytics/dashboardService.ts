import type { PrismaClient, UserRole } from '@prisma/client'
import { d, money } from '../../utils/decimal.js'
import { getAccountBalancesBatch } from '../finance/accountBalance.js'
import { customerTransferFees, transferFeeIncome } from './transferFees.js'

function toCurrencyArray(rows: Array<{ code: string; amount: string }>) {
  return rows.sort((a, b) => a.code.localeCompare(b.code))
}

async function sumByCurrencyFromShipments(prisma: PrismaClient) {
  const rows = await prisma.shipment.groupBy({
    by: ['shippingCurrencyId'],
    _sum: { finalShippingCharge: true },
    where: { status: { notIn: ['RECEIVED', 'WAITING_FOR_LOAD'] } },
  })
  const currencies = await prisma.currency.findMany({
    where: { id: { in: rows.map((r) => r.shippingCurrencyId) } },
  })
  const map = new Map(currencies.map((c) => [c.id, c.code]))
  return toCurrencyArray(
    rows.map((r) => ({
      code: map.get(r.shippingCurrencyId) ?? '?',
      amount: money(r._sum.finalShippingCharge?.toString() ?? '0').toFixed(2),
    })),
  )
}

/**
 * Shipping money actually received: delivery payments plus customer payments marked "Shipping".
 * This is the company's income (see docs/FINANCIAL_DEFINITIONS.md). Goods money is not included.
 */
async function shippingCollectedByCurrency(prisma: PrismaClient) {
  const rows = await prisma.ledgerEntry.groupBy({
    by: ['currencyId', 'type', 'appliesTo'],
    where: { account: { type: 'CUSTOMER' }, type: { in: ['COLLECTION', 'PAYMENT'] } },
    _sum: { credit: true, debit: true },
  })
  const currencies = await prisma.currency.findMany({ where: { id: { in: rows.map((r) => r.currencyId) } } })
  const code = new Map(currencies.map((c) => [c.id, c.code]))
  const totals = new Map<string, ReturnType<typeof money>>()
  for (const r of rows) {
    if (r.type === 'PAYMENT' && r.appliesTo !== 'SHIPPING') continue
    const c = code.get(r.currencyId) ?? '?'
    // Net of reversals: a reversed payment comes back as a debit of the same kind.
    totals.set(c, (totals.get(c) ?? money(0)).plus(r._sum.credit?.toString() ?? '0').minus(r._sum.debit?.toString() ?? '0'))
  }
  // A transfer fee the customer bore is charged back and counted when paid: take it off the payment (review 8 Dec 2026).
  for (const f of await customerTransferFees(prisma)) {
    const c = code.get(f.currencyId) ?? (await prisma.currency.findUnique({ where: { id: f.currencyId } }))?.code ?? '?'
    totals.set(c, (totals.get(c) ?? money(0)).minus(f.amount))
  }
  return toCurrencyArray([...totals.entries()].map(([c, amount]) => ({ code: c, amount: amount.toFixed(2) })))
}

/** Commission earned on goods we funded (counted when posted, shown apart from cash received). */
async function commissionEarnedByCurrency(prisma: PrismaClient) {
  const rows = await prisma.ledgerEntry.groupBy({
    by: ['currencyId'],
    where: { account: { type: 'CUSTOMER' }, type: 'COMMISSION' },
    _sum: { debit: true, credit: true },
  })
  // X1a: commission given back with goods refunds (settlements in force) is no longer earned.
  const refunds = await prisma.goodsReturnSettlement.findMany({ where: { reversedAt: null, commissionAmount: { gt: 0 } }, select: { commissionAmount: true, goodsReturn: { select: { currencyId: true } } } })
  const refundedBy = new Map<string, ReturnType<typeof money>>()
  for (const r of refunds) refundedBy.set(r.goodsReturn.currencyId, (refundedBy.get(r.goodsReturn.currencyId) ?? money(0)).plus(r.commissionAmount.toString()))
  const currencies = await prisma.currency.findMany({ where: { id: { in: rows.map((r) => r.currencyId) } } })
  const code = new Map(currencies.map((c) => [c.id, c.code]))
  return toCurrencyArray(rows.map((r) => ({ code: code.get(r.currencyId) ?? '?', amount: money(r._sum.debit?.toString() ?? '0').minus(r._sum.credit?.toString() ?? '0').minus(refundedBy.get(r.currencyId) ?? 0).toFixed(2) })))
}

/** Fees charged to customers for sending their money outside. */
async function transferFeesByCurrency(prisma: PrismaClient) {
  const rows = await transferFeeIncome(prisma)
  const sums = new Map<string, ReturnType<typeof money>>()
  for (const r of rows) sums.set(r.currencyId, (sums.get(r.currencyId) ?? money(0)).plus(r.amount))
  if (!sums.size) return []
  const currencies = await prisma.currency.findMany({ where: { id: { in: [...sums.keys()] } } })
  return toCurrencyArray(currencies.map((c) => ({ code: c.code, amount: sums.get(c.id)!.toFixed(2) })))
}

async function sumCollectionsByCurrency(prisma: PrismaClient, driverId?: string) {
  const rows = await prisma.collection.groupBy({
    by: ['currencyId'],
    _sum: { amount: true },
    where: driverId ? { driverId, reversedAt: null } : { reversedAt: null },
  })
  const currencies = await prisma.currency.findMany({
    where: { id: { in: rows.map((r) => r.currencyId) } },
  })
  const map = new Map(currencies.map((c) => [c.id, c.code]))
  return toCurrencyArray(
    rows.map((r) => ({
      code: map.get(r.currencyId) ?? '?',
      amount: money(r._sum.amount?.toString() ?? '0').toFixed(2),
    })),
  )
}

async function sumExpensesByCurrency(prisma: PrismaClient) {
  const rows = await prisma.expense.groupBy({
    by: ['currencyId'],
    where: { reversedAt: null },
    _sum: { amount: true },
  })
  const currencies = await prisma.currency.findMany({
    where: { id: { in: rows.map((r) => r.currencyId) } },
  })
  const map = new Map(currencies.map((c) => [c.id, c.code]))
  return toCurrencyArray(
    rows.map((r) => ({
      code: map.get(r.currencyId) ?? '?',
      amount: money(r._sum.amount?.toString() ?? '0').toFixed(2),
    })),
  )
}

async function customerOutstandingByCurrency(prisma: PrismaClient) {
  const accounts = await prisma.account.findMany({
    where: { type: 'CUSTOMER' },
    include: { currency: true },
  })
  const balances = await getAccountBalancesBatch(prisma, accounts.map((a) => a.id))
  const totals = new Map<string, ReturnType<typeof money>>()
  for (const account of accounts) {
    const bal = money(balances.get(account.id)?.balance ?? '0')
    if (bal.lte(0)) continue
    const code = account.currency.code
    totals.set(code, (totals.get(code) ?? money(0)).plus(bal))
  }
  return toCurrencyArray(
    [...totals.entries()].map(([code, amount]) => ({ code, amount: amount.toFixed(2) })),
  )
}

function netProfitByCurrency(
  revenue: Array<{ code: string; amount: string }>,
  expenses: Array<{ code: string; amount: string }>,
) {
  const map = new Map<string, ReturnType<typeof money>>()
  for (const row of revenue) {
    map.set(row.code, (map.get(row.code) ?? money(0)).plus(row.amount))
  }
  for (const row of expenses) {
    map.set(row.code, (map.get(row.code) ?? money(0)).minus(row.amount))
  }
  return toCurrencyArray(
    [...map.entries()].map(([code, amount]) => ({ code, amount: amount.toFixed(2) })),
  )
}

export async function getDashboard(
  prisma: PrismaClient,
  role: UserRole,
  driverId?: string | null,
  permissions: string[] = [],
) {
  // Finance totals follow the person's real rights (including what the Admin granted or removed), not just the role name.
  const canFinance = permissions.includes('finance:sensitive')
  const isDriver = role === 'DRIVER'

  const deliveryWhere = isDriver && driverId ? { driverId } : {}

  const [
    totalCustomers,
    activeShipments,
    activeLoadsCount,
    activeDrivers,
    onTheWay,
    arrived,
    readyDeliveries,
    delivered,
    activeLoads,
    recentCollections,
    auditLogs,
    outstandingAccountsRaw,
  ] = await Promise.all([
    isDriver ? Promise.resolve(0) : prisma.customer.count({ where: { status: 'ACTIVE', deletedAt: null } }),
    isDriver ? Promise.resolve(0) : prisma.shipment.count({ where: { status: { not: 'DELIVERED' } } }),
    isDriver ? Promise.resolve(0) : prisma.load.count({ where: { status: { not: 'CLOSED' } } }),
    isDriver ? Promise.resolve(0) : prisma.driver.count({ where: { status: 'ACTIVE' } }),
    isDriver ? Promise.resolve(0) : prisma.load.count({ where: { status: 'ON_THE_WAY' } }),
    isDriver ? Promise.resolve(0) : prisma.load.count({ where: { status: { in: ['ARRIVED', 'UNLOADING', 'READY_FOR_DELIVERY'] } } }),
    prisma.delivery.count({
      where: { ...deliveryWhere, deliveryStatus: 'READY' },
    }),
    prisma.delivery.count({
      where: { ...deliveryWhere, deliveryStatus: 'DELIVERED' },
    }),
    isDriver
      ? Promise.resolve([])
      : prisma.load.findMany({
          where: { status: { not: 'CLOSED' } },
          orderBy: { updatedAt: 'desc' },
          take: 8,
          include: {
            airportPort: true,
            shipments: { select: { id: true, customerId: true, parcels: true, weightKg: true } },
          },
        }),
    prisma.collection.findMany({
      where: driverId && isDriver ? { driverId, reversedAt: null } : { reversedAt: null },
      orderBy: { collectedAt: 'desc' },
      take: 5,
      include: {
        currency: true,
        customer: { select: { id: true, name: true, code: true } },
        driver: { select: { id: true, name: true } },
        delivery: { select: { id: true, paymentStatus: true } },
        shipment: { select: { shipmentNumber: true } },
      },
    }),
    isDriver
      ? Promise.resolve([])
      : prisma.auditLog.findMany({
          orderBy: { createdAt: 'desc' },
          take: 12,
          include: { user: { select: { name: true } } },
        }),
    canFinance
      ? prisma.account.findMany({
          where: { type: 'CUSTOMER' },
          include: { currency: true, customer: true },
          orderBy: { createdAt: 'desc' },
          take: 20,
        })
      : Promise.resolve([]),
  ])

  let finance = null
  if (canFinance) {
    const [shippingChargedByCurrency, shippingRevenueByCurrency, collectionsByCurrency, expensesByCurrency, outstandingByCurrency, commissionByCurrency, feesByCurrency] =
      await Promise.all([
        sumByCurrencyFromShipments(prisma),
        shippingCollectedByCurrency(prisma),
        sumCollectionsByCurrency(prisma),
        sumExpensesByCurrency(prisma),
        customerOutstandingByCurrency(prisma),
        commissionEarnedByCurrency(prisma),
        transferFeesByCurrency(prisma),
      ])
    finance = {
      // Income is shipping money received, not shipping charged. Charged is kept as its own figure.
      shippingRevenueByCurrency,
      shippingChargedByCurrency,
      collectionsByCurrency,
      expensesByCurrency,
      outstandingByCurrency,
      commissionEarnedByCurrency: commissionByCurrency,
      transferFeesEarnedByCurrency: feesByCurrency,
      netProfitByCurrency: netProfitByCurrency([...shippingRevenueByCurrency, ...commissionByCurrency, ...feesByCurrency], expensesByCurrency),
    }
  }

  const outstandingBalances = await getAccountBalancesBatch(
    prisma,
    outstandingAccountsRaw.map((a) => a.id),
  )
  const outstandingAccounts = outstandingAccountsRaw
    .map((account) => {
      const bal = outstandingBalances.get(account.id)?.balance ?? '0.00'
      return {
        accountId: account.id,
        partyId: account.customer?.id ?? null,
        name: account.customer?.name ?? '—',
        code: account.customer?.code ?? '—',
        balance: bal,
        currencyCode: account.currency.code,
        lastActivityAt: null as string | null,
      }
    })
    .filter((a) => money(a.balance).gt(0))
    .slice(0, 5)

  return {
    summary: {
      totalCustomers,
      activeShipments,
      activeLoads: activeLoadsCount,
      readyDeliveries,
      activeDrivers,
      outstandingAccountsCount: outstandingAccounts.length,
    },
    operations: {
      onTheWay,
      arrived,
      readyDeliveries,
      delivered,
    },
    finance,
    activeLoads: activeLoads.map((load) => ({
      id: load.id,
      loadNumber: load.loadNumber,
      method: (load.method === 'AIR' ? 'Air' : load.method === 'LAND' ? 'Land' : 'Sea'),
      status: load.status.toLowerCase().replace(/_/g, '-'),
      customers: new Set(load.shipments.map((s) => s.customerId)).size,
      shipments: load.shipments.length,
      parcels: load.shipments.reduce((sum, s) => sum + s.parcels, 0),
      weightKg: load.shipments.reduce((sum, s) => sum.plus(s.weightKg.toString()), d(0)).toFixed(3),
      departure: load.departureDate?.toISOString() ?? null,
      arrival: load.actualArrivalDate?.toISOString() ?? load.estimatedArrivalDate?.toISOString() ?? null,
    })),
    recentCollections: recentCollections.map((c) => ({
      id: c.id,
      collectionNumber: c.collectionNumber,
      customerId: c.customerId,
      customerName: `${c.customer.name} (${c.customer.code})`,
      driverId: c.driverId,
      driverName: c.driver?.name ?? null,
      amount: money(c.amount.toString()).toFixed(2),
      currencyCode: c.currency.code,
      collectedAt: c.collectedAt.toISOString(),
      paymentStatus: c.delivery?.paymentStatus ?? 'PAID',
      shipmentNumber: c.shipment.shipmentNumber,
    })),
    outstandingAccounts,
    recentActivity: auditLogs.map((log) => ({
      id: log.id,
      action: log.action,
      entityType: log.entityType,
      entityId: log.entityId,
      userName: log.user?.name ?? 'System',
      createdAt: log.createdAt.toISOString(),
    })),
  }
}
