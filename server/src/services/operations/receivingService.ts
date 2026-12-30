import { receivingQueueWhere } from '../workspace/workQueues.js'
import { enforceCreateShipmentRule, type CustomerOverride } from '../customer/customerPolicy.js'
import type { Prisma, PrismaClient } from '@prisma/client'
import { nextNumber } from '../numberSequence.js'
import { writeAudit } from '../../middleware/auth.js'
import { AppError } from '../../utils/errors.js'
import { calculateShippingCharge, d, money, weight } from '../../utils/decimal.js'
import { parseWeightInput, parseWeightInputOptional, resolveGoodsValue } from '../../utils/validation.js'
import { resolveShippingRatePerKg, resolveDefaultRateFromDb, resolveCustomerExceptionRate } from './shippingRate.js'
import { paginationMeta, type PaginationParams } from '../../utils/pagination.js'
import { financialTransaction, isUniqueViolation, lockRow } from '../finance/concurrency.js'
import { assertCustomerCanBeChargedIn } from '../finance/ledger.js'
import { parseMoneyInput } from '../../utils/moneyString.js'
import { postedSharedShares } from '../finance/goodsPlan.js'
import { resolveGoodsOrder } from './goodsOrder.js'
import { createCustomerOrder } from './customerOrderService.js'

function buildReceivingWhere(
  input: PaginationParams & {
    search?: string
    status?: string
    customerId?: string
    merchantId?: string
    goodsTypeId?: string
    receivedFrom?: Date
    receivedTo?: Date
    /** Work queue (see services/workspace/workQueues.ts). */
    queue?: string
  },
): Prisma.ReceivingWhereInput {
  const where: Prisma.ReceivingWhereInput = {}
  const qw = receivingQueueWhere(input.queue)
  if (qw) where.AND = [...((Array.isArray(where.AND) ? where.AND : where.AND ? [where.AND] : []) as object[]), qw] as never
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
      { packageBagNumber: { contains: input.search, mode: 'insensitive' } },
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
      lines: { none: { shipment: { isNot: null } } },
    },
  })

  const incompleteCount = await prisma.receiving.count({
    where: { status: 'INCOMPLETE' },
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
    incompleteCount,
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
    queue?: string
  },
) {
  const where = buildReceivingWhere(input)

  const [total, data, summary] = await Promise.all([
    prisma.receiving.count({ where }),
    prisma.receiving.findMany({
      where,
      skip: input.skip,
      take: input.take,
      orderBy: { createdAt: 'desc' },
      include: {
        customer: true,
        merchant: true,
        goodsType: true,
        goodsCurrency: true,
        shipment: { select: { id: true, shipmentNumber: true, status: true } },
        lines: {
          orderBy: { sortOrder: 'asc' },
          include: {
            customer: { select: { id: true, code: true, name: true } },
            goodsType: { select: { id: true, name: true } },
            shipment: { select: { id: true, shipmentNumber: true, status: true } },
          },
        },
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
      lines: {
        orderBy: { sortOrder: 'asc' },
        include: {
          customer: { select: { id: true, code: true, name: true, phone: true } },
          goodsType: { select: { id: true, name: true } },
          goodsCurrency: { select: { id: true, code: true, symbol: true } },
          customerOrder: { select: { id: true, orderNumber: true } },
          merchantOrder: { select: { id: true, merchantOrderNumber: true } },
          shipment: {
            select: {
              id: true, shipmentNumber: true, status: true,
              finalShippingCharge: true, shippingRatePerKg: true, shippingCurrencyId: true,
            },
          },
        },
      },
      createdBy: { select: { id: true, name: true, email: true } },
      customerOrder: { select: { id: true, orderNumber: true } },
      merchantOrder: { select: { id: true, merchantOrderNumber: true } },
    },
  })
  if (!receiving) throw new AppError('RECEIVING_NOT_FOUND', 'Receiving not found.', 404)
  // On a funded shared receiving: what each customer was charged (D3), the same split as the ledger posting.
  const shares = postedSharedShares(receiving)
  const goodsSplit = shares
    ? shares.map((x) => {
      const line = receiving.lines.find((l) => l.id === x.lineId)
      return { lineId: x.lineId, customerId: x.customerId, customerCode: line?.customer.code ?? null, customerName: line?.customer.name ?? null, value: x.value.toFixed(2), funded: x.funded.toFixed(2), commission: x.commission.toFixed(2), transferFee: x.transferFee.toFixed(2) }
    })
    : null
  return { ...receiving, goodsSplit }
}

export type ReceivingLineInput = {
  customerId: string
  goodsTypeId?: string | null
  description?: string | null
  pieces: number
  /** Weight in kg. Null or empty = not yet measured; the line weight will be null. */
  weightKg?: string | null
  goodsInvoiceValue?: string
  noGoodsValue?: boolean
  goodsCurrencyId: string
  /** The merchant of this line's goods. Null or absent = the receiving's merchant. */
  merchantId?: string | null
  /** Shared carton: the order this customer's goods belong to. */
  merchantOrderId?: string | null
  customerOrderId?: string | null
}

/** Reads a typed total (e.g. "1,250.50") without accepting a negative or a malformed number. */
function normalizeGoodsTotal(raw: string): string {
  if (/^-/.test(raw)) throw new AppError('NEGATIVE_GOODS_VALUE', 'The goods value cannot be negative.', 422)
  return parseMoneyInput(raw, { allowZero: true })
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
    /** Weight in kg. Null or empty = not yet measured; the receiving is saved as INCOMPLETE. */
    weightKg?: string | null
    goodsInvoiceValue?: string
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
    /** Refuse goods that look already recorded (POSSIBLE_DUPLICATE) instead of saving them a second time. */
    duplicateCheck?: boolean
    /** Pre-arrival order fulfilment: links this receiving to one merchant order. */
    merchantOrderId?: string | null
    /** The customer order these goods belong to, when there is no merchant order (owner request 9 Dec 2026). */
    customerOrderId?: string | null
    /** Everything belongs to a customer order (owner request 30 Dec 2026): goods with no order chosen get a new one, saved with them. */
    createMissingOrders?: boolean
    /** Multi-customer lines. When provided the header fields still apply to the overall batch,
     *  but each customer's portion is captured here. The first line's customerId is the header customer. */
    lines?: ReceivingLineInput[]
  },
) {
  // Acceptance audit D2: a header customer that has no line of its own would be silently replaced and its goods lost.
  if (input.lines && input.lines.length > 0 && input.customerId && !input.lines.some((l) => l.customerId === input.customerId)) {
    throw new AppError('HEADER_CUSTOMER_NOT_IN_LINES', 'The customer of this receiving must have its own line. Add a line for this customer.', 422)
  }
  const cleanWeight = parseWeightInputOptional(input.weightKg ?? null)
  // Acceptance audit D9: on a shared (multi-customer) receiving the goods values are entered per line and the screen
  // sends "0" for the whole carton. The carton's value is the sum of its lines, so the lines and the total always
  // reconcile (needed to split the goods money per customer, D3). A different non-zero total is refused.
  const multiLine = Boolean(input.lines && input.lines.length > 0)
  let noGoodsValue = input.noGoodsValue === true
  let cleanGoodsValue: string
  if (multiLine) {
    const lineValues = input.lines!.map((l) => resolveGoodsValue({ value: l.goodsInvoiceValue, noGoodsValue: l.noGoodsValue === true }))
    const total = lineValues.reduce((sum, v) => sum.plus(v), money(0))
    noGoodsValue = input.lines!.every((l) => l.noGoodsValue === true)
    const given = (input.goodsInvoiceValue ?? '').trim()
    if (given !== '' && !noGoodsValue && !money(normalizeGoodsTotal(given)).isZero() && !money(normalizeGoodsTotal(given)).equals(total)) {
      throw new AppError('GOODS_VALUE_MISMATCH', `The lines add up to ${total.toFixed(2)} but the total entered is ${money(normalizeGoodsTotal(given)).toFixed(2)}. The total must be the sum of the lines.`, 422)
    }
    cleanGoodsValue = total.toFixed(2)
  } else {
    cleanGoodsValue = resolveGoodsValue({ value: input.goodsInvoiceValue, noGoodsValue })
  }

  // Determine lines to create
  const linesToCreate: ReceivingLineInput[] = input.lines && input.lines.length > 0
    ? input.lines
    : [{
        customerId: input.customerId,
        goodsTypeId: input.goodsTypeId,
        pieces: input.pieces,
        weightKg: input.weightKg,
        goodsInvoiceValue: input.goodsInvoiceValue,
        noGoodsValue: input.noGoodsValue,
        goodsCurrencyId: input.goodsCurrencyId,
      }]

  // For multi-customer receiving, the header customer is the first line's customer
  const headerCustomerId = linesToCreate[0].customerId

  try {
  return await prisma.$transaction(async (tx) => {
    if (input.clientMutationId) {
      const existing = await tx.receiving.findUnique({ where: { clientMutationId: input.clientMutationId } })
      if (existing) return existing
    }

    // Check for duplicate bag/barcode number before creating.
    // The DB unique index enforces this for concurrent requests; this check gives a clear error message.
    if (input.packageBagNumber) {
      const dup = await tx.receiving.findUnique({ where: { packageBagNumber: input.packageBagNumber } })
      if (dup) {
        throw new AppError(
          'DUPLICATE_BAG_NUMBER',
          `Bag / barcode number "${input.packageBagNumber}" is already recorded on receiving ${dup.receivingNumber}. Each parcel must have a unique number.`,
          409,
        )
      }
    }

    // The order the goods belong to: one for the whole carton, or one per customer on a shared carton (on the lines).
    let customerOrderId = await resolveGoodsOrder(tx, {
      merchantOrderId: input.merchantOrderId, customerOrderId: input.customerOrderId,
      merchantId: input.merchantId, customerIds: input.merchantOrderId ? linesToCreate.map((l) => l.customerId) : [headerCustomerId],
    })
    const lineOrders: Array<string | null> = []
    const orderOfCustomer = new Map<string, string | null>()
    const linkedLines = linesToCreate.some((l) => l.merchantOrderId || l.customerOrderId)
    if (linkedLines && customerOrderId) {
      throw new AppError('ORDER_MISMATCH', 'Choose the order for each customer, or one order for the whole carton, not both.', 422)
    }
    for (const line of linesToCreate) {
      const orderId = await resolveGoodsOrder(tx, {
        merchantOrderId: line.merchantOrderId, customerOrderId: line.customerOrderId,
        merchantId: line.merchantId ?? input.merchantId, customerIds: [line.customerId],
      })
      // The customer's goods money in one carton is one sum, so it can only count for one order.
      if (linkedLines && orderOfCustomer.has(line.customerId) && orderOfCustomer.get(line.customerId) !== orderId) {
        throw new AppError('ONE_ORDER_PER_CARTON', 'A customer’s goods in one carton must belong to one order. Record the other order’s goods separately.', 422)
      }
      orderOfCustomer.set(line.customerId, orderId)
      lineOrders.push(orderId)
    }

    // Lock the customer row so concurrent receivings for the same customer serialize here.
    await lockRow(tx, 'customers', headerCustomerId)

    if (input.clientMutationId) {
      // The same request sent twice at once: the second one waited for the lock and now sees the first one's goods.
      const existing = await tx.receiving.findUnique({ where: { clientMutationId: input.clientMutationId } })
      if (existing) return existing
    }
    if (input.duplicateCheck) {
      // Two cartons with different bag numbers are different goods, so they are never a duplicate.
      const same = await tx.receiving.findFirst({
        where: {
          customerId: headerCustomerId, merchantId: input.merchantId, parcels: input.parcels, pieces: input.pieces, weightKg: cleanWeight,
          ...(input.packageBagNumber ? { packageBagNumber: null } : {}),
          OR: [
            { createdAt: { gte: new Date(Date.now() - 24 * 60 * 60 * 1000) } },
            ...(input.externalDocumentNumber ? [{ externalDocumentNumber: { equals: input.externalDocumentNumber, mode: 'insensitive' as const } }] : []),
          ],
        },
        orderBy: { createdAt: 'desc' },
        select: { id: true, receivingNumber: true },
      })
      if (same) {
        throw new AppError(
          'POSSIBLE_DUPLICATE',
          `${same.receivingNumber} already has the same customer, merchant, cartons (${input.parcels}), pieces (${input.pieces}) and ${cleanWeight == null ? 'no weight' : `weight (${Number(cleanWeight)} kg)`}. Save again only if this is another delivery.`,
          409,
          { receivingId: same.id, receivingNumber: same.receivingNumber },
        )
      }
    }

    if (input.createMissingOrders && !customerOrderId) {
      const newOrder = async (customerId: string, own: ReceivingLineInput[]) => {
        const value = own.reduce((sum, l) => sum.plus(resolveGoodsValue({ value: l.goodsInvoiceValue, noGoodsValue: l.noGoodsValue === true })), money(0))
        const order = await createCustomerOrder(tx, {
          customerId, userId: input.createdById,
          description: (own.map((l) => l.description?.trim()).filter(Boolean).join(', ') || input.description).slice(0, 500),
          estimatedGoodsValue: value.gt(0) ? value.toFixed(2) : null,
        })
        return order.id
      }
      if (!multiLine) customerOrderId = await newOrder(headerCustomerId, linesToCreate)
      else {
        for (const [customerId, orderId] of orderOfCustomer) {
          if (!orderId) orderOfCustomer.set(customerId, await newOrder(customerId, linesToCreate.filter((l) => l.customerId === customerId)))
        }
        lineOrders.splice(0, lineOrders.length, ...linesToCreate.map((l) => orderOfCustomer.get(l.customerId) ?? null))
      }
    }

    // Per-customer parcel numbers run on: a receiving of 3 parcels takes numbers #1–#3, the next one starts at #4
    // (owner request 9 Dec 2026). customerParcelSeq is the first number of the receiving's range.
    const customerParcelSeq = await nextCustomerParcelNumber(tx, headerCustomerId)

    const receivingNumber = await nextNumber(tx, 'receiving', 'RCV-', 4)
    const receiving = await tx.receiving.create({
      data: {
        receivingNumber,
        customerParcelSeq,
        customerId: headerCustomerId,
        merchantId: input.merchantId,
        goodsTypeId: linesToCreate[0].goodsTypeId ?? input.goodsTypeId,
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
        status: cleanWeight == null ? 'INCOMPLETE' : 'RECEIVED',
        createdById: input.createdById,
        clientMutationId: input.clientMutationId,
        merchantOrderId: input.merchantOrderId ?? null,
        customerOrderId,
      },
    })

    // Create receiving lines
    for (let i = 0; i < linesToCreate.length; i++) {
      const line = linesToCreate[i]
      const lineWeight = parseWeightInputOptional(line.weightKg ?? null)
      const lineNoGoodsValue = line.noGoodsValue === true
      const lineGoodsValue = resolveGoodsValue({ value: line.goodsInvoiceValue, noGoodsValue: lineNoGoodsValue })
      await tx.receivingLine.create({
        data: {
          receivingId: receiving.id,
          customerId: line.customerId,
          goodsTypeId: line.goodsTypeId ?? null,
          description: line.description ?? null,
          pieces: line.pieces,
          weightKg: lineWeight,
          goodsInvoiceValue: lineGoodsValue,
          noGoodsValue: lineNoGoodsValue,
          goodsCurrencyId: line.goodsCurrencyId,
          merchantId: line.merchantId && line.merchantId !== input.merchantId ? line.merchantId : null,
          merchantOrderId: line.merchantOrderId ?? null,
          customerOrderId: lineOrders[i],
          sortOrder: i,
        },
      })
    }

    await writeAudit(tx, {
      userId: input.createdById,
      action: 'CREATE',
      entityType: 'Receiving',
      entityId: receiving.id,
      afterJson: receiving,
    })

    return receiving
  })
  } catch (error) {
    // Two requests at the same moment: the check above cannot see the other one's uncommitted row, so the database
    // unique keys decide. The same request sent twice returns the receiving already recorded; a second receiving
    // with a bag number already used gets the same clear refusal as the check above.
    if (input.clientMutationId && isUniqueViolation(error, 'client_mutation_id')) {
      const existing = await prisma.receiving.findUnique({ where: { clientMutationId: input.clientMutationId } })
      if (existing) return existing
    }
    if (input.packageBagNumber && isUniqueViolation(error, 'package_bag_number')) {
      const winner = await prisma.receiving.findUnique({ where: { packageBagNumber: input.packageBagNumber }, select: { receivingNumber: true } })
      throw new AppError(
        'DUPLICATE_BAG_NUMBER',
        `Bag / barcode number "${input.packageBagNumber}" is already recorded on receiving ${winner?.receivingNumber ?? 'another receiving'}. Each parcel must have a unique number.`,
        409,
      )
    }
    throw error
  }
}

/**
 * Confirms the measured weight for an INCOMPLETE receiving, promoting it to RECEIVED.
 * Once the weight is set the receiving can proceed to a shipment.
 */
export async function confirmReceivingWeight(
  prisma: PrismaClient,
  receivingId: string,
  rawWeight: string,
  updatedById: string,
  /** Weights for lines that have none yet, by line id. Needed only when two or more lines are unweighed. */
  rawLineWeights?: Record<string, string>,
) {
  const cleanWeight = parseWeightInput(rawWeight)
  return prisma.$transaction(async (tx) => {
    // Lock the row so two people confirming at once cannot both pass the status check.
    await tx.$queryRaw`SELECT id FROM receivings WHERE id = ${receivingId}::uuid FOR UPDATE`
    const receiving = await tx.receiving.findUnique({ where: { id: receivingId }, include: { lines: true } })
    if (!receiving) throw new AppError('RECEIVING_NOT_FOUND', 'Receiving not found.', 404)
    if (receiving.status !== 'INCOMPLETE') {
      throw new AppError('WEIGHT_ALREADY_SET', 'This receiving already has a confirmed weight.', 409)
    }

    // The shipment is built from the LINE weight, so every line must get a weight here.
    // (Before this fix only the header was updated and "Create shipment" then failed with RECEIVING_INCOMPLETE.)
    const unweighed = receiving.lines.filter((l) => l.weightKg == null)
    const lineUpdates: Array<{ id: string; weightKg: string }> = []
    if (unweighed.length === 1) {
      const known = receiving.lines
        .filter((l) => l.weightKg != null)
        .reduce((sum, l) => sum.plus(l.weightKg!.toString()), weight('0'))
      const explicit = rawLineWeights?.[unweighed[0].id]
      const rest = explicit != null ? weight(parseWeightInput(explicit)) : weight(cleanWeight).minus(known)
      if (!rest.gt(0)) {
        throw new AppError('WEIGHT_TOO_SMALL', 'The total weight must be more than the weight already recorded on the other lines.', 422)
      }
      lineUpdates.push({ id: unweighed[0].id, weightKg: rest.toFixed(3) })
    } else if (unweighed.length > 1) {
      for (const line of unweighed) {
        const raw = rawLineWeights?.[line.id]
        if (raw == null || raw === '') {
          throw new AppError('LINE_WEIGHTS_REQUIRED', 'This receiving has several customers. Enter the weight of each line.', 422)
        }
        lineUpdates.push({ id: line.id, weightKg: parseWeightInput(raw) })
      }
    }
    for (const u of lineUpdates) {
      await tx.receivingLine.update({ where: { id: u.id }, data: { weightKg: u.weightKg } })
    }

    const updated = await tx.receiving.update({
      where: { id: receivingId },
      data: { weightKg: cleanWeight, status: 'RECEIVED' },
    })
    await writeAudit(tx, {
      userId: updatedById,
      action: 'UPDATE',
      entityType: 'Receiving',
      entityId: receivingId,
      beforeJson: { status: receiving.status, weightKg: receiving.weightKg },
      afterJson: { ...updated, lineWeights: lineUpdates },
    })
    return updated
  })
}

/**
 * Create a shipment for a specific receiving line (multi-customer case) or
 * the single line of a single-customer receiving (backward compat).
 */
export async function createShipmentFromReceiving(
  prisma: PrismaClient,
  receivingId: string,
  input: {
    method: 'AIR' | 'SEA' | 'LAND'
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
    /** For multi-customer receivings: the specific line to create a shipment for. */
    lineId?: string
  },
) {
  return financialTransaction(prisma, async (tx) => {
    await lockRow(tx, 'receivings', receivingId)
    const receiving = await tx.receiving.findUnique({
      where: { id: receivingId },
      include: {
        customer: true,
        shipment: true,
        lines: {
          orderBy: { sortOrder: 'asc' },
          include: { shipment: { select: { id: true } } },
        },
      },
    })
    if (!receiving) throw new AppError('RECEIVING_NOT_FOUND', 'Receiving not found.', 404)

    // Block shipment creation until the receiving is fully measured.
    if (receiving.status === 'INCOMPLETE') {
      throw new AppError(
        'RECEIVING_INCOMPLETE',
        'This receiving is incomplete — weight has not been measured yet. Update the receiving with the confirmed weight before creating a shipment.',
        422,
      )
    }

    // Acceptance audit D4: a retried request (same client id) returns the shipment it already created.
    if (input.clientMutationId) {
      const existing = await tx.shipment.findUnique({ where: { clientMutationId: input.clientMutationId } })
      if (existing) return existing
    }

    // Resolve which line we're creating a shipment for
    let line: (typeof receiving.lines)[0] | null = null
    const isMultiCustomer = receiving.lines.length > 1

    if (input.lineId) {
      line = receiving.lines.find((l) => l.id === input.lineId) ?? null
      if (!line) throw new AppError('LINE_NOT_FOUND', 'Receiving line not found on this receiving.', 404)
      if (line.shipment) {
        throw new AppError('SHIPMENT_ALREADY_EXISTS', 'A shipment already exists for this line.', 409)
      }
    } else {
      // Backward compat: single-customer receiving
      if (receiving.shipment) {
        throw new AppError('SHIPMENT_ALREADY_EXISTS', 'A shipment already exists for this receiving.', 409)
      }
      if (isMultiCustomer) {
        throw new AppError('LINE_REQUIRED', 'This is a multi-customer receiving. Specify lineId to create a shipment for a specific line.', 422)
      }
      line = receiving.lines[0] ?? null
    }

    if (!line) {
      throw new AppError('LINE_NOT_FOUND', 'No receiving line found. The receiving may not have been migrated correctly.', 500)
    }

    // Load the customer for this line
    const lineCustomer = await tx.customer.findUniqueOrThrow({ where: { id: line.customerId } })
    await assertCustomerCanBeChargedIn(tx, line.customerId, input.shippingCurrencyId)

    const lineGoodsTypeId = line.goodsTypeId ?? null
    // Sequential awaits avoid Prisma 6 batching inside $transaction, which sends enum
    // parameters as the generic text type and breaks PostgreSQL operator resolution.
    const defaultRatePerKg = await resolveDefaultRateFromDb(tx, { method: input.method, currencyId: input.shippingCurrencyId, goodsTypeId: lineGoodsTypeId })
    const customerExceptionRatePerKg = lineGoodsTypeId
      ? await resolveCustomerExceptionRate(tx, { customerId: line.customerId, goodsTypeId: lineGoodsTypeId, method: input.method })
      : null
    let resolved
    try {
      resolved = resolveShippingRatePerKg({
        customer: lineCustomer,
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

    if (line.weightKg == null) {
      throw new AppError('RECEIVING_INCOMPLETE', 'This receiving line has no weight. Confirm the weight before creating a shipment.', 422)
    }
    const w = weight(line.weightKg.toString())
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
      customerId: line.customerId,
      newCharge: calculated,
      userId: input.createdById,
      override: input.customerOverride,
    })

    const shipmentNumber = await nextNumber(tx, 'shipment', 'SHP-', 5)

    // Single-customer: set receivingId so backward-compat queries still work.
    // Multi-customer line: no receivingId (would violate unique constraint if two lines → two shipments on same receiving).
    const setReceivingId = !isMultiCustomer ? receiving.id : null

    const shipment = await tx.shipment.create({
      data: {
        shipmentNumber,
        receivingId: setReceivingId,
        receivingLineId: line.id,
        customerOrderId: line.customerOrderId,
        customerId: line.customerId,
        merchantId: receiving.merchantId,
        method: input.method,
        goodsTypeId: line.goodsTypeId ?? receiving.goodsTypeId,
        description: line.description ?? receiving.description,
        parcels: receiving.parcels,
        pieces: line.pieces,
        weightKg: line.weightKg,
        packageBagNumber: receiving.packageBagNumber,
        goodsValue: line.goodsInvoiceValue,
        noGoodsValue: line.noGoodsValue,
        goodsCurrencyId: line.goodsCurrencyId,
        shippingRatePerKg: ratePerKg,
        shippingRateSource: resolved.source,
        externalDocumentNumber: receiving.externalDocumentNumber,
        baseShippingCharge: base.toString(),
        deliveryFee: money(input.deliveryFee ?? 0).toString(),
        additionalFees: money(input.additionalFees ?? 0).toString(),
        discount: money(input.discount ?? 0).toString(),
        finalShippingCharge: calculated.toString(),
        calculatedShippingCharge: calculated.toString(),
        shippingCurrencyId: input.shippingCurrencyId,
        manualRateOverride: input.manualRateOverride ?? false,
        manualRateOverrideReason: input.manualRateOverrideReason,
        status: 'WAITING_FOR_LOAD',
        receivedAt: receiving.receivedAt,
        createdById: input.createdById,
        clientMutationId: input.clientMutationId,
        customerNameSnapshot: lineCustomer.name,
        customerCodeSnapshot: lineCustomer.code,
      },
    })

    // Update receiving status: SHIPMENT_CREATED only when every line now has a shipment
    const shipmentsForReceiving = await tx.shipment.count({
      where: { receivingLine: { receivingId: receivingId } },
    })
    const allLinesProcessed = shipmentsForReceiving >= receiving.lines.length
    if (allLinesProcessed || !isMultiCustomer) {
      await tx.receiving.update({
        where: { id: receiving.id },
        data: { status: 'SHIPMENT_CREATED' },
      })
    }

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

/**
 * Add one or more lines to an existing RECEIVED/WAITING_FOR_SHIPMENT receiving.
 * Returns the updated receiving with all lines.
 */
export async function addReceivingLines(
  prisma: PrismaClient,
  receivingId: string,
  lines: ReceivingLineInput[],
  userId: string,
) {
  if (lines.length === 0) throw new AppError('VALIDATION_ERROR', 'Provide at least one line.', 422)

  return prisma.$transaction(async (tx) => {
    const receiving = await tx.receiving.findUnique({
      where: { id: receivingId },
      include: { lines: true },
    })
    if (!receiving) throw new AppError('RECEIVING_NOT_FOUND', 'Receiving not found.', 404)
    if (receiving.status === 'SHIPMENT_CREATED' || receiving.status === 'ASSIGNED_TO_LOAD') {
      throw new AppError('RECEIVING_LOCKED', 'Cannot add lines to a receiving that already has shipments.', 422)
    }
    // Acceptance audit D3/D9: once goods money is confirmed its split per customer is fixed; a new line would change it.
    if (receiving.goodsPostedAt) {
      throw new AppError('RECEIVING_LOCKED', 'Goods money is already confirmed for this receiving. Reverse it first, then add the line.', 422)
    }

    const nextSort = receiving.lines.length
    const created = []
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i]
      const lineWeight = parseWeightInputOptional(line.weightKg ?? null)
      const lineNoGoodsValue = line.noGoodsValue === true
      const lineGoodsValue = resolveGoodsValue({ value: line.goodsInvoiceValue, noGoodsValue: lineNoGoodsValue })
      const row = await tx.receivingLine.create({
        data: {
          receivingId,
          customerId: line.customerId,
          goodsTypeId: line.goodsTypeId ?? null,
          description: line.description ?? null,
          pieces: line.pieces,
          weightKg: lineWeight,
          goodsInvoiceValue: lineGoodsValue,
          noGoodsValue: lineNoGoodsValue,
          goodsCurrencyId: line.goodsCurrencyId,
          merchantId: line.merchantId && line.merchantId !== receiving.merchantId ? line.merchantId : null,
          sortOrder: nextSort + i,
        },
      })
      created.push(row)
    }

    // The receiving's goods value stays the sum of its lines (D9), so the split per customer reconciles exactly.
    const allLines = [...receiving.lines, ...created]
    const total = allLines.reduce((sum, l) => sum.plus(l.noGoodsValue ? 0 : l.goodsInvoiceValue.toString()), money(0))
    await tx.receiving.update({
      where: { id: receivingId },
      data: { goodsInvoiceValue: total.toFixed(2), noGoodsValue: allLines.every((l) => l.noGoodsValue) },
    })

    await writeAudit(prisma, {
      userId,
      action: 'UPDATE',
      entityType: 'Receiving',
      entityId: receivingId,
      afterJson: { addedLines: created.length },
    })

    return tx.receiving.findUniqueOrThrow({
      where: { id: receivingId },
      include: {
        lines: {
          orderBy: { sortOrder: 'asc' },
          include: {
            customer: { select: { id: true, code: true, name: true } },
            goodsType: { select: { id: true, name: true } },
            shipment: { select: { id: true, shipmentNumber: true, status: true } },
          },
        },
      },
    })
  })
}

/** The next free per-customer parcel number: one past the last number of the customer's latest range. */
export async function nextCustomerParcelNumber(db: Prisma.TransactionClient | PrismaClient, customerId: string): Promise<number> {
  const rows = await db.$queryRaw<Array<{ next: number | null }>>`
    SELECT MAX(customer_parcel_seq + GREATEST(parcels, 1))::int AS next FROM receivings WHERE customer_id = ${customerId}::uuid
  `
  return rows[0]?.next ?? 1
}
