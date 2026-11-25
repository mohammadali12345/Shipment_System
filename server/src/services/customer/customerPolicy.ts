import type {
  CustomerExceptionKind,
  CustomerStatus,
  PaymentRule,
  Prisma,
  PrismaClient,
} from '@prisma/client'
import { writeAudit } from '../../middleware/auth.js'
import { AppError } from '../../utils/errors.js'
import { Decimal, d, money } from '../../utils/decimal.js'
import { doorCreditFor } from './customerCredit.js'

/**
 * Customer rules, enforced in the backend.
 * Decisions are pure (easy to test). `enforceCustomerRule` adds the logged-exception step.
 */
export type PolicyDecision =
  | { allowed: true }
  | {
      allowed: false
      code: 'CUSTOMER_INACTIVE' | 'CUSTOMER_ON_HOLD' | 'CUSTOMER_BLOCKED' | 'CREDIT_LIMIT_EXCEEDED' | 'PAYMENT_REQUIRED_BEFORE_RELEASE'
      message: string
      exceptionKind: CustomerExceptionKind
      /** Archived customers must be made Active again. They cannot be overridden. */
      overridable: boolean
    }

function statusDecision(status: CustomerStatus, kind: CustomerExceptionKind): PolicyDecision {
  switch (status) {
    case 'ACTIVE':
      return { allowed: true }
    case 'ON_HOLD':
      return {
        allowed: false,
        code: 'CUSTOMER_ON_HOLD',
        message: 'This customer is On Hold. A manager must approve this action.',
        exceptionKind: kind,
        overridable: true,
      }
    case 'BLOCKED':
      return {
        allowed: false,
        code: 'CUSTOMER_BLOCKED',
        message: 'This customer is Blocked. A manager must approve this action.',
        exceptionKind: kind,
        overridable: true,
      }
    default:
      return {
        allowed: false,
        code: 'CUSTOMER_INACTIVE',
        message: 'This customer is Inactive. Make the customer Active first.',
        exceptionKind: kind,
        overridable: false,
      }
  }
}

export function decideCreateShipment(input: {
  status: CustomerStatus
  creditLimit: Decimal | null
  /** Unpaid balance already on the customer account (positive = customer owes us). */
  currentBalance: Decimal
  /** Shipping charges of shipments not yet billed (not arrived yet). */
  unbilledCharges: Decimal
  newCharge: Decimal
}): PolicyDecision {
  const byStatus = statusDecision(input.status, 'CREATE_SHIPMENT')
  if (!byStatus.allowed) return byStatus

  if (input.creditLimit != null) {
    const exposure = money(input.currentBalance.plus(input.unbilledCharges).plus(input.newCharge))
    if (exposure.gt(input.creditLimit)) {
      return {
        allowed: false,
        code: 'CREDIT_LIMIT_EXCEEDED',
        message: `This would take the customer to ${exposure.toFixed(2)}, above the credit limit of ${money(input.creditLimit).toFixed(2)}. A manager must approve this.`,
        exceptionKind: 'CREDIT_LIMIT',
        overridable: true,
      }
    }
  }
  return { allowed: true }
}

export function decideReleaseDelivery(input: {
  status: CustomerStatus
  paymentRule: PaymentRule
  amountDue: Decimal
  amountCollected: Decimal
}): PolicyDecision {
  const byStatus = statusDecision(input.status, 'RELEASE_DELIVERY')
  if (!byStatus.allowed) return byStatus

  if (input.paymentRule === 'PAY_BEFORE_RELEASE' && input.amountCollected.lt(input.amountDue)) {
    return {
      allowed: false,
      code: 'PAYMENT_REQUIRED_BEFORE_RELEASE',
      message: 'This customer must pay before the goods are released. Record the payment first, or ask a manager to approve.',
      exceptionKind: 'RELEASE_DELIVERY',
      overridable: true,
    }
  }
  return { allowed: true }
}

export type CustomerOverride = {
  reason?: string
  /** True when the signed-in user holds the `customers:override` permission. */
  canOverride: boolean
}

/**
 * Throws unless the action is allowed, or an authorised user supplied a reason.
 * An approved exception is saved (who, why, for what) and audited.
 */
export async function enforceCustomerRule(
  tx: Prisma.TransactionClient,
  prisma: PrismaClient,
  input: {
    customerId: string
    decision: PolicyDecision
    userId: string
    referenceId?: string
    override?: CustomerOverride
  },
) {
  const { decision } = input
  if (decision.allowed) return

  const blocked = (extra?: Record<string, unknown>) =>
    new AppError(decision.code, decision.message, 409, {
      overridable: decision.overridable,
      exceptionKind: decision.exceptionKind,
      ...extra,
    })

  if (!decision.overridable) throw blocked()
  if (!input.override?.reason?.trim()) throw blocked()
  if (!input.override.canOverride) {
    throw new AppError('FORBIDDEN', 'You are not allowed to approve exceptions for customers.', 403)
  }
  const reason = input.override.reason.trim()
  if (reason.length < 3) throw blocked()

  const exception = await tx.customerException.create({
    data: {
      customerId: input.customerId,
      kind: decision.exceptionKind,
      reason: `${decision.code}: ${reason}`,
      referenceId: input.referenceId,
      grantedById: input.userId,
    },
  })
  await writeAudit(prisma, {
    userId: input.userId,
    action: 'EXCEPTION_GRANTED',
    entityType: 'CustomerException',
    entityId: exception.id,
    afterJson: exception,
  })
}

export async function getCustomerExposure(
  tx: Prisma.TransactionClient,
  customerId: string,
): Promise<{ currentBalance: Decimal; unbilledCharges: Decimal }> {
  const account = await tx.account.findUnique({ where: { customerId } })
  let currentBalance = d(0)
  if (account) {
    const agg = await tx.ledgerEntry.aggregate({
      where: { accountId: account.id },
      _sum: { debit: true, credit: true },
    })
    currentBalance = money(d(agg._sum.debit?.toString() ?? '0').minus(agg._sum.credit?.toString() ?? '0'))
  }
  const unbilled = await tx.shipment.aggregate({
    where: { customerId, archivedAt: null, status: { not: 'DRAFT' }, delivery: { is: null } },
    _sum: { finalShippingCharge: true },
  })
  return {
    currentBalance,
    unbilledCharges: money(unbilled._sum.finalShippingCharge?.toString() ?? '0'),
  }
}

/** Call inside the transaction that creates a shipment. `newCharge` is its final shipping charge. */
export async function enforceCreateShipmentRule(
  tx: Prisma.TransactionClient,
  prisma: PrismaClient,
  input: { customerId: string; newCharge: Decimal; userId: string; referenceId?: string; override?: CustomerOverride },
) {
  const customer = await tx.customer.findUniqueOrThrow({ where: { id: input.customerId } })
  const exposure = await getCustomerExposure(tx, input.customerId)
  const decision = decideCreateShipment({
    status: customer.status,
    creditLimit: customer.creditLimit == null ? null : money(customer.creditLimit.toString()),
    currentBalance: exposure.currentBalance,
    unbilledCharges: exposure.unbilledCharges,
    newCharge: input.newCharge,
  })
  await enforceCustomerRule(tx, prisma, { ...input, decision })
}

/** Call before a delivery is assigned to a driver or goes out for delivery. */
export async function enforceReleaseRule(
  tx: Prisma.TransactionClient,
  prisma: PrismaClient,
  input: {
    delivery: { id: string; customerId: string; amountDue: { toString(): string }; amountCollected: { toString(): string } }
    userId: string
    override?: CustomerOverride
  },
) {
  // A manager already approved releasing this delivery: do not stop the driver again later.
  const approved = await tx.customerException.findFirst({
    where: { kind: 'RELEASE_DELIVERY', referenceId: input.delivery.id },
    select: { id: true },
  })
  if (approved) return

  const customer = await tx.customer.findUniqueOrThrow({ where: { id: input.delivery.customerId } })
  // P0-2: shipping the customer already paid at the office counts as paid for this delivery, and so does the part of
  // the customer's deposits/credit given to it (owner decision 25 Nov 2026, customerCredit.ts).
  const doorCredit = await doorCreditFor(tx, input.delivery)
  const officeCredit = doorCredit.office.plus(doorCredit.deposit).plus(doorCredit.credited ?? 0)
  const decision = decideReleaseDelivery({
    status: customer.status,
    paymentRule: customer.paymentRule,
    amountDue: money(input.delivery.amountDue.toString()),
    amountCollected: money(d(input.delivery.amountCollected.toString()).plus(officeCredit)),
  })
  await enforceCustomerRule(tx, prisma, {
    customerId: customer.id,
    decision,
    userId: input.userId,
    referenceId: input.delivery.id,
    override: input.override,
  })
}
