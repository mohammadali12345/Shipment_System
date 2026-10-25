import { enforceCreateShipmentRule, type CustomerOverride } from '../customer/customerPolicy.js'
import type { Prisma, PrismaClient } from '@prisma/client'
import { nextNumber } from '../numberSequence.js'
import { writeAudit } from '../../middleware/auth.js'
import { AppError } from '../../utils/errors.js'
import { calculateShippingCharge, d, money, weight } from '../../utils/decimal.js'
import { parseWeightInput, resolveGoodsValue } from '../../utils/validation.js'
import { resolveShippingRatePerKg, resolveDefaultRateFromDb, resolveCustomerExceptionRate } from './shippingRate.js'
import { paginationMeta, type PaginationParams } from '../../utils/pagination.js'
import { financialTransaction, lockRow } from '../finance/concurrency.js'

function buildReceivingWhere(
  input: PaginationParams & {
    search?: string
    status?: string
    customerId?: string
    merchantId?: string
    goodsTypeId?: string
    receivedFrom?: Date
    receivedTo?: Date
  },
): Prisma.ReceivingWhereInput {
  const where: Prisma.ReceivingWhereInput = {}
  if (input.status) where.status = input.status as Prisma.EnumReceivingStatusFilter['equals']
  if (input.customerId) where.customerId = input.customerId
  if (input.merchantId) where.merchantId = input.merchantId
  if (input.goodsTypeId) where.goodsTypeId = input.goodsTypeId
  if (input.receivedFrom || input.receivedTo) {
    where.receivedAt = {}
    if (input.receivedFrom) where.receivedAt.gte = input.receivedFrom
    if (input.receivedTo) where.receivedAt.lte = input.receivedTo
  }
  if (input.search) {
    where.OR = [
      { receivingNumber: { contains: input.search, mode: 'insensitive' } },
      { externalDocumentNumber: { contains: input.search, mode: 'insensitive' } },
      { description: { contains: input.search, mode: 'insensitive' } },
      { customer: { name: { contains: input.search, mode: 'insensitive' } } },
      { customer: { code: { contains: input.search, mode: 'insensitive' } } },
      { merchant: { name: { contains: input.search, mode: 'insensitive' } } },
    ]
  }
  return where
}

async function buildReceivingSummary(
  prisma: PrismaClient,
  where: Prisma.ReceivingWhereInput,
) {
  const agg = await prisma.receiving.aggregate({
    where,
    _count: { _all: true },
    _sum: { parcels: true, weightKg: true },
  })

  const waitingForShipment = await prisma.receiving.count({
    where: {
      ...where,
      status: { in: ['RECEIVED', 'WAITING_FOR_SHIPMENT'] },
      shipment: { is: null },
    },
  })

  const startOfToday = new Date()
  startOfToday.setHours(0, 0, 0, 0)
  const endOfToday = new Date()
  endOfToday.setHours(23, 59, 59, 999)

  const receivedToday = await prisma.receiving.count({
    where: {
      receivedAt: { gte: startOfToday, lte: endOfToday },
    },
  })

  return {
    receivedToday,
    waitingForShipment,
    totalParcels: agg._sum.parcels ?? 0,
    totalWeightKg: weight(agg._sum.weightKg?.toString() ?? '0').toFixed(3),
  }
}

export async function listReceivings(
  prisma: PrismaClient,
  input: PaginationParams & {
    search?: string
    status?: string
    customerId?: string
    merchantId?: string
    goodsTypeId?: string
    receivedFrom?: Date
    receivedTo?: Date
  },
) {
  const where = buildReceivingWhere(input)

  const [total, data, summary] = await Promise.all([
    prisma.receiving.count({ where }),
    prisma.receiving.findMany({
      where,
      skip: input.skip,
      take: input.take,
      orderBy: { receivedAt: 'desc' },
      include: {
        customer: true,
        merchant: true,
        goodsType: true,
        goodsCurrency: true,
        shipment: { select: { id: true, shipmentNumber: true, status: true } },
      },
    }),
    buildReceivingSummary(prisma, where),
  ])

  return { data, pagination: paginationMeta(input.page, input.pageSize, total), summary }
}

export async function getReceivingDetail(prisma: PrismaClient, id: string) {
  const receiving = await prisma.receiving.findUnique({
    where: { id },
    include: {
      customer: { include: { area: true } },
      merchant: true,
      goodsType: true,
      goodsCurrency: true,
      shipment: true,
      createdBy: { select: { id: true, name: true, email: true } },
    },
  })
  if (!receiving) throw new AppError('RECEIVING_NOT_FOUND', 'Receiving not found.', 404)
  return receiving
}

export async function createReceiving(
  prisma: PrismaClient,
  input: {
    customerId: string
    merchantId: string
    goodsTypeId: string
    description: string
    parcels: number
    pieces: number
    weightKg: string
    /** Leave out (or empty) only together with noGoodsValue. */
    goodsInvoiceValue?: string
    /** "No goods value": the goods have no value and the value is exactly 0. */
    noGoodsValue?: boolean
    goodsCurrencyId: string
    goodsPaymentStatus?: 'UNCONFIRMED' | 'UNPAID' | 'PARTIAL' | 'PAID'
    goodsPaymentArrangement?: 'FULL_PAYMENT' | 'DEPOSIT_PARTIAL' | 'CREDIT_DEBT'
    goodsAmountPaid?: string
    externalDocumentNumber?: string
    receivedAt?: Date
    notes?: string
    packageBagNumber?: string
    referenceAirportNumber?: string
    createdById: string
    clientMutationId?: string
  },
) {
  // Refuse bad numbers before anything is saved (no rounding, no guessing).
  const cleanWeight = parseWeightInput(input.weightKg)
  const noGoodsValue = input.noGoodsValue === true
  const cleanGoodsValue = resolveGoodsValue({ value: input.goodsInvoiceValue, noGoodsValue })
  return prisma.$transaction(async (tx) => {
    if (input.clientMutationId) {
      const existing = await tx.receiving.findUnique({ where: { clientMutationId: input.clientMutationId } })
      if (existing) return existing
    }

    const receivingNumber = await nextNumber(tx, 'receiving', 'RCV-', 4)
    const receiving = await tx.receiving.create({
      data: {
        receivingNumber,
        customerId: input.customerId,
        merchantId: input.merchantId,
        goodsTypeId: input.goodsTypeId,
        description: input.description,
        parcels: input.parcels,
        pieces: input.pieces,
        weightKg: cleanWeight,
        goodsInvoiceValue: cleanGoodsValue,
        noGoodsValue,
        goodsCurrencyId: input.goodsCurrencyId,
        goodsPaymentStatus: input.goodsPaymentStatus ?? 'UNCONFIRMED',
        goodsPaymentArrangement: input.goodsPaymentArrangement,
        goodsAmountPaid: money(input.goodsAmountPaid ?? 0).toString(),
        externalDocumentNumber: input.externalDocumentNumber,
        receivedAt: input.receivedAt ?? new Date(),
        notes: input.notes,
        packageBagNumber: input.packageBagNumber,
        referenceAirportNumber: input.referenceAirportNumber,
        status: 'RECEIVED',
        createdById: input.createdById,
        clientMutationId: input.clientMutationId,
      },
    })

    await writeAudit(prisma, {
      userId: input.createdById,
      action: 'CREATE',
      entityType: 'Receiving',
      entityId: receiving.id,
      afterJson: receiving,
    })

    return receiving
  })
}

export async function createShipmentFromReceiving(
  prisma: PrismaClient,
  receivingId: string,
  input: {
    method: 'AIR' | 'SEA'
    shippingCurrencyId: string
    deliveryFee?: string
    additionalFees?: string
    discount?: string
    manualRateOverride?: boolean
    manualRateOverrideReason?: string
    shippingRatePerKg?: string
    createdById: string
    clientMutationId?: string
    customerOverride?: CustomerOverride
  },
) {
  return financialTransaction(prisma, async (tx) => {
    // Two people pressing Create Shipment on the same receiving: the second waits, then sees the first one's shipment.
    await lockRow(tx, 'receivings', receivingId)
    const receiving = await tx.receiving.findUnique({
      where: { id: receivingId },
      include: { customer: true, shipment: true },
    })
    if (!receiving) throw new AppError('RECEIVING_NOT_FOUND', 'Receiving not found.', 404)
    if (receiving.shipment) {
      throw new AppError('SHIPMENT_ALREADY_EXISTS', 'A shipment already exists for this receiving.', 409)
    }

    if (input.clientMutationId) {
      const existing = await tx.shipment.findUnique({ where: { clientMutationId: input.clientMutationId } })
      if (existing) return existing
    }

    const receivingGoodsTypeId = receiving.goodsTypeId ?? null
    const [defaultRatePerKg, customerExceptionRatePerKg] = await Promise.all([
      resolveDefaultRateFromDb(tx, { method: input.method, currencyId: input.shippingCurrencyId, goodsTypeId: receivingGoodsTypeId }),
      receivingGoodsTypeId
        ? resolveCustomerExceptionRate(tx, { customerId: receiving.customerId, goodsTypeId: receivingGoodsTypeId, method: input.method })
        : null,
    ])
    let resolved
    try {
      resolved = resolveShippingRatePerKg({
        customer: receiving.customer,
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

    const w = weight(receiving.weightKg.toString())
    const calculated = calculateShippingCharge({
      weightKg: w,
      ratePerKg: money(ratePerKg),
      deliveryFee: money(input.deliveryFee ?? 0),
      additionalFees: money(input.additionalFees ?? 0),
      discount: money(input.discount ?? 0),
    })
    const base = money(w.mul(ratePerKg))
    if (calculated.lt(0)) throw new AppError('CHARGE_NEGATIVE', 'The discount is larger than the shipping charge and fees, so the charge would be negative. Lower the discount.', 422)
    const finalCharge = calculated

    await enforceCreateShipmentRule(tx, prisma, {
      customerId: receiving.customerId,
      newCharge: finalCharge,
      userId: input.createdById,
      override: input.customerOverride,
    })

    const shipmentNumber = await nextNumber(tx, 'shipment', 'SHP-', 5)
    const shipment = await tx.shipment.create({
      data: {
        shipmentNumber,
        receivingId: receiving.id,
        customerId: receiving.customerId,
        merchantId: receiving.merchantId,
        method: input.method,
        goodsTypeId: receiving.goodsTypeId,
        description: receiving.description,
        parcels: receiving.parcels,
        pieces: receiving.pieces,
        weightKg: receiving.weightKg,
        packageBagNumber: receiving.packageBagNumber,
        goodsValue: receiving.goodsInvoiceValue,
        noGoodsValue: receiving.noGoodsValue,
        goodsCurrencyId: receiving.goodsCurrencyId,
        shippingRatePerKg: ratePerKg,
        shippingRateSource: resolved.source,
        externalDocumentNumber: receiving.externalDocumentNumber,
        baseShippingCharge: base.toString(),
        deliveryFee: money(input.deliveryFee ?? 0).toString(),
        additionalFees: money(input.additionalFees ?? 0).toString(),
        discount: money(input.discount ?? 0).toString(),
        finalShippingCharge: finalCharge.toString(),
        calculatedShippingCharge: calculated.toString(),
        shippingCurrencyId: input.shippingCurrencyId,
        manualRateOverride: input.manualRateOverride ?? false,
        manualRateOverrideReason: input.manualRateOverrideReason,
        status: 'WAITING_FOR_LOAD',
        receivedAt: receiving.receivedAt,
        createdById: input.createdById,
        clientMutationId: input.clientMutationId,
        customerNameSnapshot: receiving.customer.name,
        customerCodeSnapshot: receiving.customer.code,
      },
    })

    await tx.receiving.update({
      where: { id: receiving.id },
      data: { status: 'SHIPMENT_CREATED' },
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
