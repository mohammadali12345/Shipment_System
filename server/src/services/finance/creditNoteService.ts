import type { Prisma, PrismaClient } from '@prisma/client'
import { writeAudit } from '../../middleware/auth.js'
import { AppError } from '../../utils/errors.js'
import { Decimal, d, money } from '../../utils/decimal.js'
import { nextNumber } from '../numberSequence.js'
import { refreshDeliveryPaymentStatuses } from '../customer/paymentStatusRefresh.js'
import { financialTransaction, lockRow } from './concurrency.js'
import { createLedgerEntry, ensureCustomerAccount } from './ledger.js'

/**
 * Shipping credit notes (owner decisions, 25 Nov 2026 — docs/acceptance-audit/CREDIT_NOTE_PROPOSAL.md):
 *  1. on CANCELLED or RETURNED parcels, and — as an exception — on DELIVERED parcels;
 *  2. issued only by Admin or Owner;
 *  3. full or partial, always with a reason;
 *  4. a separate credit-note document (CN-0001…) linked to the original invoice; issued invoices are never changed;
 *  6. shipping only — goods refunds are a separate process.
 *
 * Posting (existing ledger, no new table): one customer CREDIT of type ADJUSTMENT, referenceType SHIPMENT, reference =
 * the shipment, described "Credit note CN-… — reason". No cashbox moves. The details (number, category, reason, linked
 * invoice, amounts) are kept in the audit log of the entry. A credit note settles that shipment's charge first; if the
 * charge was already paid, the extra becomes customer credit (never an automatic cash refund) — see customerCredit.ts.
 * Credits can never exceed the shipment's charge, are idempotent, and are reversed only through the audited reversal
 * (Admin/Owner, with reason; a reversal cannot be reversed or repeated).
 */

type Db = Prisma.TransactionClient | PrismaClient
export const CREDIT_NOTE_ROLES = ['ADMIN', 'OWNER'] as const
export type CreditNoteCategory = 'CANCELLED' | 'RETURNED' | 'EXCEPTIONAL_DELIVERED'
const NUMBER_RE = /^Credit note (CN-\d+)/

export interface CreditNoteView {
  id: string
  number: string
  shipmentId: string
  shipmentNumber: string | null
  customerId: string
  amount: string
  currencyCode: string
  reason: string
  category: CreditNoteCategory | null
  invoiceId: string | null
  invoiceNumber: string | null
  issuedAt: string
  issuedBy: { id: string; name: string } | null
  reversed: boolean
  reversal: { reason: string; at: string } | null
}

/** Credit notes in force (not reversed) per shipment id, with their amounts and times. */
export async function creditNotesByShipment(db: Db, shipmentIds: string[]): Promise<Map<string, Array<{ id: string; amount: Decimal; at: Date }>>> {
  const out = new Map<string, Array<{ id: string; amount: Decimal; at: Date }>>()
  const ids = [...new Set(shipmentIds)].filter(Boolean)
  if (ids.length === 0) return out
  const rows = await db.ledgerEntry.findMany({
    where: { type: 'ADJUSTMENT', referenceType: 'SHIPMENT', referenceId: { in: ids }, reversalId: null, reversesEntryId: null, credit: { gt: 0 }, account: { type: 'CUSTOMER' } },
    select: { id: true, referenceId: true, credit: true, occurredAt: true },
    orderBy: [{ occurredAt: 'asc' }, { entryNumber: 'asc' }],
  })
  for (const r of rows) {
    const list = out.get(r.referenceId!) ?? []
    list.push({ id: r.id, amount: money(r.credit.toString()), at: r.occurredAt })
    out.set(r.referenceId!, list)
  }
  return out
}

export async function issueCreditNote(
  prisma: PrismaClient,
  input: { shipmentId: string; amount: string; reason: string; exceptional?: boolean; actorId: string; actorRole: string; clientMutationId?: string },
) {
  if (!(CREDIT_NOTE_ROLES as readonly string[]).includes(input.actorRole)) {
    throw new AppError('FORBIDDEN', 'Only the Admin or the Owner can issue a credit note.', 403)
  }
  const reason = input.reason.trim()
  if (reason.length < 5) throw new AppError('REASON_REQUIRED', 'Write the reason for the credit note (at least 5 characters).', 422)
  if (reason.length > 300) throw new AppError('REASON_TOO_LONG', 'The reason is too long (300 characters at most).', 422)
  const amount = money(input.amount)
  if (amount.lte(0)) throw new AppError('INVALID_AMOUNT', 'The credit must be greater than zero.', 422)

  return financialTransaction(prisma, async (tx) => {
    if (input.clientMutationId) {
      const done = await tx.ledgerEntry.findUnique({ where: { clientMutationId: input.clientMutationId } })
      if (done) {
        if (done.type !== 'ADJUSTMENT' || done.referenceId !== input.shipmentId) throw new AppError('DUPLICATE_REQUEST_ID', 'This request id was already used for something else.', 409)
        return (await listCreditNotes(tx, { ids: [done.id] }))[0]
      }
    }
    const shipment = await tx.shipment.findUnique({ where: { id: input.shipmentId }, include: { delivery: true } })
    if (!shipment) throw new AppError('SHIPMENT_NOT_FOUND', 'Shipment not found.', 404)
    const delivery = shipment.delivery
    if (!delivery) throw new AppError('CREDIT_NOTE_NOT_CHARGED', 'This shipment has not been charged yet (its load has not been checked in), so there is nothing to credit.', 422)
    // Serialise: two credit notes on one shipment, or a credit note and a collection, cannot overlap.
    await lockRow(tx, 'deliveries', delivery.id)
    const fresh = await tx.delivery.findUniqueOrThrow({ where: { id: delivery.id } })

    let category: CreditNoteCategory
    if (fresh.deliveryStatus === 'CANCELLED') category = 'CANCELLED'
    else if (fresh.deliveryStatus === 'RETURNED') category = 'RETURNED'
    else if (fresh.deliveryStatus === 'DELIVERED') {
      if (!input.exceptional) {
        throw new AppError('CREDIT_NOTE_EXCEPTION_REQUIRED', 'This parcel was delivered. A credit note on a delivered parcel is an exception: confirm it as an exceptional credit and give the reason.', 422)
      }
      category = 'EXCEPTIONAL_DELIVERED'
    } else {
      throw new AppError('CREDIT_NOTE_NOT_ALLOWED', 'A credit note is issued on a cancelled or returned parcel (or, as an exception, a delivered one). Cancel or return the delivery first.', 422)
    }

    const charge = await tx.ledgerEntry.findFirst({
      where: { type: 'SHIPPING_CHARGE', referenceType: 'SHIPMENT', referenceId: shipment.id, reversalId: null, reversesEntryId: null, account: { type: 'CUSTOMER' } },
      orderBy: [{ occurredAt: 'asc' }, { entryNumber: 'asc' }],
    })
    if (!charge) throw new AppError('CREDIT_NOTE_NOT_CHARGED', 'No shipping charge was found for this shipment, so there is nothing to credit.', 422)
    const account = await ensureCustomerAccount(tx, shipment.customerId, fresh.currencyId)
    await lockRow(tx, 'accounts', account.id)

    const charged = money(fresh.amountDue.toString())
    const already = (await creditNotesByShipment(tx, [shipment.id])).get(shipment.id) ?? []
    const credited = money(already.reduce((t, c) => t.plus(c.amount), d(0)))
    const creditable = money(charged.minus(credited))
    if (amount.gt(creditable)) {
      throw new AppError(
        'CREDIT_EXCEEDS_CHARGE',
        creditable.lte(0)
          ? `The shipping of this shipment (${charged.toFixed(2)}) is already fully credited.`
          : `At most ${creditable.toFixed(2)} can still be credited on this shipment (charged ${charged.toFixed(2)}, already credited ${credited.toFixed(2)}).`,
        422,
      )
    }

    const invoices = await tx.invoice.findMany({ where: { shipmentIds: { has: shipment.id }, void: null }, orderBy: { issuedAt: 'desc' }, take: 1, select: { id: true, invoiceNumber: true } })
    const invoice = invoices[0] ?? null
    const number = await nextNumber(tx, 'credit_note', 'CN-', 4)
    const entry = await createLedgerEntry(tx, {
      accountId: account.id,
      type: 'ADJUSTMENT',
      referenceType: 'SHIPMENT',
      referenceId: shipment.id,
      description: `Credit note ${number} — ${shipment.shipmentNumber}: ${reason}`,
      debit: 0,
      credit: amount,
      currencyId: fresh.currencyId,
      occurredAt: new Date(),
      createdById: input.actorId,
      clientMutationId: input.clientMutationId,
    })
    await writeAudit(tx, {
      userId: input.actorId,
      action: 'CREATE',
      entityType: 'CreditNote',
      entityId: entry.id,
      afterJson: {
        number, shipmentId: shipment.id, shipmentNumber: shipment.shipmentNumber, deliveryId: fresh.id, customerId: shipment.customerId,
        category, reason, amount: amount.toFixed(2), chargedBefore: charged.toFixed(2), creditedBefore: credited.toFixed(2),
        invoiceId: invoice?.id ?? null, invoiceNumber: invoice?.invoiceNumber ?? null,
      },
    })
    await refreshDeliveryPaymentStatuses(tx, [shipment.customerId])
    return (await listCreditNotes(tx, { ids: [entry.id] }))[0]
  })
}

/** Credit notes (in force and reversed) with their document details. */
export async function listCreditNotes(db: Db, filter: { ids?: string[]; shipmentId?: string; customerId?: string }): Promise<CreditNoteView[]> {
  const rows = await db.ledgerEntry.findMany({
    where: {
      type: 'ADJUSTMENT', referenceType: 'SHIPMENT', reversesEntryId: null, credit: { gt: 0 },
      account: { type: 'CUSTOMER', ...(filter.customerId ? { customerId: filter.customerId } : {}) },
      ...(filter.ids ? { id: { in: filter.ids } } : {}),
      ...(filter.shipmentId ? { referenceId: filter.shipmentId } : {}),
    },
    include: { currency: true, createdBy: { select: { id: true, name: true } }, account: { select: { customerId: true } }, reversal: true },
    orderBy: [{ occurredAt: 'desc' }, { entryNumber: 'desc' }],
  })
  const audits = rows.length
    ? await db.auditLog.findMany({ where: { entityType: 'CreditNote', entityId: { in: rows.map((r) => r.id) } }, select: { entityId: true, afterJson: true } })
    : []
  const shipments = rows.length
    ? await db.shipment.findMany({ where: { id: { in: rows.map((r) => r.referenceId!).filter(Boolean) } }, select: { id: true, shipmentNumber: true } })
    : []
  return rows.map((r) => {
    const a = (audits.find((x) => x.entityId === r.id)?.afterJson ?? {}) as Record<string, unknown>
    return {
      id: r.id,
      number: (a.number as string | undefined) ?? NUMBER_RE.exec(r.description)?.[1] ?? r.entryNumber,
      shipmentId: r.referenceId!,
      shipmentNumber: shipments.find((s) => s.id === r.referenceId)?.shipmentNumber ?? null,
      customerId: r.account.customerId!,
      amount: money(r.credit.toString()).toFixed(2),
      currencyCode: r.currency.code,
      reason: (a.reason as string | undefined) ?? r.description,
      category: (a.category as CreditNoteCategory | undefined) ?? null,
      invoiceId: (a.invoiceId as string | null | undefined) ?? null,
      invoiceNumber: (a.invoiceNumber as string | null | undefined) ?? null,
      issuedAt: r.occurredAt.toISOString(),
      issuedBy: r.createdBy,
      reversed: Boolean(r.reversalId),
      reversal: r.reversal ? { reason: r.reversal.reason, at: r.reversal.createdAt.toISOString() } : null,
    }
  })
}
