import { goodsPortionAllowed } from './collectionPlan.js'
import { guardCashboxDate } from './cashboxDayService.js'
import type { LedgerEntry, Prisma, PrismaClient } from '@prisma/client'
import { Decimal, computePaymentStatus, d, money } from '../../utils/decimal.js'
import { AppError } from '../../utils/errors.js'
import { nextNumber, nextNumbers } from '../numberSequence.js'
import { writeAudit } from '../../middleware/auth.js'
import { assertInternalCashboxAccount } from './cashbox.js'
import { financialTransaction, lockRow } from './concurrency.js'
import { allocateCustomerCredit } from '../customer/customerCredit.js'
import { refreshDeliveryPaymentStatuses } from '../customer/paymentStatusRefresh.js'

export async function getAccountBalance(
  prisma: PrismaClient | Prisma.TransactionClient,
  accountId: string,
): Promise<{ debit: Decimal; credit: Decimal; balance: Decimal }> {
  const agg = await prisma.ledgerEntry.aggregate({
    where: { accountId },
    _sum: { debit: true, credit: true },
  })
  const debit = d(agg._sum.debit?.toString() ?? '0')
  const credit = d(agg._sum.credit?.toString() ?? '0')
  return { debit, credit, balance: money(debit.minus(credit)) }
}

export interface LedgerEntryInput {
  /** Set when another entry of the same batch refers to this one. */
  id?: string
  accountId: string
  type: import('@prisma/client').LedgerEntryType
  referenceType: import('@prisma/client').LedgerReferenceType
  referenceId?: string
  description: string
  debit: Decimal | number | string
  credit: Decimal | number | string
  currencyId: string
  occurredAt: Date
  createdById: string
  clientMutationId?: string
  appliesTo?: import('@prisma/client').LedgerAppliesTo
}

export async function createLedgerEntry(tx: Prisma.TransactionClient, input: LedgerEntryInput): Promise<LedgerEntry> {
  return (await createLedgerEntries(tx, [input]))[0]
}

/**
 * Posts the entries of one event together, numbered in the order given. Same rules for each entry as posting them one by
 * one, but the lookups, the numbers and the inserts are each one round trip (the hosted database is far from the server).
 */
export async function createLedgerEntries(tx: Prisma.TransactionClient, inputs: LedgerEntryInput[]): Promise<LedgerEntry[]> {
  const keys = inputs.flatMap((x) => (x.clientMutationId ? [x.clientMutationId] : []))
  const done = new Map(keys.length ? (await tx.ledgerEntry.findMany({ where: { clientMutationId: { in: keys } } })).map((e) => [e.clientMutationId, e]) : [])
  const existing = (x: LedgerEntryInput) => (x.clientMutationId ? done.get(x.clientMutationId) : undefined)
  const fresh = inputs.filter((x) => !existing(x))
  if (!fresh.length) return inputs.map((x) => existing(x)!)

  const types = new Map((await tx.account.findMany({ where: { id: { in: fresh.map((x) => x.accountId) } }, select: { id: true, type: true } })).map((a) => [a.id, a.type]))
  // Closed cashbox days (owner decisions C3a/C4a): a cashbox entry dated in a closed day is posted now, as a late entry.
  const guards: Array<Awaited<ReturnType<typeof guardCashboxDate>>> = []
  for (const x of fresh) guards.push(await guardCashboxDate(tx, x.accountId, x.occurredAt, types.get(x.accountId)))
  const numbers = await nextNumbers(tx, 'ledger', 'LED-', 5, fresh.length)
  const now = Date.now()
  const created = new Map((await tx.ledgerEntry.createManyAndReturn({
    data: fresh.map((x, i) => ({
      id: x.id,
      accountId: x.accountId,
      entryNumber: numbers[i],
      type: x.type,
      referenceType: x.referenceType,
      referenceId: x.referenceId,
      description: guards[i].lateFor ? `${x.description} (late entry for ${guards[i].lateFor})` : x.description,
      debit: money(x.debit).toString(),
      credit: money(x.credit).toString(),
      currencyId: x.currencyId,
      occurredAt: guards[i].occurredAt,
      appliesTo: x.appliesTo,
      createdById: x.createdById,
      clientMutationId: x.clientMutationId,
      // Statements list entries of the same moment by creation time: keep the order given.
      createdAt: new Date(now + i),
    })),
  })).map((e) => [e.entryNumber, e]))
  return inputs.map((x) => existing(x) ?? created.get(numbers[fresh.indexOf(x)])!)
}

export async function ensureCustomerAccount(
  tx: Prisma.TransactionClient,
  customerId: string,
  currencyId: string,
) {
  const existing = await tx.account.findUnique({ where: { customerId } })
  if (existing) {
    if (existing.currencyId !== currencyId) {
      throw new AppError('ACCOUNT_CURRENCY_MISMATCH', 'Customer account currency mismatch.', 409)
    }
    return existing
  }
  return tx.account.create({
    data: { type: 'CUSTOMER', customerId, currencyId },
  })
}

/**
 * Acceptance audit D7: a customer has one account in one currency, so a shipment priced in another currency could never
 * be charged — its load check-in would fail for every shipment on that load. Refuse such a shipment when it is created.
 */
export async function assertCustomerCanBeChargedIn(
  tx: Prisma.TransactionClient,
  customerId: string,
  currencyId: string,
  excludeShipmentId?: string,
) {
  const account = await tx.account.findUnique({ where: { customerId }, include: { currency: true } })
  if (account && account.currencyId !== currencyId) {
    throw new AppError(
      'SHIPPING_CURRENCY_NOT_SUPPORTED',
      `This customer's account is in ${account.currency.code}. Price the shipment in ${account.currency.code}.`,
      422,
    )
  }
  // A new customer has no account yet: their first check-in opens it in the currency of the first shipment. A second
  // waiting shipment in another currency would then fail the whole load's check-in (finance review 8 Dec 2026).
  if (!account) {
    const other = await tx.shipment.findFirst({
      where: { customerId, archivedAt: null, delivery: { is: null }, shippingCurrencyId: { not: currencyId }, ...(excludeShipmentId ? { id: { not: excludeShipmentId } } : {}) },
      select: { shippingCurrency: { select: { code: true } } },
    })
    if (other) {
      throw new AppError(
        'SHIPPING_CURRENCY_NOT_SUPPORTED',
        `This customer already has a shipment priced in ${other.shippingCurrency.code}. A customer's account has one currency: price the shipment in ${other.shippingCurrency.code}.`,
        422,
      )
    }
  }
}

export async function ensureMerchantAccount(
  tx: Prisma.TransactionClient,
  merchantId: string,
  currencyId: string,
) {
  const existing = await tx.account.findUnique({ where: { merchantId } })
  if (existing) return existing
  return tx.account.create({
    data: { type: 'MERCHANT', merchantId, currencyId },
  })
}

export async function ensureEmployeeAccount(
  tx: Prisma.TransactionClient,
  employeeId: string,
  currencyId: string,
) {
  const existing = await tx.account.findUnique({ where: { employeeId } })
  if (existing) return existing
  return tx.account.create({
    data: { type: 'EMPLOYEE', employeeId, currencyId },
  })
}

export async function ensureDriverAccount(
  tx: Prisma.TransactionClient,
  driverId: string,
  currencyId: string,
  purpose: import('@prisma/client').AccountPurpose = 'MAIN',
) {
  const existing = await tx.account.findUnique({ where: { driverId_purpose: { driverId, purpose } } })
  if (existing) {
    if (existing.currencyId !== currencyId) {
      throw new AppError('ACCOUNT_CURRENCY_MISMATCH', 'Driver account currency mismatch.', 409)
    }
    return existing
  }
  return tx.account.create({
    data: { type: 'DRIVER', driverId, currencyId, purpose },
  })
}

export async function recordCollection(
  prisma: PrismaClient,
  input: {
    deliveryId: string
    amount: string | number
    paymentMethod: string
    reference?: string
    notes?: string
    createdById: string
    clientMutationId?: string
    actingDriverId?: string | null
    cashboxAccountId?: string
    /**
     * Owner decision 25 Nov 2026: money beyond what is left at the door (nothing left on a delivery already paid at the
     * door, at the office or by deposit) is refused unless the person confirms the customer really wants to leave it
     * on account as an advance. This stops accidental double collection.
     */
    confirmAdvance?: boolean
  },
) {
  return financialTransaction(prisma, async (tx) => {
    if (input.clientMutationId) {
      const existing = await tx.collection.findUnique({ where: { clientMutationId: input.clientMutationId } })
      if (existing) return existing
    }

    // Lock the delivery first, then read it: a second collection waits here and sees what the first one took.
    await lockRow(tx, 'deliveries', input.deliveryId)

    const delivery = await tx.delivery.findUnique({
      where: { id: input.deliveryId },
    })
    if (!delivery) throw new AppError('DELIVERY_NOT_FOUND', 'Delivery not found.', 404)

    if (input.actingDriverId && delivery.driverId !== input.actingDriverId) {
      throw new AppError('DELIVERY_DRIVER_MISMATCH', 'You can only record collections for your assigned deliveries.', 403)
    }
    if (delivery.deliveryStatus === 'CANCELLED' || delivery.deliveryStatus === 'RETURNED') {
      throw new AppError('DELIVERY_NOT_COLLECTABLE', 'This delivery was cancelled or returned, so nothing can be collected on it. Re-open it first, or record a payment on the customer account.', 422)
    }

    // Where the money goes:
    //  - a driver recording a collection is holding company cash until a hand over (no cashbox);
    //  - office staff pick the cashbox that received it;
    //  - office staff recording what an assigned driver collected may leave the cashbox empty,
    //    which also leaves the money with the driver.
    const driverHolds = Boolean(input.actingDriverId) || (!input.cashboxAccountId && Boolean(delivery.driverId))
    if (!driverHolds && !input.cashboxAccountId) {
      throw new AppError('CASHBOX_REQUIRED', 'Select the cashbox that receives this payment.', 422)
    }
    const useCashbox = !driverHolds
    if (useCashbox) {
      await assertInternalCashboxAccount(tx, input.cashboxAccountId!, delivery.currencyId, 'CUSTOMER_PAYS')
    }

    const amount = money(input.amount)
    if (amount.lte(0)) throw new AppError('INVALID_AMOUNT', 'Amount must be greater than zero.', 400)

    const due = d(delivery.amountDue.toString())
    const collected = d(delivery.amountCollected.toString())
    // P0-2: shipping already paid at the office is not collected again. What is left at the door is the delivery's
    // remaining amount minus its share of the customer's office payments (worked out from the ledger, see
    // officeShippingCredit.ts). The account is locked so two collections for one customer cannot both use it.
    const customerAccountForLock = await tx.account.findFirst({ where: { type: 'CUSTOMER', customerId: delivery.customerId, currencyId: delivery.currencyId } })
    if (customerAccountForLock) await lockRow(tx, 'accounts', customerAccountForLock.id)
    // Deposits / customer credit (owner decision 25 Nov 2026, customerCredit.ts) are not collected again either.
    const credit = await allocateCustomerCredit(tx, [delivery.customerId])
    const doorCredit = credit.byDelivery.get(delivery.id)
    const officeCredit = money(d(0).plus(doorCredit?.office ?? 0).plus(doorCredit?.deposit ?? 0).plus(doorCredit?.credited ?? 0))
    const remainingOnDelivery = money(due.minus(collected))
    const remaining = money(remainingOnDelivery.minus(officeCredit).lt(0) ? 0 : remainingOnDelivery.minus(officeCredit))
    // Allow overpayment: the amount applied to this delivery is capped at what's left at the door.
    // Any excess is a future-order deposit credited to the customer's account.
    const appliedToDelivery = amount.gt(remaining) ? remaining : amount
    // Collection instruction (3 Dec 2026, collectionPlan.ts): when the office set what the driver collects, the money
    // beyond the shipping also pays this shipment's goods still owed. It is posted as a goods payment, so the approved
    // office-goods rule applies it (goods only, oldest goods first) and it is never counted as shipping.
    const goodsRoom = await goodsPortionAllowed(tx, delivery, credit)
    const afterShipping = money(amount.minus(appliedToDelivery))
    const goodsPart = afterShipping.gt(goodsRoom) ? goodsRoom : afterShipping
    const futureDeposit = money(afterShipping.minus(goodsPart))
    if (futureDeposit.gt(0) && !input.confirmAdvance) {
      if (remaining.lte(0) && goodsRoom.lte(0)) {
        throw new AppError(
          'DELIVERY_ALREADY_PAID',
          'Nothing is left to collect on this delivery: it is already paid (at the door, at the office or from the customer’s deposit). Do not collect again. If the customer really wants to leave money on account, confirm it as an advance.',
          409,
        )
      }
      throw new AppError(
        'COLLECTION_EXCEEDS_DUE',
        `Only ${money(remaining.plus(goodsRoom)).toFixed(2)} is left to collect. The extra ${futureDeposit.toFixed(2)} is recorded only if you confirm the customer wants to keep it on account as an advance.`,
        422,
      )
    }

    const collectionNumber = await nextNumber(tx, 'collection', 'COL-', 4)
    const collection = await tx.collection.create({
      data: {
        collectionNumber,
        deliveryId: delivery.id,
        shipmentId: delivery.shipmentId,
        customerId: delivery.customerId,
        driverId: delivery.driverId,
        amount: amount.toString(),
        currencyId: delivery.currencyId,
        paymentMethod: input.paymentMethod,
        reference: input.reference,
        notes: input.notes,
        collectedAt: new Date(),
        createdById: input.createdById,
        clientMutationId: input.clientMutationId,
      },
    })

    // Delivery tracking: amountCollected caps at amountDue.
    const newCollected = money(collected.plus(appliedToDelivery))
    const paymentStatus = computePaymentStatus(due, money(newCollected.plus(officeCredit)))

    await tx.delivery.update({
      where: { id: delivery.id },
      data: {
        amountCollected: newCollected.toString(),
        paymentStatus,
      },
    })

    const account = customerAccountForLock ?? await ensureCustomerAccount(tx, delivery.customerId, delivery.currencyId)

    const entries: LedgerEntryInput[] = []
    // Post the delivery-portion as a SHIPPING credit on the customer account.
    if (appliedToDelivery.gt(0)) {
      entries.push({
        accountId: account.id,
        type: 'COLLECTION',
        referenceType: 'COLLECTION',
        referenceId: collection.id,
        description: `Collection ${collectionNumber} — delivery payment`,
        debit: 0,
        credit: appliedToDelivery,
        currencyId: delivery.currencyId,
        occurredAt: collection.collectedAt,
        createdById: input.createdById,
        appliesTo: 'SHIPPING',
      })
    }

    // Goods money collected at the door with the shipping (collection instruction): a goods payment on the account.
    if (goodsPart.gt(0)) {
      entries.push({
        accountId: account.id,
        type: 'PAYMENT',
        referenceType: 'COLLECTION',
        referenceId: collection.id,
        description: `Collection ${collectionNumber} — goods payment at delivery`,
        debit: 0,
        credit: goodsPart,
        currencyId: delivery.currencyId,
        occurredAt: collection.collectedAt,
        createdById: input.createdById,
        appliesTo: 'GOODS',
        clientMutationId: input.clientMutationId ? `${input.clientMutationId}-goods` : undefined,
      })
    }

    // Post the overpayment as an advance credit (future-order deposit).
    if (futureDeposit.gt(0)) {
      entries.push({
        accountId: account.id,
        type: 'ADVANCE',
        referenceType: 'COLLECTION',
        referenceId: collection.id,
        description: `Collection ${collectionNumber} — future-order deposit ($${futureDeposit.toFixed(2)} over delivery due)`,
        debit: 0,
        credit: futureDeposit,
        currencyId: delivery.currencyId,
        occurredAt: collection.collectedAt,
        createdById: input.createdById,
        clientMutationId: input.clientMutationId ? `${input.clientMutationId}-advance` : undefined,
      })
    }

    if (useCashbox) {
      entries.push({
        accountId: input.cashboxAccountId!,
        type: 'COLLECTION',
        referenceType: 'COLLECTION',
        referenceId: collection.id,
        description: `Cash in — ${collectionNumber}`,
        debit: amount,
        credit: 0,
        currencyId: delivery.currencyId,
        occurredAt: collection.collectedAt,
        createdById: input.createdById,
        clientMutationId: input.clientMutationId ? `${input.clientMutationId}-cashbox` : undefined,
      })
    } else if (delivery.driverId) {
      // Customer cash the driver is holding. Not company cash until handed over.
      const driverAccount = await ensureDriverAccount(tx, delivery.driverId, delivery.currencyId)
      entries.push({
        accountId: driverAccount.id,
        type: 'COLLECTION',
        referenceType: 'COLLECTION',
        referenceId: collection.id,
        description: `Cash collected for company — ${collectionNumber}`,
        debit: amount,
        credit: 0,
        currencyId: delivery.currencyId,
        occurredAt: collection.collectedAt,
        createdById: input.createdById,
        clientMutationId: input.clientMutationId ? `${input.clientMutationId}-driver` : undefined,
      })
    }

    await createLedgerEntries(tx, entries)

    await writeAudit(tx, {
      userId: input.createdById,
      action: 'COLLECTION',
      entityType: 'Collection',
      entityId: collection.id,
      afterJson: collection,
    })

    await refreshDeliveryPaymentStatuses(tx, [delivery.customerId])

    return collection
  }, () => (input.clientMutationId ? prisma.collection.findUnique({ where: { clientMutationId: input.clientMutationId } }) : Promise.resolve(null)))
}
