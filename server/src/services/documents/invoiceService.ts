import type { Prisma, PrismaClient } from '@prisma/client'
import { writeAudit } from '../../middleware/auth.js'
import { AppError } from '../../utils/errors.js'
import { Decimal, d, money } from '../../utils/decimal.js'
import { nextNumber } from '../numberSequence.js'
import { financialTransaction, lockRow } from '../finance/concurrency.js'
import { formatDateTimeDMY } from '../../utils/dateFormat.js'
import { formatInvoiceRate, formatInvoiceWeight } from './invoiceMath.js'
import { getCompanyInfo } from './pdfBuilder.js'
import { allocateCustomerCredit } from '../customer/customerCredit.js'

/**
 * Customer invoices.
 *
 * An invoice is a saved copy of what the customer was shown: it is built once from the shipments (and the
 * goods on them) and stored as-is. Reprints read the saved copy, never today's figures, so they stay identical
 * even if a rate, a commission or a payment changes later. Issuing an invoice posts no money.
 *
 * Payments on the invoice come in two clearly separate kinds:
 *  - RECORDED: collections the driver recorded against the shipment (exact).
 *  - ESTIMATED: office payments on the customer's account (not tied to one shipment): shipping as given to each
 *    delivery at the door, goods oldest first.
 *  - DEPOSIT: the customer's deposits/credit given to these charges (customerCredit.ts — the same allocation the door,
 *    the release rule and the order use, so the invoice can never count money that went elsewhere).
 */

export interface InvoiceGoodsLine {
  receivingNumber: string
  merchant: string
  currency: string
  value: string
  state: 'NOT_CONFIRMED' | 'CUSTOMER_PAID_DIRECT' | 'COMPANY_FUNDED'
  /** Part of the goods value the customer paid the merchant directly. */
  paidByCustomer: string
  /** Part we funded (the customer owes us this back). */
  fundedByCompany: string
  commissionPercent: string
  commission: string
  /** Fee for sending the money outside. Older invoices have none. */
  transferFeePercent?: string
  transferFee?: string
  /** Funded part + commission + transfer fee: what the customer owes us for goods on this receiving. */
  owed: string
  paidEstimated: string
  /** Deposit / customer credit applied to these goods. */
  paidDeposit?: string
  /** Goods refunds for returned goods (money the merchant gave back, or a company write-off). Older invoices have none. */
  refunded?: string
}

export interface InvoiceShipmentLine {
  shipmentId: string
  shipmentNumber: string
  date: string
  method: 'AIR' | 'SEA' | 'LAND'
  parcels: number
  weightKg: string
  ratePerKg: string
  goodsType: string
  description: string | null
  shippingCharge: string
  deliveryFee: string
  additionalFees: string
  discount: string
  total: string
  /** True once the load arrived and the charge was added to the customer's account. */
  charged: boolean
  paidRecorded: string
  paidEstimated: string
  /** Deposit / customer credit applied to this shipment's delivery. */
  paidDeposit?: string
  goods: InvoiceGoodsLine | null
}

export interface InvoiceSnapshot {
  version: 1
  invoiceNumber: string
  issuedAt: string
  company: { name: string; subtitle?: string }
  customer: { id: string; code: string; name: string; phone: string; address: string | null; area: string | null }
  currency: string
  notes: string | null
  shipments: InvoiceShipmentLine[]
  totals: {
    shipping: string
    deliveryFees: string
    additionalFees: string
    discounts: string
    shippingTotal: string
    goodsFunded: string
    commission: string
    /** Fees for sending the goods money outside. Older invoices have none. */
    transferFees?: string
    goodsOwed: string
    grandTotal: string
    paidRecorded: string
    paidEstimatedShipping: string
    paidEstimatedGoods: string
    /** Deposits / customer credit applied to the charges on this invoice. Older invoices have none. */
    paidDeposit?: string
    /** Shipping credit notes on these shipments (CN-…). Older invoices have none. */
    creditNotes?: string
    /** Goods refunds for returned goods on these shipments. Older invoices have none. */
    goodsRefunds?: string
    paidTotal: string
    remaining: string
  }
  /** Plain-English remarks printed at the bottom. */
  remarks: string[]
}

const s2 = (v: Decimal.Value) => money(v).toFixed(2)

/** Everything the invoice shows, worked out from today's records. Nothing is saved here. */
export async function buildInvoiceDraft(
  prisma: PrismaClient,
  input: { customerId: string; shipmentIds: string[]; notes?: string | null },
): Promise<Omit<InvoiceSnapshot, 'invoiceNumber' | 'issuedAt'>> {
  const ids = [...new Set(input.shipmentIds)]
  if (ids.length === 0) throw new AppError('NO_SHIPMENTS', 'Choose at least one shipment for the invoice.', 422)

  const customer = await prisma.customer.findUnique({ where: { id: input.customerId }, include: { area: true } })
  if (!customer) throw new AppError('CUSTOMER_NOT_FOUND', 'Customer not found.', 404)

  const include = {
    goodsType: true,
    shippingCurrency: true,
    receiving: { include: { merchant: true, goodsCurrency: true } },
    // A shipment made from one customer's line of a shared receiving has no `receiving`; its goods are found here.
    receivingLine: { include: { receiving: { include: { merchant: true, goodsCurrency: true } } } },
    delivery: { select: { id: true, amountCollected: true } },
  } satisfies Prisma.ShipmentInclude
  const all = await prisma.shipment.findMany({
    where: { customerId: customer.id, archivedAt: null },
    include,
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  })
  const chosen = ids.map((id) => all.find((s) => s.id === id))
  if (chosen.some((s) => !s)) {
    throw new AppError('SHIPMENT_NOT_ON_CUSTOMER', 'One or more shipments do not belong to this customer or are archived.', 422)
  }
  const lines = chosen as typeof all
  const currencyCodes = new Set(lines.map((s) => s.shippingCurrency.code))
  if (currencyCodes.size > 1) {
    throw new AppError('MIXED_CURRENCIES', 'The shipments are charged in different currencies. Make one invoice per currency.', 422)
  }
  const currency = lines[0].shippingCurrency.code

  // What the driver already collected on each shipment (exact), and the customer's account payments by purpose.
  // Collected = the part of the collections applied to the delivery (capped at what was due). An overpayment is
  // posted as the customer's ADVANCE, not as a payment of this shipment, so it is not counted here a second time.
  const [paymentRows] = await Promise.all([
    prisma.ledgerEntry.groupBy({
      by: ['appliesTo'],
      where: { account: { customerId: customer.id }, type: 'PAYMENT' },
      _sum: { credit: true, debit: true },
    }),
  ])
  const recordedByShipment = new Map(all.filter((s) => s.delivery).map((s) => [s.id, money(s.delivery!.amountCollected.toString())]))
  const net = (purpose: 'SHIPPING' | 'GOODS' | null) => {
    const row = paymentRows.find((r) => r.appliesTo === purpose)
    return money(d(row?._sum.credit?.toString() ?? '0').minus(row?._sum.debit?.toString() ?? '0'))
  }
  const unsorted = net(null)

  // Office payments and deposits, exactly as given to each charge everywhere else (door, release, order money).
  const credit = await allocateCustomerCredit(prisma, [customer.id])

  let shipping = money(0), deliveryFees = money(0), additional = money(0), discounts = money(0), shippingTotal = money(0)
  let goodsFunded = money(0), commission = money(0), transferFees = money(0), goodsOwed = money(0)
  let paidRecorded = money(0), paidEstShipping = money(0), paidEstGoods = money(0), paidDeposit = money(0), creditNotes = money(0), goodsRefunds = money(0)

  const out: InvoiceShipmentLine[] = lines.map((s) => {
    const charged = Boolean(s.delivery)
    const recorded = recordedByShipment.get(s.id) ?? money(0)
    const doorCredit = s.delivery ? credit.byDelivery.get(s.delivery.id) : undefined
    // Office money that settled shipping on a cancelled / returned delivery is paid money too (review 8 Dec 2026).
    const closedSettled = s.delivery ? credit.closedSettled.get(s.delivery.id) : undefined
    const estimated = money((doorCredit?.office ?? money(0)).plus(closedSettled ?? 0))
    const fromDeposit = doorCredit?.deposit ?? money(0)
    paidDeposit = paidDeposit.plus(fromDeposit)
    creditNotes = creditNotes.plus(doorCredit?.credited ?? 0)
    shipping = shipping.plus(s.baseShippingCharge.toString())
    deliveryFees = deliveryFees.plus(s.deliveryFee.toString())
    additional = additional.plus(s.additionalFees.toString())
    discounts = discounts.plus(s.discount.toString())
    shippingTotal = shippingTotal.plus(s.finalShippingCharge.toString())
    paidRecorded = paidRecorded.plus(recorded)
    paidEstShipping = paidEstShipping.plus(estimated)

    let goods: InvoiceGoodsLine | null = null
    // The goods behind this shipment: its own receiving, or — for a shared receiving — the receiving of its line.
    // A customer with several lines in one shared receiving sees those goods once, on their first line's shipment.
    const r = s.receiving ?? s.receivingLine?.receiving ?? null
    const line = s.receiving ? null : s.receivingLine
    const part = r ? credit.byGoods.get(`${r.id}|${customer.id}`) : undefined
    const showsGoods = r && (!line || !part || part.firstLineId === null || part.firstLineId === line.id)
    if (r && showsGoods) {
      const value = line ? money(line.noGoodsValue ? 0 : line.goodsInvoiceValue.toString()) : money(r.goodsInvoiceValue.toString())
      const base = {
        receivingNumber: r.receivingNumber,
        merchant: r.merchant.name,
        currency: r.goodsCurrency.code,
        value: s2(part ? part.value : value),
      }
      if (!r.goodsPostedAt) {
        goods = { ...base, state: 'NOT_CONFIRMED', paidByCustomer: '0.00', fundedByCompany: '0.00', commissionPercent: '0', commission: '0.00', owed: '0.00', paidEstimated: '0.00' }
      } else if (r.goodsResponsibility === 'COMPANY_ADVANCES' && part) {
        if (r.goodsCurrency.code !== currency) {
          throw new AppError('MIXED_CURRENCIES', 'Goods and shipping are in different currencies on this customer. Make a separate invoice.', 422)
        }
        const owed = money(part.funded.plus(part.commission).plus(part.transferFee))
        const est = part.office
        paidDeposit = paidDeposit.plus(part.deposit)
        goodsRefunds = goodsRefunds.plus(part.refunded)
        goodsFunded = goodsFunded.plus(part.funded)
        commission = commission.plus(part.commission)
        transferFees = transferFees.plus(part.transferFee)
        goodsOwed = goodsOwed.plus(owed)
        paidEstGoods = paidEstGoods.plus(est)
        goods = {
          ...base,
          state: 'COMPANY_FUNDED',
          paidByCustomer: s2(part.value.minus(part.funded)),
          fundedByCompany: s2(part.funded),
          commissionPercent: r.goodsCommissionRate ? d(r.goodsCommissionRate.toString()).toString() : '0',
          commission: s2(part.commission),
          ...(part.transferFee.gt(0) ? { transferFeePercent: d(r.goodsTransferFeeRate?.toString() ?? 0).toString(), transferFee: s2(part.transferFee) } : {}),
          owed: s2(owed),
          paidEstimated: s2(est),
          paidDeposit: s2(part.deposit),
          ...(part.refunded.gt(0) ? { refunded: s2(part.refunded) } : {}),
        }
      } else {
        goods = { ...base, state: 'CUSTOMER_PAID_DIRECT', paidByCustomer: s2(part ? part.value : value), fundedByCompany: '0.00', commissionPercent: '0', commission: '0.00', owed: '0.00', paidEstimated: '0.00' }
      }
    }

    return {
      shipmentId: s.id,
      shipmentNumber: s.shipmentNumber,
      date: (s.receiving?.receivedAt ?? s.receivingLine?.receiving.receivedAt ?? s.createdAt).toISOString(),
      method: s.method,
      parcels: s.parcels,
      weightKg: formatInvoiceWeight(s.weightKg.toString()),
      ratePerKg: formatInvoiceRate(s.shippingRatePerKg.toString()),
      goodsType: s.goodsType.name,
      description: s.description?.trim() || null,
      shippingCharge: s2(s.baseShippingCharge.toString()),
      deliveryFee: s2(s.deliveryFee.toString()),
      additionalFees: s2(s.additionalFees.toString()),
      discount: s2(s.discount.toString()),
      total: s2(s.finalShippingCharge.toString()),
      charged,
      paidRecorded: s2(recorded),
      paidEstimated: s2(estimated),
      paidDeposit: s2(fromDeposit),
      goods,
    }
  })

  const grand = money(shippingTotal.plus(goodsOwed))
  const paidTotal = money(paidRecorded.plus(paidEstShipping).plus(paidEstGoods).plus(paidDeposit).plus(creditNotes).plus(goodsRefunds))
  const remaining = grand.minus(paidTotal).lt(0) ? money(0) : money(grand.minus(paidTotal))

  const remarks: string[] = []
  if (out.some((l) => !l.charged)) remarks.push('Shipments marked "Not charged yet" are added to your account when their load arrives in Lebanon.')
  if (out.some((l) => l.goods?.state === 'NOT_CONFIRMED')) remarks.push('Goods whose payment is not confirmed yet are shown for information only and are not in the total.')
  if (paidEstShipping.gt(0) || paidEstGoods.gt(0)) {
    remarks.push('"Estimated" payments come from payments on your account that are not tied to one shipment. Your account statement is the exact record.')
  }
  if (creditNotes.gt(0)) remarks.push('Credit notes reduce the shipping of the parcels above; each credit note is a separate document (CN-…).')
  if (goodsRefunds.gt(0)) remarks.push('Goods refunds are for goods returned to the merchant: only the money the merchant actually gave back (or the company wrote off) is credited.')
  if (paidDeposit.gt(0)) remarks.push('Your deposit is used first for the goods and shipping of the order it was paid for, then for your other charges, oldest first.')
  const unusedCredit = credit.unused.get(`${customer.id}|${lines[0].shippingCurrencyId}`)
  if (unusedCredit && unusedCredit.gt(0)) remarks.push(`Credit still available on your account: ${currency} ${unusedCredit.toFixed(2)}.`)
  if (unsorted.gt(0)) remarks.push('Older payments on your account that were not marked as Shipping or Goods are not included in this invoice.')

  const company = await getCompanyInfo(prisma)
  return {
    version: 1,
    company: { name: company.companyName, subtitle: company.subtitle },
    customer: {
      id: customer.id, code: customer.code, name: customer.name, phone: customer.phone,
      address: customer.address ?? null, area: customer.area?.name ?? null,
    },
    currency,
    notes: input.notes?.trim() || null,
    shipments: out,
    totals: {
      shipping: s2(shipping), deliveryFees: s2(deliveryFees), additionalFees: s2(additional), discounts: s2(discounts),
      shippingTotal: s2(shippingTotal), goodsFunded: s2(goodsFunded), commission: s2(commission), ...(transferFees.gt(0) ? { transferFees: s2(transferFees) } : {}), goodsOwed: s2(goodsOwed),
      grandTotal: s2(grand), paidRecorded: s2(paidRecorded), paidEstimatedShipping: s2(paidEstShipping),
      paidEstimatedGoods: s2(paidEstGoods), paidDeposit: s2(paidDeposit), creditNotes: s2(creditNotes), goodsRefunds: s2(goodsRefunds), paidTotal: s2(paidTotal), remaining: s2(remaining),
    },
    remarks,
  }
}

/** Saves a copy of the invoice. The saved copy is never edited or deleted. */
export async function issueInvoice(
  prisma: PrismaClient,
  input: { customerId: string; shipmentIds: string[]; notes?: string | null; userId: string; clientMutationId?: string; replacesInvoiceId?: string },
) {
  if (input.clientMutationId) {
    const existing = await prisma.invoice.findUnique({ where: { clientMutationId: input.clientMutationId } })
    if (existing) return existing
  }
  const draft = await buildInvoiceDraft(prisma, input)
  return financialTransaction(prisma, async (tx) => {
    if (input.replacesInvoiceId) {
      // An invoice can replace only a VOID invoice of the same customer, and each void invoice is replaced once.
      await lockRow(tx, 'invoices', input.replacesInvoiceId)
      const old = await tx.invoice.findUnique({ where: { id: input.replacesInvoiceId }, include: { void: true, replacedBy: true } })
      if (!old) throw new AppError('INVOICE_NOT_FOUND', 'The invoice to replace was not found.', 404)
      if (old.customerId !== input.customerId) throw new AppError('REPLACEMENT_CUSTOMER_MISMATCH', 'A replacement must be for the same customer.', 422)
      if (!old.void) throw new AppError('REPLACEMENT_NOT_VOID', 'Void the old invoice first, then issue its replacement.', 422)
      if (old.replacedBy) throw new AppError('ALREADY_REPLACED', `This invoice was already replaced by ${old.replacedBy.invoiceNumber}.`, 409)
    }
    // One live invoice per shipment: a second one would bill the same charges twice. To change an invoice, void it
    // and issue its replacement. (Locking the customer makes two invoices issued at the same moment wait in turn.)
    await lockRow(tx, 'customers', input.customerId)
    const replaced = input.replacesInvoiceId ? [input.replacesInvoiceId] : []
    const clash = await tx.invoice.findFirst({
      where: { customerId: input.customerId, void: null, id: { notIn: replaced }, shipmentIds: { hasSome: draft.shipments.map((s) => s.shipmentId) } },
      select: { invoiceNumber: true },
    })
    if (clash) {
      throw new AppError('SHIPMENT_ALREADY_INVOICED', `These shipments are already on invoice ${clash.invoiceNumber}. Void it and issue a replacement instead.`, 409)
    }
    const invoiceNumber = await nextNumber(tx, 'invoice', 'INV-', 4)
    const issuedAt = new Date()
    const snapshot: InvoiceSnapshot = { ...draft, invoiceNumber, issuedAt: issuedAt.toISOString() }
    const row = await tx.invoice.create({
      data: {
        invoiceNumber,
        customerId: input.customerId,
        shipmentIds: draft.shipments.map((s) => s.shipmentId),
        currencyCode: draft.currency,
        totalAmount: draft.totals.grandTotal,
        remainingAmount: draft.totals.remaining,
        snapshot: snapshot as unknown as Prisma.InputJsonValue,
        issuedAt,
        issuedById: input.userId,
        clientMutationId: input.clientMutationId,
        replacesInvoiceId: input.replacesInvoiceId,
      },
    })
    await writeAudit(tx, {
      userId: input.userId,
      action: 'CREATE',
      entityType: 'Invoice',
      entityId: row.id,
      afterJson: { invoiceNumber, customerId: input.customerId, shipments: draft.shipments.length, total: draft.totals.grandTotal, replacesInvoiceId: input.replacesInvoiceId ?? null },
    })
    return row
  }, () => (input.clientMutationId ? prisma.invoice.findUnique({ where: { clientMutationId: input.clientMutationId } }) : Promise.resolve(null)))
}

export async function listInvoices(prisma: PrismaClient, customerId: string) {
  const rows = await prisma.invoice.findMany({
    where: { customerId },
    orderBy: { issuedAt: 'desc' },
    select: {
      id: true, invoiceNumber: true, issuedAt: true, currencyCode: true, totalAmount: true, remainingAmount: true, shipmentIds: true,
      void: { select: { voidedAt: true, reason: true } },
      replaces: { select: { id: true, invoiceNumber: true } },
      replacedBy: { select: { id: true, invoiceNumber: true } },
    },
  })
  return rows.map(({ void: voided, ...r }) => ({
    ...r,
    shipmentCount: r.shipmentIds.length,
    status: voided ? ('VOID' as const) : ('ISSUED' as const),
    voidedAt: voided?.voidedAt ?? null,
    voidReason: voided?.reason ?? null,
  }))
}

export async function getInvoice(prisma: PrismaClient, id: string) {
  const row = await prisma.invoice.findUnique({
    where: { id },
    include: { void: true, replaces: { select: { id: true, invoiceNumber: true } }, replacedBy: { select: { id: true, invoiceNumber: true } } },
  })
  if (!row) throw new AppError('INVOICE_NOT_FOUND', 'Invoice not found.', 404)
  const { void: voided, ...rest } = row
  return { ...rest, status: voided ? ('VOID' as const) : ('ISSUED' as const), voidedAt: voided?.voidedAt ?? null, voidReason: voided?.reason ?? null }
}

/**
 * Voids an invoice (decision D-4). The invoice and its saved copy are not touched (the database forbids it): a void
 * record is added with the reason and who did it. Payments and balances are not changed, and the shipments can be
 * invoiced again. A void cannot be undone; issue a new invoice (a replacement) instead.
 */
export async function voidInvoice(prisma: PrismaClient, input: { invoiceId: string; reason: string; userId: string }) {
  const reason = input.reason.trim()
  if (reason.length < 5) throw new AppError('REASON_REQUIRED', 'Write the reason for voiding the invoice (at least 5 characters).', 422)
  if (reason.length > 500) throw new AppError('REASON_TOO_LONG', 'The reason is too long (500 characters at most).', 422)
  return financialTransaction(prisma, async (tx) => {
    await lockRow(tx, 'invoices', input.invoiceId)
    const invoice = await tx.invoice.findUnique({ where: { id: input.invoiceId }, include: { void: true } })
    if (!invoice) throw new AppError('INVOICE_NOT_FOUND', 'Invoice not found.', 404)
    if (invoice.void) throw new AppError('ALREADY_VOID', 'This invoice is already void.', 409)
    const voided = await tx.invoiceVoid.create({ data: { invoiceId: invoice.id, reason, voidedById: input.userId } })
    await writeAudit(tx, {
      userId: input.userId,
      action: 'STATUS_CHANGE',
      entityType: 'Invoice',
      entityId: invoice.id,
      beforeJson: { status: 'ISSUED' },
      afterJson: { status: 'VOID', invoiceNumber: invoice.invoiceNumber, reason },
    })
    return voided
  })
}

/** Shipments that can go on an invoice, with the invoices they are already on. */
export async function listInvoiceableShipments(prisma: PrismaClient, customerId: string) {
  const shipments = await prisma.shipment.findMany({
    where: { customerId, archivedAt: null },
    orderBy: [{ createdAt: 'desc' }],
    select: {
      id: true, shipmentNumber: true, createdAt: true, status: true, method: true, parcels: true, weightKg: true,
      finalShippingCharge: true, shippingCurrency: { select: { code: true } }, receivingId: true,
    },
  })
  const onInvoices = shipments.length
    ? await prisma.invoice.findMany({
        where: { customerId, shipmentIds: { hasSome: shipments.map((s) => s.id) } },
        select: { invoiceNumber: true, shipmentIds: true, void: { select: { id: true } } },
      })
    : []
  return shipments.map((s) => ({
    ...s,
    // Voided invoices no longer count: the shipment is free to go on a new invoice.
    onInvoices: onInvoices.filter((i) => !i.void && i.shipmentIds.includes(s.id)).map((i) => i.invoiceNumber),
    onVoidInvoices: onInvoices.filter((i) => i.void && i.shipmentIds.includes(s.id)).map((i) => i.invoiceNumber),
  }))
}

export function invoiceDateLabel(value: Date | string): string {
  return formatDateTimeDMY(value, '—').slice(0, 10)
}
