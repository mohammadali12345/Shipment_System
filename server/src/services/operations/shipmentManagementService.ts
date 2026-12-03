import type { PrismaClient } from '@prisma/client'
import { writeAudit } from '../../middleware/auth.js'
import { AppError } from '../../utils/errors.js'
import { calculateShippingCharge, money, weight } from '../../utils/decimal.js'
import { parseWeightInput, resolveGoodsValue } from '../../utils/validation.js'
import { resolveShippingRatePerKg, resolveDefaultRateFromDb, resolveCustomerExceptionRate } from './shippingRate.js'
import { getShipmentDetail } from './shipmentLoadService.js'

export type ShipmentEditableField =
  | 'description'
  | 'notes'
  | 'externalDocumentNumber'
  | 'packageBagNumber'
  | 'airportReference'
  | 'receivedAt'
  | 'merchantId'
  | 'customerId'
  | 'method'
  | 'goodsTypeId'
  | 'parcels'
  | 'pieces'
  | 'weightKg'
  | 'goodsValue'
  | 'deliveryFee'
  | 'additionalFees'
  | 'discount'
  | 'manualRateOverride'
  | 'manualRateOverrideReason'
  | 'shippingRatePerKg'

async function loadShipmentContext(prisma: PrismaClient, id: string) {
  const shipment = await prisma.shipment.findUnique({
    where: { id },
    include: {
      load: true,
      delivery: true,
      receiving: true,
      _count: { select: { collections: true } },
    },
  })
  if (!shipment) throw new AppError('SHIPMENT_NOT_FOUND', 'Shipment not found.', 404)
  return shipment
}

export async function getShipmentDeleteEligibility(prisma: PrismaClient, id: string) {
  const shipment = await loadShipmentContext(prisma, id)

  const ledgerCount = await prisma.ledgerEntry.count({
    where: { referenceType: 'SHIPMENT', referenceId: id },
  })

  const blockers: string[] = []
  if (shipment.loadId) blockers.push('assigned to a load')
  if (shipment.delivery) blockers.push('delivery record')
  if (shipment._count.collections > 0) blockers.push(`${shipment._count.collections} collection(s)`)
  if (ledgerCount > 0) blockers.push(`${ledgerCount} ledger entry(ies)`)
  if (shipment.load?.arrivalProcessedAt) blockers.push('load arrival processed')

  return {
    canHardDelete: blockers.length === 0,
    blockers,
    suggestArchive: blockers.length > 0,
    archived: Boolean(shipment.archivedAt),
  }
}

export async function getShipmentEditPolicy(prisma: PrismaClient, id: string) {
  const shipment = await loadShipmentContext(prisma, id)

  const ledgerCount = await prisma.ledgerEntry.count({
    where: { referenceType: 'SHIPMENT', referenceId: id },
  })

  const financialLock =
    Boolean(shipment.delivery) ||
    shipment._count.collections > 0 ||
    ledgerCount > 0 ||
    Boolean(shipment.load?.arrivalProcessedAt)

  const operationalLock = Boolean(shipment.loadId) || shipment.status === 'DELIVERED'

  const receivingLock = Boolean(shipment.receivingId)

  const editable: ShipmentEditableField[] = ['description', 'externalDocumentNumber', 'packageBagNumber', 'airportReference']

  if (!financialLock) {
    editable.push('receivedAt', 'deliveryFee', 'additionalFees', 'discount')
    if (!operationalLock) {
      editable.push('parcels', 'pieces', 'weightKg', 'goodsValue', 'goodsTypeId', 'method')
      editable.push('manualRateOverride', 'manualRateOverrideReason', 'shippingRatePerKg')
      if (!receivingLock) {
        editable.push('merchantId', 'customerId')
      } else {
        editable.push('merchantId')
      }
    }
  }

  return {
    archived: Boolean(shipment.archivedAt),
    financialLock,
    operationalLock,
    receivingLock,
    editableFields: editable,
    status: shipment.status,
  }
}

export async function updateShipmentManaged(
  prisma: PrismaClient,
  id: string,
  input: {
    description?: string
    externalDocumentNumber?: string | null
    packageBagNumber?: string | null
    airportReference?: string | null
    receivedAt?: Date
    merchantId?: string
    customerId?: string
    method?: 'AIR' | 'SEA' | 'LAND'
    goodsTypeId?: string
    parcels?: number
    pieces?: number
    weightKg?: string
    goodsValue?: string
    noGoodsValue?: boolean
    deliveryFee?: string
    additionalFees?: string
    discount?: string
    manualRateOverride?: boolean
    manualRateOverrideReason?: string | null
    shippingRatePerKg?: string
    userId: string
  },
) {
  const policy = await getShipmentEditPolicy(prisma, id)
  if (policy.archived) {
    throw new AppError('SHIPMENT_ARCHIVED', 'Restore this shipment before editing.', 409)
  }

  const existing = await prisma.shipment.findUniqueOrThrow({
    where: { id },
    include: { customer: true },
  })

  const assertField = (field: ShipmentEditableField) => {
    if (!policy.editableFields.includes(field)) {
      throw new AppError(
        'SHIPMENT_FIELD_LOCKED',
        `Cannot change ${field} because this shipment is linked to later operational or financial records.`,
        409,
        { field },
      )
    }
  }

  if (input.description !== undefined) assertField('description')
  if (input.externalDocumentNumber !== undefined) assertField('externalDocumentNumber')
  if (input.packageBagNumber !== undefined) assertField('packageBagNumber')
  if (input.airportReference !== undefined) assertField('airportReference')
  if (input.receivedAt !== undefined) assertField('receivedAt')
  if (input.merchantId !== undefined) assertField('merchantId')
  if (input.customerId !== undefined) assertField('customerId')
  if (input.method !== undefined) assertField('method')
  if (input.goodsTypeId !== undefined) assertField('goodsTypeId')
  if (input.parcels !== undefined) assertField('parcels')
  if (input.pieces !== undefined) assertField('pieces')
  if (input.weightKg !== undefined) assertField('weightKg')
  if (input.goodsValue !== undefined || input.noGoodsValue !== undefined) assertField('goodsValue')
  if (input.deliveryFee !== undefined) assertField('deliveryFee')
  if (input.additionalFees !== undefined) assertField('additionalFees')
  if (input.discount !== undefined) assertField('discount')
  if (input.manualRateOverride !== undefined) assertField('manualRateOverride')
  if (input.manualRateOverrideReason !== undefined) assertField('manualRateOverrideReason')
  if (input.shippingRatePerKg !== undefined) assertField('shippingRatePerKg')

  const method = input.method ?? existing.method
  const w = input.weightKg !== undefined ? weight(parseWeightInput(input.weightKg)) : weight(existing.weightKg.toString())
  const parcels = input.parcels ?? existing.parcels
  const pieces = input.pieces ?? existing.pieces
  const noGoodsValue = input.noGoodsValue ?? (input.goodsValue !== undefined ? false : existing.noGoodsValue)
  const goodsValue =
    input.goodsValue !== undefined || input.noGoodsValue !== undefined
      ? money(resolveGoodsValue({ value: input.goodsValue ?? (noGoodsValue ? '' : existing.goodsValue.toString()), noGoodsValue }))
      : money(existing.goodsValue.toString())

  let shippingRatePerKg = existing.shippingRatePerKg.toString()
  let shippingRateSource = existing.shippingRateSource

  const repricing =
    input.weightKg !== undefined ||
    input.manualRateOverride !== undefined ||
    input.shippingRatePerKg !== undefined ||
    input.deliveryFee !== undefined ||
    input.additionalFees !== undefined ||
    input.discount !== undefined ||
    input.method !== undefined

  if (repricing && policy.editableFields.includes('shippingRatePerKg')) {
    const customer = input.customerId
      ? await prisma.customer.findUniqueOrThrow({ where: { id: input.customerId } })
      : existing.customer
    const effectiveGoodsTypeId = input.goodsTypeId ?? existing.goodsTypeId ?? null
    const effectiveCustomerId = input.customerId ?? existing.customerId
    // Sequential awaits avoid Prisma 6 batching behaviour that sends enum parameters
    // as the generic text type and breaks PostgreSQL operator resolution.
    const defaultRatePerKg = await resolveDefaultRateFromDb(prisma, { method, currencyId: existing.shippingCurrencyId, goodsTypeId: effectiveGoodsTypeId })
    const customerExceptionRatePerKg = effectiveGoodsTypeId
      ? await resolveCustomerExceptionRate(prisma, { customerId: effectiveCustomerId, goodsTypeId: effectiveGoodsTypeId, method })
      : null
    const resolved = resolveShippingRatePerKg({
      customer,
      method,
      defaultRatePerKg,
      manualOverride: input.manualRateOverride ?? existing.manualRateOverride,
      explicitRatePerKg: input.shippingRatePerKg,
      customerExceptionRatePerKg,
    })
    shippingRatePerKg = resolved.ratePerKg
    shippingRateSource = resolved.source
  }

  const deliveryFee = input.deliveryFee !== undefined ? money(input.deliveryFee) : money(existing.deliveryFee.toString())
  const additionalFees =
    input.additionalFees !== undefined ? money(input.additionalFees) : money(existing.additionalFees.toString())
  const discount = input.discount !== undefined ? money(input.discount) : money(existing.discount.toString())

  const calculated = calculateShippingCharge({
    weightKg: w,
    ratePerKg: money(shippingRatePerKg),
    deliveryFee,
    additionalFees,
    discount,
  })
  const base = money(w.mul(shippingRatePerKg))
  if (calculated.lt(0)) throw new AppError('CHARGE_NEGATIVE', 'The discount is larger than the shipping charge and fees, so the charge would be negative. Lower the discount.', 422)

  const customerId = input.customerId ?? existing.customerId
  let customerNameSnapshot = existing.customerNameSnapshot
  let customerCodeSnapshot = existing.customerCodeSnapshot
  if (input.customerId && input.customerId !== existing.customerId) {
    const customer = await prisma.customer.findUniqueOrThrow({ where: { id: input.customerId } })
    customerNameSnapshot = customer.name
    customerCodeSnapshot = customer.code
  }

  const updated = await prisma.shipment.update({
    where: { id },
    data: {
      description: input.description ?? existing.description,
      externalDocumentNumber:
        input.externalDocumentNumber !== undefined ? input.externalDocumentNumber : existing.externalDocumentNumber,
      packageBagNumber:
        input.packageBagNumber !== undefined ? input.packageBagNumber : existing.packageBagNumber,
      airportReference: input.airportReference !== undefined ? input.airportReference : existing.airportReference,
      receivedAt: input.receivedAt ?? existing.receivedAt,
      merchantId: input.merchantId ?? existing.merchantId,
      customerId,
      method,
      goodsTypeId: input.goodsTypeId ?? existing.goodsTypeId,
      parcels,
      pieces,
      weightKg: w.toString(),
      goodsValue: goodsValue.toString(),
      noGoodsValue,
      deliveryFee: deliveryFee.toString(),
      additionalFees: additionalFees.toString(),
      discount: discount.toString(),
      manualRateOverride: input.manualRateOverride ?? existing.manualRateOverride,
      manualRateOverrideReason:
        input.manualRateOverrideReason !== undefined
          ? input.manualRateOverrideReason
          : existing.manualRateOverrideReason,
      shippingRatePerKg: shippingRatePerKg,
      shippingRateSource,
      baseShippingCharge: base.toString(),
      finalShippingCharge: calculated.toString(),
      calculatedShippingCharge: calculated.toString(),
      customerNameSnapshot,
      customerCodeSnapshot,
    },
  })

  await writeAudit(prisma, {
    userId: input.userId,
    action: 'UPDATE',
    entityType: 'Shipment',
    entityId: id,
    beforeJson: existing,
    afterJson: updated,
  })

  return getShipmentDetail(prisma, id)
}

export async function confirmShipment(prisma: PrismaClient, id: string, userId: string) {
  const shipment = await loadShipmentContext(prisma, id)
  if (shipment.archivedAt) {
    throw new AppError('SHIPMENT_ARCHIVED', 'Cannot confirm an archived shipment.', 409)
  }
  if (shipment.status !== 'DRAFT') {
    throw new AppError('SHIPMENT_NOT_DRAFT', 'Only draft shipments can be confirmed.', 409)
  }

  const updated = await prisma.shipment.update({
    where: { id },
    data: { status: 'WAITING_FOR_LOAD' },
  })

  await writeAudit(prisma, {
    userId,
    action: 'UPDATE',
    entityType: 'Shipment',
    entityId: id,
    beforeJson: { status: shipment.status },
    afterJson: { status: updated.status },
  })

  return getShipmentDetail(prisma, id)
}

export async function archiveShipment(prisma: PrismaClient, id: string, userId: string) {
  const shipment = await loadShipmentContext(prisma, id)
  if (shipment.archivedAt) {
    throw new AppError('SHIPMENT_ALREADY_ARCHIVED', 'Shipment is already archived.', 409)
  }
  if (shipment.loadId && shipment.load && !['CLOSED', 'ARRIVED', 'UNLOADING', 'READY_FOR_DELIVERY'].includes(shipment.load.status)) {
    throw new AppError(
      'SHIPMENT_ARCHIVE_BLOCKED',
      'Remove this shipment from its active load before archiving, or wait until the load is closed.',
      409,
    )
  }

  const updated = await prisma.shipment.update({
    where: { id },
    data: { archivedAt: new Date() },
  })

  await writeAudit(prisma, {
    userId,
    action: 'UPDATE',
    entityType: 'Shipment',
    entityId: id,
    beforeJson: { archivedAt: null },
    afterJson: { archivedAt: updated.archivedAt },
  })

  return getShipmentDetail(prisma, id)
}

export async function restoreShipment(prisma: PrismaClient, id: string, userId: string) {
  const shipment = await loadShipmentContext(prisma, id)
  if (!shipment.archivedAt) {
    throw new AppError('SHIPMENT_NOT_ARCHIVED', 'Shipment is not archived.', 409)
  }

  const updated = await prisma.shipment.update({
    where: { id },
    data: { archivedAt: null },
  })

  await writeAudit(prisma, {
    userId,
    action: 'UPDATE',
    entityType: 'Shipment',
    entityId: id,
    beforeJson: { archivedAt: shipment.archivedAt },
    afterJson: { archivedAt: null },
  })

  return getShipmentDetail(prisma, id)
}

export async function deleteShipmentSafe(prisma: PrismaClient, id: string, userId: string) {
  const eligibility = await getShipmentDeleteEligibility(prisma, id)
  if (!eligibility.canHardDelete) {
    throw new AppError(
      'SHIPMENT_DELETE_BLOCKED',
      `Cannot delete this shipment: ${eligibility.blockers.join(', ')}. Archive instead.`,
      409,
      { blockers: eligibility.blockers },
    )
  }

  const shipment = await loadShipmentContext(prisma, id)

  await prisma.$transaction(async (tx) => {
    if (shipment.receivingId) {
      await tx.receiving.update({
        where: { id: shipment.receivingId },
        data: { status: 'WAITING_FOR_SHIPMENT' },
      })
    }
    await tx.shipment.delete({ where: { id } })
  })

  await writeAudit(prisma, {
    userId,
    action: 'DELETE',
    entityType: 'Shipment',
    entityId: id,
    beforeJson: shipment,
  })
}

/**
 * Weight correction (3 Dec 2026): the actual weight differs from what was recorded. Allowed until the load arrives —
 * also on a loaded shipment — with a written reason, and re-prices the shipping at the shipment's own rate and fees.
 * Refused once the shipping charge is posted (arrival), a delivery or collection exists, or the shipment is on a live
 * invoice: from then on the difference is a credit note (lower) or an additional fee (higher) from Finance.
 */
export async function correctShipmentWeight(prisma: PrismaClient, id: string, input: { weightKg: string; reason: string; userId: string }) {
  const reason = input.reason?.trim() ?? ''
  if (reason.length < 3) throw new AppError('REASON_REQUIRED', 'Write why the weight is corrected (at least 3 characters).', 422)
  const w = weight(parseWeightInput(input.weightKg))
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM shipments WHERE id = ${id}::uuid FOR UPDATE`
    const s = await tx.shipment.findUnique({ where: { id }, include: { load: true, delivery: true, _count: { select: { collections: true } } } })
    if (!s) throw new AppError('SHIPMENT_NOT_FOUND', 'Shipment not found.', 404)
    if (s.archivedAt) throw new AppError('SHIPMENT_ARCHIVED', 'This shipment is archived.', 409)
    const posted = await tx.ledgerEntry.count({ where: { referenceType: 'SHIPMENT', referenceId: id } })
    if (s.load?.arrivalProcessedAt || posted > 0 || s.delivery || s._count.collections > 0) {
      throw new AppError('WEIGHT_LOCKED', 'The shipping charge is already posted (the load arrived). Correct the difference with a credit note or an additional fee in Finance.', 409)
    }
    const invoiced = await tx.invoice.findFirst({ where: { shipmentIds: { has: id }, void: null }, select: { invoiceNumber: true } })
    if (invoiced) throw new AppError('WEIGHT_INVOICED', `This shipment is on invoice ${invoiced.invoiceNumber}. Void the invoice first, or correct the difference in Finance.`, 409)
    if (w.equals(s.weightKg.toString())) throw new AppError('VALIDATION_ERROR', 'The weight is unchanged.', 400)
    const rate = money(s.shippingRatePerKg.toString())
    const calculated = calculateShippingCharge({ weightKg: w, ratePerKg: rate, deliveryFee: money(s.deliveryFee.toString()), additionalFees: money(s.additionalFees.toString()), discount: money(s.discount.toString()) })
    if (calculated.lt(0)) throw new AppError('CHARGE_NEGATIVE', 'With this weight the discount is larger than the charge. Ask Finance to change the discount.', 422)
    const updated = await tx.shipment.update({
      where: { id },
      data: { weightKg: w.toString(), baseShippingCharge: money(w.mul(rate)).toString(), calculatedShippingCharge: calculated.toString(), finalShippingCharge: calculated.toString() },
    })
    await writeAudit(tx, {
      userId: input.userId, action: 'UPDATE', entityType: 'Shipment', entityId: id,
      beforeJson: { weightKg: s.weightKg, finalShippingCharge: s.finalShippingCharge },
      afterJson: { weightKg: updated.weightKg, finalShippingCharge: updated.finalShippingCharge, weightCorrection: true, reason },
    })
    return updated
  })
}
