import type { Prisma, PrismaClient } from '@prisma/client'
import { nextNumber } from '../numberSequence.js'
import { writeAudit } from '../../middleware/auth.js'
import { AppError } from '../../utils/errors.js'
import { d, money } from '../../utils/decimal.js'
import { getAccountBalance } from '../finance/ledger.js'
import { getDriverMoney } from '../finance/driverMoney.js'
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

  const driverIds = await prisma.driver.findMany({ where, select: { id: true } })
  const ids = driverIds.map((d) => d.id)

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

  const enriched = await Promise.all(
    data.map(async (driver) => {
      const [assignedCount, outForDelivery, completedToday, collectionsByCurrency, toCollectByCurrency] =
        await Promise.all([
          prisma.delivery.count({ where: { driverId: driver.id, deliveryStatus: 'ASSIGNED' } }),
          prisma.delivery.count({ where: { driverId: driver.id, deliveryStatus: 'OUT_FOR_DELIVERY' } }),
          prisma.delivery.count({
            where: {
              driverId: driver.id,
              deliveryStatus: 'DELIVERED',
              deliveredAt: { gte: startOfToday(), lte: endOfToday() },
            },
          }),
          prisma.collection.groupBy({
            by: ['currencyId'],
            where: { driverId: driver.id, reversedAt: null, collectedAt: { gte: startOfToday(), lte: endOfToday() } },
            _sum: { amount: true },
          }),
          prisma.delivery.findMany({
            where: {
              driverId: driver.id,
              deliveryStatus: { in: ['ASSIGNED', 'OUT_FOR_DELIVERY', 'DELIVERED'] },
              paymentStatus: { in: ['UNPAID', 'PARTIAL'] },
            },
            select: { amountDue: true, amountCollected: true, currencyId: true, currency: true },
          }),
        ])

      const collectedByCurrency = new Map<string, { code: string; amount: string }>()
      for (const row of collectionsByCurrency) {
        const currency = await prisma.currency.findUniqueOrThrow({ where: { id: row.currencyId } })
        collectedByCurrency.set(currency.code, {
          code: currency.code,
          amount: money(row._sum.amount?.toString() ?? '0').toFixed(2),
        })
      }

      const remainingByCurrency = new Map<string, { code: string; amount: ReturnType<typeof d> }>()
      for (const delivery of toCollectByCurrency) {
        const remaining = money(delivery.amountDue.toString()).minus(delivery.amountCollected.toString())
        if (remaining.lte(0)) continue
        const code = delivery.currency.code
        const current = remainingByCurrency.get(code) ?? { code, amount: d(0) }
        remainingByCurrency.set(code, { code, amount: current.amount.plus(remaining) })
      }

      return {
        ...driver,
        stats: {
          assignedCount,
          outForDelivery,
          completedToday,
          collectedByCurrency: [...collectedByCurrency.values()],
          toCollectByCurrency: [...remainingByCurrency.values()].map((v) => ({
            code: v.code,
            amount: money(v.amount).toFixed(2),
          })),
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

function startOfToday() {
  const d = new Date()
  d.setHours(0, 0, 0, 0)
  return d
}

function endOfToday() {
  const d = new Date()
  d.setHours(23, 59, 59, 999)
  return d
}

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

  const [deliveries, collections, accountBalance, driverMoney] = await Promise.all([
    prisma.delivery.findMany({
      where: { driverId: id },
      orderBy: { createdAt: 'desc' },
      take: 50,
      include: {
        currency: true,
        area: true,
        shipment: { select: { shipmentNumber: true, parcels: true, weightKg: true } },
        customer: { select: { id: true, name: true, code: true } },
      },
    }),
    prisma.collection.findMany({
      where: { driverId: id },
      orderBy: { collectedAt: 'desc' },
      take: 50,
      include: { currency: true, delivery: { select: { deliveryNumber: true } } },
    }),
    mainAccount ? getAccountBalance(prisma, mainAccount.id) : null,
    getDriverMoney(prisma, id),
  ])

  const collectedByCurrency = new Map<string, { code: string; amount: ReturnType<typeof d> }>()
  for (const col of collections) {
    const code = col.currency.code
    const current = collectedByCurrency.get(code) ?? { code, amount: d(0) }
    collectedByCurrency.set(code, { code, amount: current.amount.plus(col.amount.toString()) })
  }

  const toCollectByCurrency = new Map<string, { code: string; amount: ReturnType<typeof d> }>()
  for (const delivery of deliveries.filter((d) => d.paymentStatus !== 'PAID' && d.deliveryStatus !== 'CANCELLED' && d.deliveryStatus !== 'RETURNED')) {
    const remaining = money(delivery.amountDue.toString()).minus(delivery.amountCollected.toString())
    if (remaining.lte(0)) continue
    const code = delivery.currency.code
    const current = toCollectByCurrency.get(code) ?? { code, amount: d(0) }
    toCollectByCurrency.set(code, { code, amount: current.amount.plus(remaining) })
  }

  const activeDeliveries = deliveries.filter((d) =>
    ['ASSIGNED', 'OUT_FOR_DELIVERY', 'DELAYED', 'RESCHEDULED'].includes(d.deliveryStatus),
  )

  return {
    ...driver,
    account: mainAccount,
    driverMoney,
    summary: {
      assignedCount: deliveries.filter((d) => d.deliveryStatus === 'ASSIGNED').length,
      outForDelivery: deliveries.filter((d) => d.deliveryStatus === 'OUT_FOR_DELIVERY').length,
      completedToday: deliveries.filter(
        (d) => d.deliveryStatus === 'DELIVERED' && d.deliveredAt && d.deliveredAt >= startOfToday(),
      ).length,
      collectedByCurrency: [...collectedByCurrency.values()].map((v) => ({
        code: v.code,
        amount: money(v.amount).toFixed(2),
      })),
      toCollectByCurrency: [...toCollectByCurrency.values()].map((v) => ({
        code: v.code,
        amount: money(v.amount).toFixed(2),
      })),
      accountBalance: accountBalance
        ? {
            currency: mainAccount!.currency,
            balance: accountBalance.balance.toFixed(2),
            debit: accountBalance.debit.toFixed(2),
            credit: accountBalance.credit.toFixed(2),
          }
        : null,
    },
    activeDeliveries,
    deliveryHistory: deliveries,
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
