import { collectionViews } from '../finance/collectionPlan.js'
import { driverGoods } from '../operations/depotViews.js'
import type { PrismaClient } from '@prisma/client'
import { allocateCustomerCredit } from '../customer/customerCredit.js'
import { listCreditNotes } from '../finance/creditNoteService.js'
import { getReport, type ReportFilters } from '../analytics/reportService.js'
import type { UserRole } from '@prisma/client'
import { getAccountBalance } from '../finance/ledger.js'
import { FEE_ON_TOP_PREFIX } from '../analytics/transferFees.js'
import { buildLedgerWithRunningBalance } from '../finance/accountLedger.js'
import { AppError } from '../../utils/errors.js'
import { money, weight } from '../../utils/decimal.js'
import {
  getCollectionReceiptData,
  getCollectionsReportData,
  getCustomerStatementData,
  getDriverSheetData,
  getLoadManifestData,
  getPackingListData,
} from '../export/exportService.js'
import {
  createPdfDocument,
  drawDocumentFooter,
  drawDocumentHeader,
  drawTable,
  drawTotalsByCurrency,
  getCompanyInfo,
  pdfToBuffer,
} from './pdfBuilder.js'
import { formatDateStamp, sanitizeFilename } from '../export/exportCore.js'
import { formatDateDMY, formatDateTimeDMY } from '../../utils/dateFormat.js'

function formatDate(value: Date | string | null | undefined): string {
  return formatDateDMY(value, '—')
}

function formatDateTime(value: Date | string | null | undefined): string {
  return formatDateTimeDMY(value, '—')
}

export async function generateCustomerStatementPdf(
  prisma: PrismaClient,
  customerId: string,
  input: { from?: Date; to?: Date; currencyId?: string },
) {
  const company = await getCompanyInfo(prisma)
  const { customer, sections } = await getCustomerStatementData(prisma, customerId, input)
  const [credit, currencies] = await Promise.all([allocateCustomerCredit(prisma, [customerId]), prisma.currency.findMany({ select: { id: true, code: true } })])
  const doc = createPdfDocument()

  const rangeLabel = [
    input.from ? `From ${formatDate(input.from)}` : null,
    input.to ? `To ${formatDate(input.to)}` : null,
  ].filter(Boolean).join(' · ') || 'All dates'

  drawDocumentHeader(doc, company, {
    title: 'Customer Statement',
    reference: customer.code,
    dateLabel: rangeLabel,
    partyLines: [
      customer.name,
      customer.phone,
      customer.address ?? '',
      customer.area?.name ?? '',
    ].filter(Boolean),
  })

  if (sections.length === 0) {
    doc.fontSize(10).text('No ledger activity for the selected period.')
  }

  for (const section of sections) {
    doc.moveDown(0.5)
    doc.fontSize(11).font('Helvetica-Bold').text(`Currency: ${section.code}`)
    doc.fontSize(9).font('Helvetica').text(`Opening Balance: ${section.openingBalance} ${section.code}`)
    doc.moveDown(0.3)

    const rows = (section.entries as Array<{
      occurredAt: Date | string
      type: string
      description: string
      debit: string
      credit: string
      runningBalance: string
    }>).map((e) => [
      formatDateTime(e.occurredAt),
      e.type,
      e.description.slice(0, 40),
      e.debit,
      e.credit,
      e.runningBalance,
    ])
    drawTable(
      doc,
      [
        { header: 'Date', width: 85 },
        { header: 'Type', width: 70 },
        { header: 'Description', width: 150 },
        { header: 'Debit', width: 55, align: 'right' },
        { header: 'Credit', width: 55, align: 'right' },
        { header: 'Balance', width: 60, align: 'right' },
      ],
      rows,
    )
    doc.moveDown(0.3)
    doc.fontSize(9).font('Helvetica-Bold').text(`Closing Balance: ${section.closingBalance} ${section.code}`)
    // Deposits / customer credit as of today (customerCredit.ts — the same allocation the door and the invoice use).
    const currency = currencies.find((c) => c.code === section.code)
    if (currency) {
      const applied = [...credit.byDelivery.values()].filter((x) => x.currencyId === currency.id).reduce((t, x) => t.plus(x.deposit), money(0))
        .plus([...credit.byGoods.values()].filter((g) => g.currencyId === currency.id).reduce((t, x) => t.plus(x.deposit), money(0)))
      const unused = credit.unused.get(`${customerId}|${currency.id}`) ?? money(0)
      if (applied.gt(0) || unused.gt(0)) {
        doc.fontSize(9).font('Helvetica').text(`Today: deposits/credit applied to your open charges ${money(applied).toFixed(2)} ${section.code}; credit not yet used ${unused.toFixed(2)} ${section.code}.`)
      }
    }
  }

  drawDocumentFooter(doc, 'This statement shows ledger movements per currency. Totals are never combined across currencies.')
  const body = await pdfToBuffer(doc)
  const filename = `Customer-Statement-${sanitizeFilename(customer.code)}-${formatDateStamp()}.pdf`
  return { body, filename }
}

export async function generateAccountStatementPdf(
  prisma: PrismaClient,
  accountId: string,
  input: { from?: Date; to?: Date; entryType?: string },
) {
  const account = await prisma.account.findUnique({
    where: { id: accountId },
    include: { currency: true, customer: true, merchant: true, driver: true, employee: true },
  })
  if (!account) throw new AppError('ACCOUNT_NOT_FOUND', 'Account not found.', 404)

  const partyName =
    account.customer?.name ?? account.merchant?.name ?? account.driver?.name ?? account.employee?.name ?? 'Internal'
  const partyCode =
    account.customer?.code ?? account.merchant?.code ?? account.driver?.code ?? account.employee?.code ?? '—'

  const allEntries = await buildLedgerWithRunningBalance(prisma, accountId)
  const filtered = allEntries.filter((entry) => {
    if (input.entryType && entry.type !== input.entryType) return false
    if (input.from && entry.occurredAt < input.from) return false
    if (input.to && entry.occurredAt > input.to) return false
    return true
  })

  const company = await getCompanyInfo(prisma)
  const doc = createPdfDocument()
  drawDocumentHeader(doc, company, {
    title: 'Account Statement',
    reference: partyCode,
    dateLabel: account.currency.code,
    partyLines: [partyName],
  })

  const rows = [...filtered].reverse().map((e) => [
    formatDateTime(e.occurredAt),
    e.type,
    e.referenceType,
    e.description.slice(0, 45),
    e.debit,
    e.credit,
    e.runningBalance,
  ])

  drawTable(
    doc,
    [
      { header: 'Date', width: 80 },
      { header: 'Type', width: 65 },
      { header: 'Ref', width: 55 },
      { header: 'Description', width: 130 },
      { header: 'Debit', width: 55, align: 'right' },
      { header: 'Credit', width: 55, align: 'right' },
      { header: 'Balance', width: 55, align: 'right' },
    ],
    rows,
  )

  drawDocumentFooter(doc)
  const body = await pdfToBuffer(doc)
  const filename = `Account-Statement-${sanitizeFilename(partyCode)}-${account.currency.code}.pdf`
  return { body, filename }
}

export async function generateCollectionReceiptPdf(prisma: PrismaClient, collectionId: string) {
  const { collection, remaining, shippingPart, goodsPart, transferFee } = await getCollectionReceiptData(prisma, collectionId)
  const company = await getCompanyInfo(prisma)
  const doc = createPdfDocument()

  drawDocumentHeader(doc, company, {
    title: 'Collection Receipt',
    reference: collection.collectionNumber,
    dateLabel: formatDateTime(collection.collectedAt),
    partyLines: [
      `${collection.customer.name} (${collection.customer.code})`,
      collection.customer.phone,
    ],
  })

  doc.fontSize(10).font('Helvetica')
  const lines = [
    ['Shipment', collection.shipment.shipmentNumber],
    ['Delivery', collection.delivery.deliveryNumber ?? '—'],
    ['Driver', collection.driver?.name ?? '—'],
    ['Amount', `${money(collection.amount.toString()).toFixed(2)} ${collection.currency.code}`],
    // When goods money was taken with the shipping, both parts are shown, and the transfer fee in the goods money.
    ...(goodsPart.gt(0) ? [['For shipping', `${shippingPart.toFixed(2)} ${collection.currency.code}`], ['For goods', `${goodsPart.toFixed(2)} ${collection.currency.code}`]] : []),
    ...(transferFee.gt(0) ? [['Money transfer fee (part of the goods money)', `${transferFee.toFixed(2)} ${collection.currency.code}`]] : []),
    ['Payment Method', collection.paymentMethod],
    ['Reference', collection.reference ?? '—'],
    ['Notes', collection.notes ?? '—'],
    ['Remaining on Delivery', `${remaining} ${collection.currency.code}`],
  ]
  for (const [label, value] of lines) {
    doc.text(`${label}: ${value}`)
  }

  doc.moveDown(2)
  doc.text('Signature: _____________________________')
  drawDocumentFooter(doc)
  const body = await pdfToBuffer(doc)
  const filename = `Collection-${sanitizeFilename(collection.collectionNumber)}.pdf`
  return { body, filename }
}

/** Receipt for money a customer paid at the office: what it was for, the money-transfer fee and what is left. */
export async function generatePaymentReceiptPdf(prisma: PrismaClient, entryId: string) {
  const entry = await prisma.ledgerEntry.findUnique({ where: { id: entryId }, include: { currency: true, account: { include: { customer: true } } } })
  const customer = entry?.account.customer
  if (!entry || !customer || entry.type !== 'PAYMENT' || entry.referenceType !== 'MANUAL' || money(entry.credit.toString()).lte(0)) {
    throw new AppError('PAYMENT_NOT_FOUND', 'Customer payment not found.', 404)
  }
  if (entry.reversalId) throw new AppError('PAYMENT_REVERSED', 'This payment was cancelled, so it has no receipt.', 409)
  const [legs, balance, company] = await Promise.all([
    prisma.ledgerEntry.findMany({ where: { referenceType: 'MANUAL', referenceId: entry.id }, include: { account: { select: { type: true } } } }),
    getAccountBalance(prisma, entry.accountId),
    getCompanyInfo(prisma),
  ])
  const feeLeg = legs.find((l) => l.type === 'ADDITIONAL_FEE' && l.debit.gt(0) && l.account.type === 'CUSTOMER')
  const onTop = feeLeg?.clientMutationId?.startsWith(FEE_ON_TOP_PREFIX) ?? false
  const fee = money(feeLeg?.debit.toString() ?? 0)
  const paid = money(money(entry.credit.toString()).plus(onTop ? fee : 0))
  const code = entry.currency.code
  const doc = createPdfDocument()
  drawDocumentHeader(doc, company, {
    title: 'Payment Receipt',
    reference: entry.entryNumber,
    dateLabel: formatDateTime(entry.occurredAt),
    partyLines: [`${customer.name} (${customer.code})`, customer.phone],
  })
  const percent = onTop ? feeLeg!.description.match(/([\d.]+)%/)?.[1] : undefined
  const rows = [
    [entry.appliesTo === 'GOODS' ? 'Payment for goods' : entry.appliesTo === 'SHIPPING' ? 'Payment for shipping' : 'Payment', `${(onTop ? paid.minus(fee) : paid).toFixed(2)} ${code}`],
    ...(fee.gt(0) ? [[`Money transfer fee${percent ? ` (${percent}%)` : ''}${onTop ? '' : ' (taken from the money sent)'}`, `${fee.toFixed(2)} ${code}`]] : []),
    ['Total paid', `${paid.toFixed(2)} ${code}`],
    [balance.balance.lt(0) ? 'Credit left on your account' : 'Left to pay on your account', `${money(balance.balance.abs()).toFixed(2)} ${code}`],
  ]
  drawTable(doc, [{ header: 'Description', width: 340 }, { header: 'Amount', width: 150, align: 'right' }], rows)
  doc.moveDown(2)
  doc.fontSize(10).font('Helvetica').text('Signature: _____________________________', doc.page.margins.left)
  drawDocumentFooter(doc)
  return { body: await pdfToBuffer(doc), filename: `Receipt-${sanitizeFilename(entry.entryNumber)}.pdf` }
}

export async function generatePackingListPdf(prisma: PrismaClient, receivingId: string) {
  const receiving = await getPackingListData(prisma, receivingId)
  const company = await getCompanyInfo(prisma)
  const doc = createPdfDocument()

  const isMultiCustomer = receiving.lines.length > 1

  drawDocumentHeader(doc, company, {
    title: isMultiCustomer ? 'Packing List (Multi-Customer)' : 'Packing List',
    reference: receiving.receivingNumber,
    dateLabel: formatDateTime(receiving.receivedAt),
    partyLines: [
      isMultiCustomer
        ? `${receiving.lines.length} customers — ${receiving.merchant.name}`
        : `${receiving.customer.name} (${receiving.customer.code})`,
      isMultiCustomer ? '' : receiving.merchant.name,
    ].filter(Boolean),
  })

  if (isMultiCustomer) {
    // Per-customer line breakdown
    const rows = receiving.lines.map((line) => [
      `${line.customer.name} (${line.customer.code})`,
      line.goodsType?.name ?? receiving.goodsType.name,
      (line.description ?? receiving.description).slice(0, 40),
      String(line.pieces),
      line.weightKg != null ? weight(line.weightKg.toString()).toFixed(3) : '—',
      line.shipment?.shipmentNumber ?? '—',
    ])

    drawTable(
      doc,
      [
        { header: 'Customer', width: 110 },
        { header: 'Goods Type', width: 75 },
        { header: 'Description', width: 100 },
        { header: 'Pieces', width: 45 },
        { header: 'Weight (kg)', width: 65 },
        { header: 'Shipment', width: 70 },
      ],
      rows,
    )

    // Summary row for totals
    const totalPieces = receiving.lines.reduce((s, l) => s + l.pieces, 0)
    const totalWeight = receiving.lines.reduce((s, l) => l.weightKg != null ? s.plus(l.weightKg.toString()) : s, money(0))
    doc.moveDown(0.5)
    doc.fontSize(9).text(
      `Total: ${receiving.parcels} parcel(s) · ${totalPieces} pieces · ${weight(totalWeight.toString()).toFixed(3)} kg`,
      { align: 'right' },
    )
    if (receiving.packageBagNumber) {
      doc.text(`Bag/Package #: ${receiving.packageBagNumber}`, { align: 'right' })
    }
  } else {
    const rows = [[
      receiving.goodsType.name,
      receiving.description.slice(0, 50),
      String(receiving.parcels),
      String(receiving.pieces),
      receiving.weightKg != null ? weight(receiving.weightKg.toString()).toFixed(3) : '—',
      receiving.packageBagNumber ?? '—',
      receiving.shipment?.shipmentNumber ?? (receiving.lines[0]?.shipment?.shipmentNumber ?? '—'),
      receiving.notes ?? '',
    ]]

    drawTable(
      doc,
      [
        { header: 'Goods Type', width: 80 },
        { header: 'Description', width: 120 },
        { header: 'Parcels', width: 50 },
        { header: 'Pieces', width: 50 },
        { header: 'Weight', width: 55 },
        { header: 'Bag #', width: 55 },
        { header: 'Shipment', width: 65 },
        { header: 'Notes', width: 40 },
      ],
      rows,
    )
  }

  drawDocumentFooter(doc)
  const body = await pdfToBuffer(doc)
  const filename = `Packing-List-${sanitizeFilename(receiving.receivingNumber)}.pdf`
  return { body, filename }
}

export async function generateLoadManifestPdf(prisma: PrismaClient, loadId: string) {
  const { load, totals } = await getLoadManifestData(prisma, loadId)
  const company = await getCompanyInfo(prisma)
  const doc = createPdfDocument()

  drawDocumentHeader(doc, company, {
    title: `${load.method} Load Manifest`,
    reference: load.loadNumber,
    dateLabel: `Status: ${load.status}`,
    partyLines: [
      `Origin: ${load.origin ?? '—'} → Destination: ${load.destination ?? '—'}`,
      load.airportPort?.name ?? '',
      `Departure: ${formatDate(load.departureDate)} · Arrival: ${formatDate(load.actualArrivalDate ?? load.estimatedArrivalDate)}`,
    ].filter(Boolean),
  })

  const rows = load.shipments.map((s) => [
    s.customer.code,
    s.customer.name.slice(0, 28),
    String(s.parcels),
    weight(s.weightKg.toString()).toFixed(3),
    s.airportReference ?? s.packageBagNumber ?? '—',
  ])

  drawTable(
    doc,
    [
      { header: 'Cust Code', width: 65 },
      { header: 'Customer', width: 140 },
      { header: 'Parcels', width: 50 },
      { header: 'Weight', width: 55 },
      { header: 'Reference', width: 80 },
    ],
    rows,
  )

  doc.moveDown(0.5)
  doc.fontSize(10).font('Helvetica-Bold').text(
    `Totals — Parcels: ${totals.parcels} · Pieces: ${totals.pieces} · Weight: ${totals.weightKg} kg`,
  )
  drawDocumentFooter(doc)
  const body = await pdfToBuffer(doc)
  const filename = `Load-Manifest-${sanitizeFilename(load.loadNumber)}.pdf`
  return { body, filename }
}

/** 1, 2, 3, 5 → "1-3, 5" */
function cartonRuns(cartons: number[]): string {
  const runs: Array<[number, number]> = []
  for (const n of [...cartons].sort((a, b) => a - b)) {
    const last = runs[runs.length - 1]
    if (last && n === last[1] + 1) last[1] = n
    else runs.push([n, n])
  }
  return runs.map(([a, b]) => (a === b ? `${a}` : `${a}-${b}`)).join(', ')
}

export async function generateDriverDeliverySheetPdf(
  prisma: PrismaClient,
  driverId: string,
  input: { date?: Date },
) {
  const { driver, deliveries, sheetDate } = await getDriverSheetData(prisma, driverId, input)
  const company = await getCompanyInfo(prisma)
  const doc = createPdfDocument()

  const areas = driver.areas.map((a) => a.area.name).join(', ')
  drawDocumentHeader(doc, company, {
    title: 'Driver Delivery Sheet',
    reference: driver.code,
    dateLabel: formatDate(sheetDate),
    partyLines: [driver.name, driver.phone, areas ? `Areas: ${areas}` : ''].filter(Boolean),
  })

  // The same amount and carton numbers the driver sees in his app (office payments, deposits and waivers counted).
  const [collect, goods] = await Promise.all([collectionViews(prisma, deliveries.map((d) => d.id)), driverGoods(prisma, deliveries.map((d) => d.id))])
  const toCollect = (d: (typeof deliveries)[number]) => (d.deliveryStatus === 'DELIVERED' ? money(0) : money(collect.get(d.id)?.toCollectNow ?? '0'))
  const rows = deliveries.map((d) => {
    const { cartons, count } = goods.get(d.id) ?? { cartons: [], count: 0 }
    return [
      d.customer.code,
      d.customer.name,
      d.customerPhoneSnapshot ?? d.customer.phone,
      [d.area?.name, d.deliveryAddressSnapshot ?? d.customer.address].filter(Boolean).join(', '),
      d.shipment.shipmentNumber,
      count < cartons.length ? `${count} of ${cartons.length}` : `${count}: #${cartonRuns(cartons)}`,
      d.deliveryStatus === 'DELIVERED' ? 'Delivered' : `${toCollect(d).toFixed(2)} ${d.currency.code}`,
    ]
  })

  let end = drawTable(
    doc,
    [
      { header: 'Code', width: 44, wrap: true },
      { header: 'Customer', width: 100, wrap: true },
      { header: 'Phone', width: 70, wrap: true },
      { header: 'Address', width: 122, wrap: true },
      { header: 'Shipment', width: 56, wrap: true },
      { header: 'Cartons', width: 58, wrap: true },
      { header: 'Collect', width: 65, align: 'right' },
    ],
    rows,
  )

  // The totals and the signature stay together, above the footer.
  if (end > 660) { doc.addPage(); end = doc.y }
  const collectByCurrency = new Map<string, ReturnType<typeof money>>()
  for (const d of deliveries) {
    if (toCollect(d).lte(0)) continue
    collectByCurrency.set(d.currency.code, (collectByCurrency.get(d.currency.code) ?? money(0)).plus(toCollect(d)))
  }
  drawTotalsByCurrency(
    doc,
    [...collectByCurrency.entries()].map(([code, amount]) => ({
      code,
      amount: amount.toFixed(2),
      label: 'Amount to collect',
    })),
    end,
  )

  doc.moveDown(3)
  doc.fontSize(9).text('Driver Signature: _____________________________')
  drawDocumentFooter(doc, 'Amounts to collect are grouped by currency — never combined.')
  const body = await pdfToBuffer(doc)
  const filename = `Driver-Sheet-${sanitizeFilename(driver.code)}-${formatDateStamp(sheetDate)}.pdf`
  return { body, filename }
}

export async function generateCollectionReportPdf(
  prisma: PrismaClient,
  input: {
    driverId?: string
    customerId?: string
    currencyId?: string
    collectedFrom?: Date
    collectedTo?: Date
  },
) {
  const { collections, totalsByCurrency } = await getCollectionsReportData(prisma, input)
  const company = await getCompanyInfo(prisma)
  const doc = createPdfDocument()

  drawDocumentHeader(doc, company, {
    title: 'Collection Report',
    dateLabel: [
      input.collectedFrom ? `From ${formatDate(input.collectedFrom)}` : null,
      input.collectedTo ? `To ${formatDate(input.collectedTo)}` : null,
    ].filter(Boolean).join(' · ') || formatDateStamp(),
  })

  const rows = collections.map((c) => [
    c.collectionNumber,
    formatDateTime(c.collectedAt),
    c.customer.code,
    c.customer.name.slice(0, 25),
    c.driver?.name ?? '—',
    money(c.amount.toString()).toFixed(2),
    c.currency.code,
    c.paymentMethod,
    c.reference ?? '',
  ])

  const y = drawTable(
    doc,
    [
      { header: 'Number', width: 60 },
      { header: 'Date/Time', width: 85 },
      { header: 'Code', width: 45 },
      { header: 'Customer', width: 85 },
      { header: 'Driver', width: 65 },
      { header: 'Amount', width: 50, align: 'right' },
      { header: 'Cur', width: 30 },
      { header: 'Method', width: 55 },
      { header: 'Ref', width: 45 },
    ],
    rows,
  )

  drawTotalsByCurrency(doc, totalsByCurrency.map((t) => ({ ...t, label: 'Total collected' })), y)
  drawDocumentFooter(doc)
  const body = await pdfToBuffer(doc)
  const filename = `Collection-Report-${formatDateStamp()}.pdf`
  return { body, filename }
}

export async function generateFinancialReportPdf(
  prisma: PrismaClient,
  reportKey: 'expenses' | 'load-profit',
  permissions: import('../../auth/permissions.js').Permission[],
  filters: ReportFilters,
) {
  const result = await getReport(prisma, reportKey, filters, permissions, {
    page: 1,
    pageSize: 10000,
    skip: 0,
    take: 10000,
  })

  const company = await getCompanyInfo(prisma)
  const doc = createPdfDocument()
  const title = reportKey === 'expenses' ? 'Expenses Report' : 'Load Profit Report'

  drawDocumentHeader(doc, company, {
    title,
    dateLabel: [
      filters.dateFrom ? `From ${formatDate(filters.dateFrom)}` : null,
      filters.dateTo ? `To ${formatDate(filters.dateTo)}` : null,
    ].filter(Boolean).join(' · ') || formatDateStamp(),
  })

  if (reportKey === 'load-profit') {
    const rows = result.data.map((r) => {
      const row = r as { label: string; currency?: string; revenue?: string; expenses?: string; profit?: string; value?: string }
      return [
        row.label,
        row.currency ?? '',
        row.revenue ?? '',
        row.expenses ?? '',
        row.profit ?? row.value ?? '',
      ]
    })
    drawTable(
      doc,
      [
        { header: 'Load', width: 80 },
        { header: 'Currency', width: 50 },
        { header: 'Revenue', width: 70, align: 'right' },
        { header: 'Expenses', width: 70, align: 'right' },
        { header: 'Profit', width: 70, align: 'right' },
      ],
      rows,
    )
  } else {
    const rows = result.data.map((r) => {
      const row = r as { label: string; extra?: string; currency?: string; value?: string }
      return [
        row.label,
        row.extra ?? '',
        row.currency ?? '',
        row.value ?? '',
      ]
    })
    drawTable(
      doc,
      [
        { header: 'Expense #', width: 80 },
        { header: 'Description', width: 180 },
        { header: 'Currency', width: 50 },
        { header: 'Amount', width: 70, align: 'right' },
      ],
      rows,
    )
    const totals = new Map<string, ReturnType<typeof money>>()
    for (const r of result.data) {
      const row = r as { currency?: string; value?: string }
      if (!row.currency || !row.value) continue
      totals.set(row.currency, (totals.get(row.currency) ?? money(0)).plus(row.value))
    }
    drawTotalsByCurrency(
      doc,
      [...totals.entries()].map(([code, amount]) => ({ code, amount: amount.toFixed(2) })),
      doc.y,
    )
  }

  drawDocumentFooter(doc)
  const body = await pdfToBuffer(doc)
  const filename = `${sanitizeFilename(title.replace(/\s+/g, '-'))}-${formatDateStamp()}.pdf`
  return { body, filename }
}

export function pdfResponseHeaders(filename: string) {
  return {
    'Content-Type': 'application/pdf',
    'Content-Disposition': `attachment; filename="${sanitizeFilename(filename)}"`,
  }
}

/**
 * Credit-note document (owner decision 25 Nov 2026, rule 4): a separate document, numbered CN-…, linked to the original
 * invoice of the shipment. It is built from the credit note's ledger entry and the audit record written when it was
 * issued, so a reprint is always the same. The original invoice is never changed.
 */
export async function generateCreditNotePdf(prisma: PrismaClient, creditNoteId: string) {
  const [cn] = await listCreditNotes(prisma, { ids: [creditNoteId] })
  if (!cn) throw new AppError('NOT_FOUND', 'Credit note not found.', 404)
  const company = await getCompanyInfo(prisma)
  const customer = await prisma.customer.findUniqueOrThrow({ where: { id: cn.customerId }, include: { area: true } })
  const doc = createPdfDocument()
  drawDocumentHeader(doc, company, {
    title: 'Credit Note',
    reference: cn.number,
    dateLabel: formatDateTimeDMY(new Date(cn.issuedAt)),
    partyLines: [customer.name, customer.code, customer.phone, customer.address ?? '', customer.area?.name ?? ''].filter(Boolean),
  })
  const category = cn.category === 'CANCELLED' ? 'Cancelled parcel' : cn.category === 'RETURNED' ? 'Returned parcel' : cn.category === 'EXCEPTIONAL_DELIVERED' ? 'Delivered parcel (exceptional credit)' : '—'
  drawTable(
    doc,
    [
      { header: 'Item', width: 170 },
      { header: 'Details', width: 305 },
    ],
    [
      ['Credit note', cn.number],
      ['Original invoice', cn.invoiceNumber ?? 'Not invoiced yet — the credit is shown on the next invoice'],
      ['Shipment', cn.shipmentNumber ?? cn.shipmentId],
      ['Type', category],
      ['Reason', cn.reason],
      ['Issued by', cn.issuedBy?.name ?? '—'],
      ['Status', cn.reversed ? `Cancelled — ${cn.reversal?.reason ?? ''}` : 'In force'],
    ],
  )
  doc.moveDown(0.6)
  doc.fontSize(12).font('Helvetica-Bold').text(`Shipping credited: ${cn.currencyCode} ${money(cn.amount).toFixed(2)}`, { align: 'right' })
  doc.moveDown(0.4)
  doc.fontSize(9).font('Helvetica').text('This credit reduces the shipping charged on the shipment above. If that shipping was already paid, the amount stays on your account as credit for your next charges. Goods are not part of this credit note.')
  drawDocumentFooter(doc, 'Credit notes are issued only by the Admin or the Owner. The original invoice is not changed.')
  const body = await pdfToBuffer(doc)
  return { body, filename: `Credit-Note-${sanitizeFilename(cn.number)}.pdf` }
}
