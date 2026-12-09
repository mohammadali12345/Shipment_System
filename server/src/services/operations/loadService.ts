import type { Prisma, PrismaClient } from '@prisma/client'

import { nextNumber } from '../numberSequence.js'

import { AppError } from '../../utils/errors.js'

import { writeAudit } from '../../middleware/auth.js'

import {
  assertLoadTransition,
  LOAD_SYNCED_SHIPMENT_STATUSES,
  shipmentStatusForLoad,
} from '../workflow/statusTransitions.js'

import { money } from '../../utils/decimal.js'

import { createLedgerEntry, ensureCustomerAccount } from '../finance/ledger.js'
import { financialTransaction, lockRow } from '../finance/concurrency.js'
import { refreshDeliveryPaymentStatuses } from '../customer/paymentStatusRefresh.js'



export async function processLoadArrival(

  prisma: PrismaClient,

  loadId: string,

  userId: string,

  clientMutationId?: string,

) {

  const result = await financialTransaction(prisma, async (tx) => {
    await lockRow(tx, 'loads', loadId)


    const load = await tx.load.findUnique({

      where: { id: loadId },

      include: {

        shipments: {

          include: { customer: { include: { area: true } }, delivery: true },

        },

      },

    })

    if (!load) throw new AppError('LOAD_NOT_FOUND', 'Load not found.', 404)



    if (load.arrivalProcessedAt) {

      const deliveries = await tx.delivery.findMany({ where: { loadId: load.id } })

      return { load, deliveries, created: [] as typeof deliveries, idempotent: true }

    }



    if (load.status !== 'ARRIVED' && load.status !== 'ON_THE_WAY') {

      throw new AppError('LOAD_NOT_ARRIVED', 'Load must be ON_THE_WAY or ARRIVED to process arrival.', 422)

    }

    if (load.shipments.length === 0) {
      throw new AppError('LOAD_EMPTY', 'This load has no shipments yet. Add shipments to it before it arrives.', 422)
    }



    if (load.status === 'ON_THE_WAY') {

      assertLoadTransition(load.status, 'ARRIVED')

    }



    const now = new Date()

    const updatedLoad = await tx.load.update({

      where: { id: load.id },

      data: {

        status: 'ARRIVED',

        actualArrivalDate: load.actualArrivalDate ?? now,

        arrivalProcessedAt: now,

        clientMutationId: clientMutationId ?? load.clientMutationId,

      },

    })



    const createdDeliveries = []
    // One customer often has several shipments on a load: look the account up once.
    const accounts = new Map<string, Awaited<ReturnType<typeof ensureCustomerAccount>>>()



    for (const shipment of load.shipments) {

      await tx.shipment.update({

        where: { id: shipment.id },

        data: { status: 'READY_FOR_DELIVERY' },

      })



      if (shipment.delivery) continue



      const deliveryNumber = await nextNumber(tx, 'delivery', 'DEL-', 4)

      const delivery = await tx.delivery.create({

        data: {

          deliveryNumber,

          shipmentId: shipment.id,

          customerId: shipment.customerId,

          loadId: load.id,

          areaId: shipment.customer.areaId,

          deliveryAddressSnapshot: shipment.customer.address,

          customerPhoneSnapshot: shipment.customer.phone,

          amountDue: shipment.finalShippingCharge,

          amountCollected: '0',

          currencyId: shipment.shippingCurrencyId,

          deliveryStatus: 'READY',

          paymentStatus: 'UNPAID',

          // A driver planned before arrival stays planned only: it is not assigned and nothing starts.

          plannedDriverId: shipment.plannedDriverId,

          plannedDeliveryDate: shipment.plannedDeliveryDate,

          clientMutationId: clientMutationId ? `${clientMutationId}:${shipment.id}` : undefined,

        },

      })

      createdDeliveries.push(delivery)



      const accountKey = `${shipment.customerId}:${shipment.shippingCurrencyId}`
      const account = accounts.get(accountKey) ?? await ensureCustomerAccount(tx, shipment.customerId, shipment.shippingCurrencyId)
      accounts.set(accountKey, account)

      const chargeAmount = money(shipment.finalShippingCharge.toString())

      if (chargeAmount.gt(0)) {

        await createLedgerEntry(tx, {

          accountId: account.id,

          type: 'SHIPPING_CHARGE',

          referenceType: 'SHIPMENT',

          referenceId: shipment.id,

          description: `Shipping charge ${shipment.shipmentNumber}`,

          debit: chargeAmount,

          credit: 0,

          currencyId: shipment.shippingCurrencyId,

          occurredAt: now,

          createdById: userId,

        })

      }

    }



    await writeAudit(tx, {

      userId,

      action: 'STATUS_CHANGE',

      entityType: 'Load',

      entityId: load.id,

      beforeJson: { status: load.status, arrivalProcessedAt: load.arrivalProcessedAt },

      afterJson: { status: updatedLoad.status, arrivalProcessedAt: updatedLoad.arrivalProcessedAt, deliveriesCreated: createdDeliveries.length },

    })



    return { load: updatedLoad, deliveries: createdDeliveries, created: createdDeliveries, idempotent: false }

  }, undefined, { timeoutMs: 180_000 })
  // New deliveries may be paid at once by office payments or deposits already on the customers' accounts. This only
  // refreshes the stored payment status (always recomputed from the ledger), so it runs after the check-in is saved:
  // inside the transaction it made a large load run past the time limit and the whole arrival failed.
  if (result.created.length) {
    await refreshDeliveryPaymentStatuses(prisma, [...new Set(result.created.map((dl) => dl.customerId))])
  }
  return result

}



export async function updateLoadStatus(

  prisma: PrismaClient,

  loadId: string,

  newStatus: import('@prisma/client').LoadStatus,

  userId: string,

) {

  return financialTransaction(prisma, async (tx) => {
    await lockRow(tx, 'loads', loadId)


    const load = await tx.load.findUnique({ where: { id: loadId }, include: { shipments: true } })

    if (!load) throw new AppError('LOAD_NOT_FOUND', 'Load not found.', 404)

    if (load.status === 'CLOSED') throw new AppError('LOAD_CLOSED', 'Closed loads cannot be updated.', 409)



    assertLoadTransition(load.status, newStatus)

    if (newStatus === 'UNLOADING' && !load.arrivalProcessedAt) {
      throw new AppError('ARRIVAL_NOT_CHECKED_IN', 'Check this load in on the Arrival page before unloading starts.', 422)
    }

    // P0-1: a load can be closed only after check-in, and only once every shipment on it has its delivery (check-in
    // creates the deliveries and shipping charges; closing first would strand them, since check-in refuses a closed load).
    if (newStatus === 'CLOSED') {
      if (!load.arrivalProcessedAt) {
        throw new AppError('ARRIVAL_NOT_CHECKED_IN', 'Check this load in on the Arrival page before closing it.', 422)
      }
      const shipmentIds = load.shipments.map((s) => s.id)
      const withDelivery = shipmentIds.length
        ? await tx.delivery.count({ where: { shipmentId: { in: shipmentIds } } })
        : 0
      if (withDelivery < shipmentIds.length) {
        throw new AppError('LOAD_PROCESSING_INCOMPLETE', 'Some shipments on this load have no delivery yet. Finish the arrival processing before closing it.', 422)
      }
    }

    if ((newStatus === 'ON_THE_WAY' || newStatus === 'ARRIVED') && load.shipments.length === 0) {
      throw new AppError('LOAD_EMPTY', 'This load has no shipments yet. Add shipments to it before it leaves or arrives.', 422)
    }

    const updated = await tx.load.update({
      where: { id: loadId },
      data: {
        status: newStatus,
        closedAt: newStatus === 'CLOSED' ? new Date() : load.closedAt,
        ...(newStatus === 'UNLOADING' ? { unloadingStartedAt: new Date() } : {}),
        ...(newStatus === 'READY_FOR_DELIVERY' ? { readyForDeliveryAt: new Date() } : {}),
      },
    })

    const shipmentStatus = shipmentStatusForLoad(newStatus)

    if (shipmentStatus) {

      await tx.shipment.updateMany({

        where: { loadId, status: { in: LOAD_SYNCED_SHIPMENT_STATUSES } },

        data: { status: shipmentStatus },

      })

    }



    await writeAudit(tx, {

      userId,

      action: 'STATUS_CHANGE',

      entityType: 'Load',

      entityId: loadId,

      beforeJson: { status: load.status },

      afterJson: { status: newStatus },

    })



    return updated

  })

}



export type UpdateLoadMetadataInput = {

  origin?: string | null

  destination?: string | null

  airportPortId?: string | null

  departureDate?: Date | null

  estimatedArrivalDate?: Date | null

  actualArrivalDate?: Date | null

  capacityKg?: string | null

  notes?: string | null

}



export async function updateLoadMetadata(

  prisma: PrismaClient,

  loadId: string,

  input: UpdateLoadMetadataInput,

  userId: string,

) {

  return prisma.$transaction(async (tx) => {

    const load = await tx.load.findUnique({ where: { id: loadId } })

    if (!load) throw new AppError('LOAD_NOT_FOUND', 'Load not found.', 404)



    if (load.status === 'CLOSED') {

      throw new AppError('LOAD_CLOSED', 'Closed loads cannot be edited.', 409)

    }

    if (load.arrivalProcessedAt) {

      throw new AppError('LOAD_LOCKED', 'Load cannot be edited after arrival processing.', 409)

    }



    const data: Prisma.LoadUpdateInput = {}



    if (load.status === 'PREPARING' || load.status === 'LOADING') {

      if (input.origin !== undefined) data.origin = input.origin

      if (input.destination !== undefined) data.destination = input.destination

      if (input.airportPortId !== undefined) {

        data.airportPort = input.airportPortId

          ? { connect: { id: input.airportPortId } }

          : { disconnect: true }

      }

      if (input.departureDate !== undefined) data.departureDate = input.departureDate

      if (input.estimatedArrivalDate !== undefined) data.estimatedArrivalDate = input.estimatedArrivalDate

      if (input.capacityKg !== undefined) {

        data.capacityKg = input.capacityKg === null ? null : money(input.capacityKg).toString()

      }

      if (input.notes !== undefined) data.notes = input.notes

    } else if (['ON_THE_WAY', 'ARRIVED', 'UNLOADING', 'READY_FOR_DELIVERY'].includes(load.status)) {

      if (input.notes !== undefined) data.notes = input.notes

      const restrictedKeys = ['origin', 'destination', 'airportPortId', 'departureDate', 'estimatedArrivalDate', 'actualArrivalDate', 'capacityKg'] as const

      for (const key of restrictedKeys) {

        if (input[key] !== undefined) {

          throw new AppError(

            'LOAD_EDIT_FORBIDDEN',

            `Field "${key}" cannot be edited while load status is ${load.status}.`,

            422,

          )

        }

      }

    } else {

      throw new AppError('LOAD_EDIT_FORBIDDEN', `Load status ${load.status} does not allow edits.`, 422)

    }



    if (Object.keys(data).length === 0) {

      throw new AppError('VALIDATION_ERROR', 'No editable fields provided.', 400)

    }



    const updated = await tx.load.update({ where: { id: loadId }, data })



    await writeAudit(prisma, {

      userId,

      action: 'UPDATE',

      entityType: 'Load',

      entityId: loadId,

      beforeJson: {

        origin: load.origin,

        destination: load.destination,

        airportPortId: load.airportPortId,

        departureDate: load.departureDate,

        estimatedArrivalDate: load.estimatedArrivalDate,

        capacityKg: load.capacityKg?.toString(),

        notes: load.notes,

        status: load.status,

      },

      afterJson: {

        origin: updated.origin,

        destination: updated.destination,

        airportPortId: updated.airportPortId,

        departureDate: updated.departureDate,

        estimatedArrivalDate: updated.estimatedArrivalDate,

        capacityKg: updated.capacityKg?.toString(),

        notes: updated.notes,

        status: updated.status,

      },

    })



    return updated

  })

}

/** A load can be deleted only while nothing depends on it. Otherwise its history is kept. */
export async function getLoadDeleteEligibility(prisma: PrismaClient, id: string) {
  const load = await prisma.load.findUnique({
    where: { id },
    include: { _count: { select: { shipments: true, expenses: true, deliveries: true } } },
  })
  if (!load) throw new AppError('LOAD_NOT_FOUND', 'Load not found.', 404)
  const blockers: string[] = []
  if (load._count.shipments) blockers.push(`${load._count.shipments} shipment${load._count.shipments === 1 ? '' : 's'}`)
  if (load._count.deliveries) blockers.push(`${load._count.deliveries} deliver${load._count.deliveries === 1 ? 'y' : 'ies'}`)
  if (load._count.expenses) blockers.push(`${load._count.expenses} expense${load._count.expenses === 1 ? '' : 's'}`)
  if (load.arrivalProcessedAt) blockers.push('a completed arrival')
  return { canHardDelete: blockers.length === 0, blockers, suggestArchive: false }
}

export async function deleteLoadSafe(prisma: PrismaClient, id: string, userId: string) {
  const eligibility = await getLoadDeleteEligibility(prisma, id)
  if (!eligibility.canHardDelete) {
    throw new AppError(
      'LOAD_DELETE_BLOCKED',
      `Cannot delete this load because it has ${eligibility.blockers.join(', ')}. Remove them first, or keep the load as a record.`,
      409,
      { blockers: eligibility.blockers },
    )
  }
  const load = await prisma.load.findUniqueOrThrow({ where: { id } })
  await prisma.load.delete({ where: { id } })
  await writeAudit(prisma, { userId, action: 'DELETE', entityType: 'Load', entityId: id, beforeJson: load })
}
