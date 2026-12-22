import { currencyCodeMap } from '../../utils/responseCache.js'
import type { Prisma, PrismaClient } from '@prisma/client'
import { nextNumber } from '../numberSequence.js'
import { writeAudit } from '../../middleware/auth.js'
import { AppError } from '../../utils/errors.js'
import { money } from '../../utils/decimal.js'
import { getAccountBalance } from '../finance/ledger.js'
import { getDriverMoney } from '../finance/driverMoney.js'
import { collectionViews } from '../finance/collectionPlan.js'
import { driversToCollect, OPEN_JOBS, totalsToList } from '../finance/driverHistory.js'
import { businessDate, startOfBusinessDay } from '../../utils/businessDay.js'
import { paginationMeta, type PaginationParams } from '../../utils/pagination.js'

function buildDriverWhere(input: {
  search?: string
  status?: string
  areaId?: string
}): Prisma.DriverWhereInput {
  const where: Prisma.DriverWhereInput = {}
  if (input.status) where.status = input.status as Prisma.EnumDriverStatusFilter['equals']
  if (input.areaId) where.areas = { some: { areaId: input.areaId } }
  if (input.search) {
    where.OR = [
      { name: { contains: input.search, mode: 'insensitive' } },
      { phone: { contains: input.search, mode: 'insensitive' } },
      { code: { contains: input.search, mode: 'insensitive' } },
    ]
  }
  return where
}

async function buildDriverListSummary(prisma: PrismaClient, where: Prisma.DriverWhereInput) {
  const [total, active, assignedDeliveries, outForDelivery] = await Promise.all([
    prisma.driver.count({ where }),
    prisma.driver.count({ where: { ...where, status: 'ACTIVE' } }),
    prisma.delivery.count({ where: { deliveryStatus: 'ASSIGNED' } }),
    prisma.delivery.count({ where: { deliveryStatus: 'OUT_FOR_DELIVERY' } }),
  ])
  return { total, active, assignedDeliveries, outForDelivery }
}

export async function listDrivers(
  prisma: PrismaClient,
  input: PaginationParams & { search?: string; status?: string; areaId?: string },
) {
  const where = buildDriverWhere(input)

  const [total, data, summaryBase] = await Promise.all([
    prisma.driver.count({ where }),
    prisma.driver.findMany({
      where,
      skip: input.skip,
      take: input.take,
      include: { areas: { include: { area: true } } },
      orderBy: { name: 'asc' },
    }),
    buildDriverListSummary(prisma, where),
  ])

  // The same amounts as on the drivers' own cards (office payments, deposits, goods money and instructions count).
  const toCollect = await driversToCollect(prisma, data.map((driver) => driver.id))
  const both = (id: string) => {
    const { open, delivered } = toCollect.get(id)!
    const sum = new Map(open)
    for (const [code, amount] of delivered) sum.set(code, money(amount.plus(sum.get(code) ?? 0)))
    return totalsToList(sum)
  }

  const enriched = await Promise.all(
    data.map(async (driver) => {
      const [assignedCount, outForDelivery, completedToday, collectionsByCurrency] =
        await Promise.all([
          prisma.delivery.count({ where: { driverId: driver.id, deliveryStatus: 'ASSIGNED' } }),
          prisma.delivery.count({ where: { driverId: driver.id, deliveryStatus: 'OUT_FOR_DELIVERY' } }),
          prisma.delivery.count({
            where: {
              driverId: driver.id,
              deliveryStatus: 'DELIVERED',
              deliveredAt: { gte: startOfToday() },
            },
          }),
          prisma.collection.groupBy({
            by: ['currencyId'],
            where: { driverId: driver.id, reversedAt: null, collectedAt: { gte: startOfToday() } },
            _sum: { amount: true },
          }),
        ])

      const codeOf = await currencyCodeMap(prisma)
      const collectedByCurrency = new Map<string, { code: string; amount: string }>()
      for (const row of collectionsByCurrency) {
        const code = codeOf.get(row.currencyId) ?? '?'
        collectedByCurrency.set(code, {
          code,
          amount: money(row._sum.amount?.toString() ?? '0').toFixed(2),
        })
      }

      return {
        ...driver,
        stats: {
          assignedCount,
          outForDelivery,
          completedToday,
          collectedByCurrency: [...collectedByCurrency.values()],
          toCollectByCurrency: both(driver.id),
        },
      }
    }),
  )

  return {
    data: enriched,
    pagination: paginationMeta(input.page, input.pageSize, total),
    summary: summaryBase,
  }
}

/** Today in Lebanon, wherever the server runs. */
const startOfToday = () => startOfBusinessDay(businessDate(new Date()))

export async function getDriverDetail(prisma: PrismaClient, id: string) {
  const driver = await prisma.driver.findUnique({
    where: { id },
    include: {
      areas: { include: { area: true } },
      accounts: { where: { purpose: 'MAIN' }, include: { currency: true } },
    },
  })
  if (!driver) throw new AppError('DRIVER_NOT_FOUND', 'Driver not found.', 404)
  const mainAccount = driver.accounts[0] ?? null

  const mine = { driverId: id }
  const [rows, counts, completedToday, collections, collectedRows, due, accountBalance, driverMoney] = await Promise.all([
    prisma.delivery.findMany({
      where: mine,
      orderBy: { createdAt: 'desc' },
      take: 1000,
      include: {
        currency: true,
        area: true,
        shipment: { select: { shipmentNumber: true, parcels: true, weightKg: true } },
        customer: { select: { id: true, name: true, code: true } },
      },
    }),
    prisma.delivery.groupBy({ by: ['deliveryStatus'], where: mine, _count: true }),
    prisma.delivery.count({ where: { ...mine, deliveryStatus: 'DELIVERED', deliveredAt: { gte: startOfToday() } } }),
    prisma.collection.findMany({
      where: mine,
      orderBy: { collectedAt: 'desc' },
      take: 500,
      include: { currency: true, delivery: { select: { deliveryNumber: true } }, shipment: { select: { id: true, shipmentNumber: true, status: true } }, customer: { select: { id: true, name: true, code: true, phone: true } } },
    }),
    // Reversed payments are shown in the list but never counted.
    prisma.collection.groupBy({ by: ['currencyId'], where: { ...mine, reversedAt: null }, _sum: { amount: true } }),
    driversToCollect(prisma, [id]),
    mainAccount ? getAccountBalance(prisma, mainAccount.id) : null,
    getDriverMoney(prisma, id),
  ])
  const views = await collectionViews(prisma, rows.map((r) => r.id))
  const deliveries = rows.map((r) => {
    const view = views.get(r.id)
    return { ...r, collection: view ?? null, remaining: view?.toCollectNow ?? '0.00' }
  })
  const codeOf = await currencyCodeMap(prisma)
  const count = (status: string) => counts.find((c) => c.deliveryStatus === status)?._count ?? 0
  const { open, delivered } = due.get(id)!
  const isOpen = (r: { deliveryStatus: string }) => (OPEN_JOBS as readonly string[]).includes(r.deliveryStatus)

  return {
    ...driver,
    account: mainAccount,
    driverMoney,
    summary: {
      assignedCount: count('ASSIGNED'),
      outForDelivery: count('OUT_FOR_DELIVERY'),
      completedToday,
      totalDeliveries: counts.reduce((n, c) => n + c._count, 0),
      collectedByCurrency: collectedRows.map((c) => ({ code: codeOf.get(c.currencyId) ?? '?', amount: money(c._sum.amount?.toString() ?? '0').toFixed(2) })),
      toCollectByCurrency: totalsToList(open),
      leftAfterDeliveryByCurrency: totalsToList(delivered),
      accountBalance: accountBalance
        ? {
            currency: mainAccount!.currency,
            balance: accountBalance.balance.toFixed(2),
            debit: accountBalance.debit.toFixed(2),
            credit: accountBalance.credit.toFixed(2),
          }
        : null,
    },
    activeDeliveries: deliveries.filter(isOpen),
    deliveryHistory: deliveries.filter((r) => !isOpen(r)),
    collections,
  }
}

export async function createDriver(
  prisma: PrismaClient,
  input: {
    name: string
    phone: string
    areaIds: string[]
    notes?: string
    defaultDeliveryEarning?: string
    userId: string
  },
) {
  return prisma.$transaction(async (tx) => {
    const code = await nextNumber(tx, 'driver', 'DRV-', 3)
    const driver = await tx.driver.create({
      data: {
        code,
        name: input.name,
        phone: input.phone,
        notes: input.notes,
        defaultDeliveryEarning: input.defaultDeliveryEarning
          ? money(input.defaultDeliveryEarning).toString()
          : undefined,
        status: 'ACTIVE',
        areas: {
          create: input.areaIds.map((areaId) => ({ areaId })),
        },
      },
      include: { areas: { include: { area: true } } },
    })

    const usd = await tx.currency.findFirst({ where: { code: 'USD' } })
    if (usd) {
      await tx.account.create({ data: { type: 'DRIVER', driverId: driver.id, currencyId: usd.id } })
    }

    await writeAudit(prisma, {
      userId: input.userId,
      action: 'CREATE',
      entityType: 'Driver',
      entityId: driver.id,
      afterJson: driver,
    })

    return driver
  })
}

export async function updateDriver(
  prisma: PrismaClient,
  id: string,
  input: {
    name?: string
    phone?: string
    areaIds?: string[]
    notes?: string | null
    status?: 'ACTIVE' | 'UNAVAILABLE' | 'OFF_DUTY'
    defaultDeliveryEarning?: string | null
    userId: string
  },
) {
  const before = await prisma.driver.findUnique({ where: { id } })
  if (!before) throw new AppError('DRIVER_NOT_FOUND', 'Driver not found.', 404)

  return prisma.$transaction(async (tx) => {
    const { userId, areaIds, defaultDeliveryEarning, ...data } = input
    const driver = await tx.driver.update({
      where: { id },
      data: {
        ...data,
        ...(defaultDeliveryEarning !== undefined
          ? {
              defaultDeliveryEarning:
                defaultDeliveryEarning == null || defaultDeliveryEarning === ''
                  ? null
                  : money(defaultDeliveryEarning).toString(),
            }
          : {}),
      },
    })

    if (areaIds) {
      await tx.driverArea.deleteMany({ where: { driverId: id } })
      if (areaIds.length) {
        await tx.driverArea.createMany({
          data: areaIds.map((areaId) => ({ driverId: id, areaId })),
        })
      }
    }

    await writeAudit(prisma, {
      userId,
      action: 'UPDATE',
      entityType: 'Driver',
      entityId: id,
      beforeJson: before,
      afterJson: driver,
    })

    return tx.driver.findUniqueOrThrow({
      where: { id },
      include: { areas: { include: { area: true } } },
    })
  })
}

export async function getDriverDeleteEligibility(prisma: PrismaClient, id: string) {
  const driver = await prisma.driver.findUnique({ where: { id }, include: { accounts: true } })
  if (!driver) throw new AppError('DRIVER_NOT_FOUND', 'Driver not found.', 404)
  const loginAccounts = await prisma.user.count({ where: { driverId: id } })

  const [deliveries, collections, expenses, ledgerCount] = await Promise.all([
    prisma.delivery.count({ where: { driverId: id } }),
    prisma.collection.count({ where: { driverId: id } }),
    prisma.expense.count({ where: { driverId: id } }),
    prisma.ledgerEntry.count({ where: { accountId: { in: driver.accounts.map((a) => a.id) } } }),
  ])

  const blockers: string[] = []
  if (loginAccounts) blockers.push('a login account (disable it in Settings first)')
  if (deliveries) blockers.push(`${deliveries} delivery(ies)`)
  if (collections) blockers.push(`${collections} collection(s)`)
  if (expenses) blockers.push(`${expenses} expense(s)`)
  if (ledgerCount) blockers.push(`${ledgerCount} ledger entry(ies)`)

  return {
    canHardDelete: blockers.length === 0,
    blockers,
    suggestArchive: blockers.length > 0,
  }
}

export async function deleteDriverSafe(prisma: PrismaClient, id: string, userId: string) {
  const eligibility = await getDriverDeleteEligibility(prisma, id)
  if (!eligibility.canHardDelete) {
    throw new AppError(
      'DRIVER_DELETE_BLOCKED',
      `Cannot delete this driver because they have ${eligibility.blockers.join(', ')}. Deactivate instead.`,
      409,
      { blockers: eligibility.blockers },
    )
  }

  const driver = await prisma.driver.findUnique({
    where: { id },
    include: { accounts: true, user: true },
  })
  if (!driver) throw new AppError('DRIVER_NOT_FOUND', 'Driver not found.', 404)

  await prisma.$transaction(async (tx) => {
    await tx.driverArea.deleteMany({ where: { driverId: id } })
    await tx.account.deleteMany({ where: { id: { in: driver.accounts.map((a) => a.id) } } })
    await tx.driver.delete({ where: { id } })
  })

  await writeAudit(prisma, {
    userId,
    action: 'DELETE',
    entityType: 'Driver',
    entityId: id,
    beforeJson: driver,
  })
}
