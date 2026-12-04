import { POST_ARRIVAL_LOAD_STATUSES } from '../workflow/statusTransitions.js'
import { loadQueueWhere, shipmentQueueWhere } from '../workspace/workQueues.js'
import { enforceCreateShipmentRule, type CustomerOverride } from '../customer/customerPolicy.js'
import type { Prisma, PrismaClient } from '@prisma/client'
import { nextNumber } from '../numberSequence.js'
import { writeAudit } from '../../middleware/auth.js'
import { AppError } from '../../utils/errors.js'
import { assertCustomerCanBeChargedIn } from '../finance/ledger.js'
import { calculateShippingCharge, d, money, weight } from '../../utils/decimal.js'
import { parseWeightInput, resolveGoodsValue } from '../../utils/validation.js'
import { resolveShippingRatePerKg, resolveDefaultRateFromDb, resolveCustomerExceptionRate } from './shippingRate.js'
import { paginationMeta, type PaginationParams } from '../../utils/pagination.js'

function buildShipmentWhere(
  input: PaginationParams & {
    search?: string
    status?: string
    loadId?: string
    customerId?: string
    method?: string
    unassigned?: boolean
    includeArchived?: boolean
  },
): Prisma.ShipmentWhereInput {
  const where: Prisma.ShipmentWhereInput = {}
  if (input.includeArchived !== true) {
    where.archivedAt = null
  }
  if (input.status) where.status = input.status as Prisma.EnumShipmentStatusFilter['equals']
  if (input.loadId) where.loadId = input.loadId
  if (input.customerId) where.customerId = input.customerId
  if (input.method) where.method = input.method as Prisma.EnumShipmentMethodFilter['equals']
  if (input.unassigned === true) where.loadId = null
  if (input.unassigned === false) where.loadId = { not: null }
  if (input.search) {
    where.OR = [
      { shipmentNumber: { contains: input.search, mode: 'insensitive' } },
      { customerNameSnapshot: { contains: input.search, mode: 'insensitive' } },
      { customer: { name: { contains: input.search, mode: 'insensitive' } } },
      { customer: { code: { contains: input.search, mode: 'insensitive' } } },
      { externalDocumentNumber: { contains: input.search, mode: 'insensitive' } },
      { packageBagNumber: { contains: input.search, mode: 'insensitive' } },
    ]
  }
  return where
}

async function buildShipmentSummary(prisma: PrismaClient, where: Prisma.ShipmentWhereInput) {
  const [total, unassigned, onTheWay, weightAgg] = await Promise.all([
    prisma.shipment.count({ where }),
    prisma.shipment.count({ where: { ...where, loadId: null } }),
    prisma.shipment.count({ where: { ...where, status: 'ON_THE_WAY' } }),
    prisma.shipment.aggregate({ where, _sum: { weightKg: true } }),
  ])
  return {
    total,
    unassigned,
    onTheWay,
    totalWeightKg: weight(weightAgg._sum.weightKg?.toString() ?? '0').toFixed(3),
  }
}

export async function listShipments(
  prisma: PrismaClient,
  input: PaginationParams & {
    search?: string
    status?: string
    loadId?: string
    customerId?: string
    method?: string
    unassigned?: boolean
    includeArchived?: boolean
    queue?: string
  },
) {
  const where = buildShipmentWhere(input)
  const qw = shipmentQueueWhere(input.queue)
  if (qw) where.AND = [...((Array.isArray(where.AND) ? where.AND : where.AND ? [where.AND] : []) as object[]), qw] as never

  const [total, data, summary] = await Promise.all([
    prisma.shipment.count({ where }),
    prisma.shipment.findMany({
      where,
      skip: input.skip,
      take: input.take,
      orderBy: { createdAt: 'desc' },
      include: {
        customer: true,
        merchant: true,
        goodsType: true,
        load: true,
        shippingCurrency: true,
        delivery: { select: { id: true, deliveryStatus: true, paymentStatus: true } },
      },
    }),
    buildShipmentSummary(prisma, where),
  ])

  return { data, pagination: paginationMeta(input.page, input.pageSize, total), summary }
}

export async function getShipmentDetail(prisma: PrismaClient, id: string) {
  const shipment = await prisma.shipment.findUnique({
    where: { id },
    include: {
      customer: { include: { area: true } },
      merchant: true,
      goodsType: true,
      goodsCurrency: true,
      shippingCurrency: true,
      load: true,
      receiving: true,
      delivery: { include: { driver: true, collections: true } },
    },
  })
  if (!shipment) throw new AppError('SHIPMENT_NOT_FOUND', 'Shipment not found.', 404)
  return shipment
}

export async function createShipment(
  prisma: PrismaClient,
  input: {
    customerId: string
    merchantId: string
    goodsTypeId: string
    method: 'AIR' | 'SEA' | 'LAND'
    description: string
    parcels: number
    pieces: number
    weightKg: string
    /** Leave out (or empty) only together with noGoodsValue. */
    goodsValue?: string
    noGoodsValue?: boolean
    goodsCurrencyId: string
    shippingCurrencyId: string
    deliveryFee?: string
    additionalFees?: string
    discount?: string
    manualRateOverride?: boolean
    manualRateOverrideReason?: string
    shippingRatePerKg?: string
    externalDocumentNumber?: string
    loadId?: string
    receivedAt?: Date
    createdById: string
    clientMutationId?: string
    customerOverride?: CustomerOverride
  },
) {
  const cleanWeight = parseWeightInput(input.weightKg)
  const noGoodsValue = input.noGoodsValue === true
  const cleanGoodsValue = resolveGoodsValue({ value: input.goodsValue, noGoodsValue })
  return prisma.$transaction(async (tx) => {
    if (input.clientMutationId) {
      const existing = await tx.shipment.findUnique({ where: { clientMutationId: input.clientMutationId } })
      if (existing) return existing
    }

    const customer = await tx.customer.findUniqueOrThrow({ where: { id: input.customerId } })
    await assertCustomerCanBeChargedIn(tx, input.customerId, input.shippingCurrencyId)

    if (input.loadId) {
      const load = await tx.load.findUnique({ where: { id: input.loadId } })
      if (!load) throw new AppError('LOAD_NOT_FOUND', 'Load not found.', 404)
      if (load.method !== input.method) throw new AppError('METHOD_MISMATCH', 'Shipment method must match load method.', 422)
      if (load.status === 'CLOSED') throw new AppError('LOAD_CLOSED', 'Cannot assign to closed load.', 409)
      if (load.arrivalProcessedAt || POST_ARRIVAL_LOAD_STATUSES.includes(load.status)) {
        throw new AppError('LOAD_ARRIVED', 'This load has already arrived. Choose a load that has not arrived yet.', 409)
      }
    }

    // Sequential awaits avoid Prisma 6 batching inside $transaction, which sends enum
    // parameters as the generic text type and breaks PostgreSQL operator resolution.
    const defaultRatePerKg = await resolveDefaultRateFromDb(tx, { method: input.method, currencyId: input.shippingCurrencyId, goodsTypeId: input.goodsTypeId })
    const customerExceptionRatePerKg = input.goodsTypeId
      ? await resolveCustomerExceptionRate(tx, { customerId: input.customerId, goodsTypeId: input.goodsTypeId, method: input.method })
      : null
    let resolved
    try {
      resolved = resolveShippingRatePerKg({
        customer,
        method: input.method,
        defaultRatePerKg,
        manualOverride: input.manualRateOverride,
        explicitRatePerKg: input.shippingRatePerKg,
        customerExceptionRatePerKg,
      })
    } catch {
      throw new AppError('PRICING_NOT_FOUND', 'No pricing rule found for method/currency.', 422)
    }
    const ratePerKg = resolved.ratePerKg

    const w = weight(cleanWeight)
    const calculated = calculateShippingCharge({
      weightKg: w,
      ratePerKg: money(ratePerKg),
      deliveryFee: money(input.deliveryFee ?? 0),
      additionalFees: money(input.additionalFees ?? 0),
      discount: money(input.discount ?? 0),
    })
    const base = money(w.mul(ratePerKg))
    if (calculated.lt(0)) throw new AppError('CHARGE_NEGATIVE', 'The discount is larger than the shipping charge and fees, so the charge would be negative. Lower the discount.', 422)

    await enforceCreateShipmentRule(tx, prisma, {
      customerId: input.customerId,
      newCharge: calculated,
      userId: input.createdById,
      override: input.customerOverride,
    })

    const shipmentNumber = await nextNumber(tx, 'shipment', 'SHP-', 5)
    const shipment = await tx.shipment.create({
      data: {
        shipmentNumber,
        customerId: input.customerId,
        merchantId: input.merchantId,
        method: input.method,
        goodsTypeId: input.goodsTypeId,
        description: input.description,
        parcels: input.parcels,
        pieces: input.pieces,
        weightKg: w.toString(),
        goodsValue: cleanGoodsValue,
        noGoodsValue,
        goodsCurrencyId: input.goodsCurrencyId,
        shippingRatePerKg: ratePerKg,
        shippingRateSource: resolved.source,
        externalDocumentNumber: input.externalDocumentNumber,
        baseShippingCharge: base.toString(),
        deliveryFee: money(input.deliveryFee ?? 0).toString(),
        additionalFees: money(input.additionalFees ?? 0).toString(),
        discount: money(input.discount ?? 0).toString(),
        finalShippingCharge: calculated.toString(),
        calculatedShippingCharge: calculated.toString(),
        shippingCurrencyId: input.shippingCurrencyId,
        manualRateOverride: input.manualRateOverride ?? false,
        manualRateOverrideReason: input.manualRateOverrideReason,
        loadId: input.loadId,
        status: input.loadId ? 'LOADING' : 'WAITING_FOR_LOAD',
        receivedAt: input.receivedAt ?? new Date(),
        createdById: input.createdById,
        clientMutationId: input.clientMutationId,
        customerNameSnapshot: customer.name,
        customerCodeSnapshot: customer.code,
      },
    })

    await writeAudit(prisma, {
      userId: input.createdById,
      action: input.manualRateOverride ? 'MANUAL_OVERRIDE' : 'CREATE',
      entityType: 'Shipment',
      entityId: shipment.id,
      afterJson: shipment,
    })

    return shipment
  })
}

/** The receivings behind these shipments, whether linked directly (single customer) or through a line. */
async function receivingIdsOf(tx: Prisma.TransactionClient, shipmentIds: string[]): Promise<string[]> {
  const rows = await tx.shipment.findMany({
    where: { id: { in: shipmentIds } },
    select: { receivingId: true, receivingLine: { select: { receivingId: true } } },
  })
  return [...new Set(rows.flatMap((r) => [r.receivingId, r.receivingLine?.receivingId]).filter(Boolean) as string[])]
}

/**
 * A receiving is "on a load" once every one of its lines has a shipment on a load; it goes back to "shipment
 * created" when any of them is taken off. Only receivings already past shipment creation are touched.
 */
async function syncReceivingLoadStatus(tx: Prisma.TransactionClient, receivingIds: string[]) {
  if (receivingIds.length === 0) return
  const receivings = await tx.receiving.findMany({
    where: { id: { in: receivingIds }, status: { in: ['SHIPMENT_CREATED', 'ASSIGNED_TO_LOAD'] } },
    select: {
      id: true,
      status: true,
      shipment: { select: { loadId: true } },
      lines: { select: { shipment: { select: { loadId: true } } } },
    },
  })
  for (const r of receivings) {
    const lineShipments = r.lines.map((l) => l.shipment)
    const shipments = lineShipments.length ? lineShipments : [r.shipment]
    const allOnLoad = shipments.length > 0 && shipments.every((sh) => Boolean(sh?.loadId))
    const next = allOnLoad ? 'ASSIGNED_TO_LOAD' : 'SHIPMENT_CREATED'
    if (next !== r.status) await tx.receiving.update({ where: { id: r.id }, data: { status: next } })
  }
}

export async function assignShipmentsToLoad(
  prisma: PrismaClient,
  input: { shipmentIds: string[]; loadId: string; userId: string },
) {
  return prisma.$transaction(async (tx) => {
    const load = await tx.load.findUnique({ where: { id: input.loadId } })
    if (!load) throw new AppError('LOAD_NOT_FOUND', 'Load not found.', 404)
    if (load.status === 'CLOSED') throw new AppError('LOAD_CLOSED', 'Cannot assign to closed load.', 409)
    if (load.arrivalProcessedAt || POST_ARRIVAL_LOAD_STATUSES.includes(load.status)) {
      throw new AppError('LOAD_ARRIVED', 'This load has already arrived. Choose a load that has not arrived yet.', 409)
    }

    const shipments = await tx.shipment.findMany({ where: { id: { in: input.shipmentIds } } })
    if (shipments.length !== input.shipmentIds.length) {
      throw new AppError('SHIPMENT_NOT_FOUND', 'One or more shipments not found.', 404)
    }

    for (const shipment of shipments) {
      if (shipment.archivedAt) {
        throw new AppError('SHIPMENT_ARCHIVED', 'Cannot assign an archived shipment to a load.', 409)
      }
      if (shipment.method !== load.method) {
        throw new AppError('METHOD_MISMATCH', 'Shipment method must match load method.', 422)
      }
    }

    await tx.shipment.updateMany({
      where: { id: { in: input.shipmentIds } },
      data: { loadId: load.id, status: 'LOADING' },
    })

    // P0-4: a shipment made from one customer's line of a shared receiving has no receivingId, so the receiving
    // was never moved forward. Work it out from all of the receiving's lines instead.
    await syncReceivingLoadStatus(tx, await receivingIdsOf(tx, input.shipmentIds))

    await writeAudit(prisma, {
      userId: input.userId,
      action: 'ASSIGNMENT',
      entityType: 'Load',
      entityId: load.id,
      afterJson: { shipmentIds: input.shipmentIds },
    })

    return tx.shipment.findMany({ where: { id: { in: input.shipmentIds } }, include: { load: true } })
  })
}

export async function unassignShipmentsFromLoad(
  prisma: PrismaClient,
  input: { shipmentIds: string[]; loadId: string; userId: string },
) {
  return prisma.$transaction(async (tx) => {
    const load = await tx.load.findUnique({ where: { id: input.loadId } })
    if (!load) throw new AppError('LOAD_NOT_FOUND', 'Load not found.', 404)
    if (load.status === 'CLOSED') throw new AppError('LOAD_CLOSED', 'Cannot remove shipments from a closed load.', 409)
    if (load.arrivalProcessedAt) {
      throw new AppError('LOAD_LOCKED', 'Cannot remove shipments after arrival processing.', 409)
    }
    if (load.status === 'ON_THE_WAY' || POST_ARRIVAL_LOAD_STATUSES.includes(load.status)) {
      throw new AppError(
        'LOAD_SHIPMENT_LOCKED',
        'Shipments can only be removed while the load is Preparing or Loading.',
        422,
      )
    }

    const shipments = await tx.shipment.findMany({ where: { id: { in: input.shipmentIds } } })
    if (shipments.length !== input.shipmentIds.length) {
      throw new AppError('SHIPMENT_NOT_FOUND', 'One or more shipments not found.', 404)
    }

    for (const shipment of shipments) {
      if (shipment.loadId !== load.id) {
        throw new AppError('SHIPMENT_NOT_ON_LOAD', 'Shipment is not assigned to this load.', 422)
      }
      if (shipment.status === 'DELIVERED') {
        throw new AppError('SHIPMENT_LOCKED', 'Cannot remove a delivered shipment from a load.', 409)
      }
    }

    await tx.shipment.updateMany({
      where: { id: { in: input.shipmentIds } },
      data: { loadId: null, status: 'WAITING_FOR_LOAD' },
    })

    await syncReceivingLoadStatus(tx, await receivingIdsOf(tx, input.shipmentIds))

    await writeAudit(prisma, {
      userId: input.userId,
      action: 'ASSIGNMENT',
      entityType: 'Load',
      entityId: load.id,
      afterJson: { removedShipmentIds: input.shipmentIds },
    })

    return tx.shipment.findMany({ where: { id: { in: input.shipmentIds } } })
  })
}

export async function createLoad(
  prisma: PrismaClient,
  input: {
    method: 'AIR' | 'SEA' | 'LAND'
    origin?: string
    destination?: string
    airportPortId?: string
    departureDate?: Date
    estimatedArrivalDate?: Date
    capacityKg?: string
    notes?: string
    createdById: string
    clientMutationId?: string
  },
) {
  return prisma.$transaction(async (tx) => {
    if (input.clientMutationId) {
      const existing = await tx.load.findUnique({ where: { clientMutationId: input.clientMutationId } })
      if (existing) return existing
    }

    const entityKey = input.method === 'AIR' ? 'air_load' : input.method === 'LAND' ? 'land_load' : 'sea_load'
    const prefix = input.method === 'AIR' ? 'AIR-' : input.method === 'LAND' ? 'LAND-' : 'SEA-'
    const loadNumber = await nextNumber(tx, entityKey, prefix, 4)

    const load = await tx.load.create({
      data: {
        loadNumber,
        method: input.method,
        origin: input.origin,
        destination: input.destination,
        airportPortId: input.airportPortId,
        departureDate: input.departureDate,
        estimatedArrivalDate: input.estimatedArrivalDate,
        capacityKg: input.capacityKg,
        notes: input.notes,
        status: 'PREPARING',
        depotHandoverRequired: true, // owner decision 4 Dec 2026: every new load is dispatched through a depot handover
        createdById: input.createdById,
        clientMutationId: input.clientMutationId,
      },
    })

    await writeAudit(prisma, {
      userId: input.createdById,
      action: 'CREATE',
      entityType: 'Load',
      entityId: load.id,
      afterJson: load,
    })

    return load
  })
}

export async function getLoadDetail(prisma: PrismaClient, id: string) {
  const load = await prisma.load.findUnique({
    where: { id },
    include: {
      airportPort: true,
      shipments: {
        include: {
          shippingCurrency: true,
          customer: true,
          merchant: true,
          goodsType: true,
          plannedDriver: { select: { id: true, name: true } },
        },
      },
      // reversed expenses are shown elsewhere but never counted
      expenses: { where: { reversedAt: null }, include: { currency: true } },
      deliveries: true,
    },
  })
  if (!load) throw new AppError('LOAD_NOT_FOUND', 'Load not found.', 404)

  const uniqueCustomers = new Set(load.shipments.map((s) => s.customerId))
  const shipmentCount = load.shipments.length
  const totalParcels = load.shipments.reduce((sum, s) => sum + s.parcels, 0)
  const totalWeight = load.shipments.reduce((sum, s) => sum.plus(s.weightKg.toString()), d(0))

  const revenueByCurrency = new Map<string, { currencyId: string; code: string; amount: ReturnType<typeof d> }>()
  for (const shipment of load.shipments) {
    const key = shipment.shippingCurrencyId
    const current = revenueByCurrency.get(key) ?? {
      currencyId: key,
      code: shipment.shippingCurrency.code,
      amount: d(0),
    }
    current.amount = current.amount.plus(shipment.finalShippingCharge.toString())
    revenueByCurrency.set(key, current)
  }

  const expensesByCurrency = new Map<string, { currencyId: string; code: string; amount: ReturnType<typeof d> }>()
  for (const expense of load.expenses) {
    const key = expense.currencyId
    const current = expensesByCurrency.get(key) ?? {
      currencyId: key,
      code: expense.currency.code,
      amount: d(0),
    }
    current.amount = current.amount.plus(expense.amount.toString())
    expensesByCurrency.set(key, current)
  }

  const allCurrencyIds = new Set([...revenueByCurrency.keys(), ...expensesByCurrency.keys()])
  const profitByCurrency = [...allCurrencyIds].map((currencyId) => {
    const revenue = revenueByCurrency.get(currencyId)
    const expense = expensesByCurrency.get(currencyId)
    const code = revenue?.code ?? expense?.code ?? '?'
    const rev = revenue?.amount ?? d(0)
    const exp = expense?.amount ?? d(0)
    return {
      currencyId,
      code,
      revenue: money(rev).toFixed(2),
      expenses: money(exp).toFixed(2),
      profit: money(rev.minus(exp)).toFixed(2),
    }
  })

  return {
    ...load,
    derived: {
      customerCount: uniqueCustomers.size,
      shipmentCount,
      totalParcels,
      totalWeightKg: totalWeight.toFixed(3),
      revenueByCurrency: [...revenueByCurrency.values()].map((r) => ({
        ...r,
        amount: money(r.amount).toFixed(2),
      })),
      expensesByCurrency: [...expensesByCurrency.values()].map((e) => ({
        ...e,
        amount: money(e.amount).toFixed(2),
      })),
      profitByCurrency,
    },
  }
}

async function buildLoadSummary(prisma: PrismaClient, where: Prisma.LoadWhereInput) {
  const [total, air, sea, land, active] = await Promise.all([
    prisma.load.count({ where }),
    prisma.load.count({ where: { ...where, method: 'AIR' } }),
    prisma.load.count({ where: { ...where, method: 'SEA' } }),
    prisma.load.count({ where: { ...where, method: 'LAND' } }),
    prisma.load.count({ where: { ...where, status: { not: 'CLOSED' } } }),
  ])
  return { total, air, sea, land, active }
}

export async function listLoads(
  prisma: PrismaClient,
  input: PaginationParams & {
    search?: string
    status?: string
    method?: string
    needsProcessing?: boolean
    /** true = loads whose arrival has been checked in; false = not yet checked in. */
    arrivalProcessed?: boolean
    queue?: string
  },
) {
  const where: Prisma.LoadWhereInput = {}
  const qw = loadQueueWhere(input.queue)
  if (qw) where.AND = [...((Array.isArray(where.AND) ? where.AND : where.AND ? [where.AND] : []) as object[]), qw] as never
  if (input.status) where.status = input.status as Prisma.EnumLoadStatusFilter['equals']
  if (input.method) where.method = input.method as Prisma.EnumShipmentMethodFilter['equals']
  if (input.needsProcessing) {
    where.arrivalProcessedAt = null
    where.status = { in: ['ON_THE_WAY', 'ARRIVED'] } // not yet checked in, so later steps never apply
  }
  if (input.arrivalProcessed === true) where.arrivalProcessedAt = { not: null }
  if (input.arrivalProcessed === false) where.arrivalProcessedAt = null
  if (input.search) {
    where.OR = [
      { loadNumber: { contains: input.search, mode: 'insensitive' } },
      { origin: { contains: input.search, mode: 'insensitive' } },
      { destination: { contains: input.search, mode: 'insensitive' } },
      { transportReference: { contains: input.search, mode: 'insensitive' } },
      { carrierName: { contains: input.search, mode: 'insensitive' } },
    ]
  }

  const [total, data, summary] = await Promise.all([
    prisma.load.count({ where }),
    prisma.load.findMany({
      where,
      skip: input.skip,
      take: input.take,
      orderBy: { createdAt: 'desc' },
      include: {
        airportPort: true,
        _count: { select: { shipments: true, deliveries: true } },
      },
    }),
    buildLoadSummary(prisma, where),
  ])

  return { data, pagination: paginationMeta(input.page, input.pageSize, total), summary }
}
