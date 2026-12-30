import type PDFDocument from 'pdfkit'
import { money } from '../../utils/decimal.js'
import { formatInvoiceAmount } from './invoiceMath.js'
import { invoiceDateLabel, type InvoiceSnapshot } from './invoiceService.js'
import { createPdfDocument, pdfToBuffer } from './pdfBuilder.js'
import { pickFont } from './pdfFonts.js'

type Doc = InstanceType<typeof PDFDocument>
export type InvoiceMode = 'download' | 'print'

const M = 40
const W = 515
const PAGE_BOTTOM = 770

interface Style {
  accent: string
  headerFill: string | null
  headerText: string
  zebra: string | null
  line: string
  text: string
  muted: string
  lineWidth: number
}

const STYLES: Record<InvoiceMode, Style> = {
  // Branded copy for screens and email.
  download: { accent: '#1e40af', headerFill: '#1e40af', headerText: '#ffffff', zebra: '#f3f4f6', line: '#d1d5db', text: '#111827', muted: '#4b5563', lineWidth: 0.5 },
  // Plain copy for any printer, readable in black and white: no fills, no grey text.
  print: { accent: '#000000', headerFill: null, headerText: '#000000', zebra: null, line: '#000000', text: '#000000', muted: '#000000', lineWidth: 0.6 },
}

interface Col {
  header: string
  width: number
  align?: 'left' | 'right' | 'center'
}

function fit(doc: Doc, text: string, width: number, bold = false): string {
  doc.font(pickFont(text, bold))
  if (doc.widthOfString(text) <= width) return text
  let out = text
  while (out.length > 1 && doc.widthOfString(`${out}…`) > width) out = out.slice(0, -1)
  return `${out}…`
}

function put(doc: Doc, text: string, x: number, y: number, width: number, opts: { size?: number; bold?: boolean; align?: 'left' | 'right' | 'center'; color?: string } = {}) {
  const size = opts.size ?? 8
  doc.fontSize(size)
  const shown = fit(doc, text, width, opts.bold)
  doc.font(pickFont(shown, opts.bold)).fillColor(opts.color ?? '#000000').text(shown, x, y, { width, align: opts.align ?? 'left', lineBreak: false })
}

function amount(v: string): string {
  return formatInvoiceAmount(v)
}

export interface InvoiceVoidInfo {
  voidedAt: Date | string
  replacedByNumber?: string | null
}

export async function renderInvoicePdf(snapshot: InvoiceSnapshot, mode: InvoiceMode, voidInfo?: InvoiceVoidInfo): Promise<Buffer> {
  const st = STYLES[mode]
  const doc = createPdfDocument()
  const cur = snapshot.currency
  let y = M

  const ensure = (needed: number) => {
    if (y + needed > PAGE_BOTTOM) {
      doc.addPage()
      y = M
    }
  }

  const sectionTitle = (title: string, note?: string) => {
    ensure(40)
    put(doc, title, M, y, W, { size: 11, bold: true, color: st.accent })
    y += 15
    if (note) {
      put(doc, note, M, y, W, { size: 8, color: st.muted })
      y += 12
    }
  }

  const table = (cols: Col[], rows: string[][], opts: { boldLast?: boolean } = {}) => {
    const rowH = 17
    const header = () => {
      ensure(rowH * 2)
      let x = M
      if (st.headerFill) doc.rect(M, y, W, rowH + 3).fill(st.headerFill)
      else doc.moveTo(M, y).lineTo(M + W, y).lineWidth(1.2).strokeColor(st.line).stroke()
      for (const c of cols) {
        put(doc, c.header, x + 3, y + 5, c.width - 6, { size: 7.5, bold: true, align: c.align, color: st.headerText })
        x += c.width
      }
      y += rowH + 3
      if (!st.headerFill) doc.moveTo(M, y).lineTo(M + W, y).lineWidth(1.2).strokeColor(st.line).stroke()
    }
    header()
    rows.forEach((row, i) => {
      if (y + rowH > PAGE_BOTTOM) {
        doc.addPage()
        y = M
        header()
      }
      if (st.zebra && i % 2 === 1) doc.rect(M, y, W, rowH).fill(st.zebra)
      let x = M
      cols.forEach((c, ci) => {
        put(doc, row[ci] ?? '', x + 3, y + 5, c.width - 6, { size: 8, align: c.align, color: st.text, bold: opts.boldLast && ci === cols.length - 1 })
        x += c.width
      })
      y += rowH
      doc.moveTo(M, y).lineTo(M + W, y).lineWidth(st.lineWidth).strokeColor(st.line).stroke()
    })
    y += 10
  }

  // ---- header
  const companyDisplay = snapshot.company.name || 'SKY CARGO SERVICES'
  put(doc, companyDisplay, M, y, 330, { size: 18, bold: true, color: st.accent })
  put(doc, 'INVOICE', M + 340, y, 175, { size: 20, bold: true, align: 'right', color: st.accent })
  y += 24
  if (snapshot.company.subtitle) put(doc, snapshot.company.subtitle, M, y, 330, { size: 9, color: st.muted })
  put(doc, `No. ${snapshot.invoiceNumber}`, M + 340, y, 175, { size: 10, bold: true, align: 'right', color: st.text })
  y += 14
  put(doc, `Date: ${invoiceDateLabel(snapshot.issuedAt)}`, M + 340, y, 175, { size: 10, align: 'right', color: st.text })
  y += 12
  if (voidInfo) {
    const note = `VOID since ${invoiceDateLabel(voidInfo.voidedAt)}${voidInfo.replacedByNumber ? ` · replaced by ${voidInfo.replacedByNumber}` : ''}`
    put(doc, note, M + 140, y, 375, { size: 10, bold: true, align: 'right', color: mode === 'download' ? '#b91c1c' : '#000000' })
    y += 12
  }
  doc.moveTo(M, y).lineTo(M + W, y).lineWidth(mode === 'download' ? 2 : 1.4).strokeColor(st.accent).stroke()
  y += 12

  // ---- customer
  const shipMethods = [...new Set(snapshot.shipments.map((s) => ((s.method === 'AIR' ? 'Air' : s.method === 'LAND' ? 'Land' : 'Sea'))))].join(' / ')
  put(doc, 'Invoice to', M, y, 100, { size: 8, color: st.muted })
  y += 11
  put(doc, snapshot.customer.name, M, y, 330, { size: 12, bold: true, color: st.text })
  put(doc, `Customer code: ${snapshot.customer.code}`, M + 340, y, 175, { size: 9, align: 'right', color: st.text })
  y += 15
  put(doc, `Phone: ${snapshot.customer.phone}`, M, y, 330, { size: 9, color: st.text })
  put(doc, `Method: ${shipMethods}`, M + 340, y, 175, { size: 9, align: 'right', color: st.text })
  y += 12
  const addr = [snapshot.customer.address, snapshot.customer.area].filter(Boolean).join(' · ')
  if (addr) {
    put(doc, addr, M, y, 330, { size: 9, color: st.text })
    y += 12
  }
  y += 8

  // ---- shipments
  sectionTitle('Shipments', `All amounts are in ${cur}.`)
  const shipCols: Col[] = [
    { header: 'Shipment', width: 85 }, { header: 'Parcels', width: 36, align: 'right' },
    { header: 'Weight (kg)', width: 52, align: 'right' }, { header: 'Rate / kg', width: 46, align: 'right' },
    { header: 'Goods type', width: 113 }, { header: 'Shipping', width: 62, align: 'right' },
    { header: 'Delivery fee', width: 54, align: 'right' },
    { header: 'Total', width: 67, align: 'right' },
  ]
  table(
    shipCols,
    snapshot.shipments.map((s) => [
      `${s.shipmentNumber}${s.charged ? '' : ' *'}`,
      String(s.parcels),
      s.weightKg,
      s.ratePerKg,
      s.goodsType,
      amount(s.shippingCharge),
      amount(money(s.deliveryFee).plus(s.additionalFees).toFixed(2)),
      amount(s.total),
    ]),
  )

  // ---- goods bought in Turkey
  const goodsLines = snapshot.shipments.filter((s) => s.goods)
  const hasTransferFee = money(snapshot.totals.transferFees ?? 0).gt(0)
  if (goodsLines.length > 0) {
    sectionTitle('Goods Purchased in Turkey', hasTransferFee
      ? 'The amount paid on your behalf is money returned to us. Our charges are the commission and the fee for transferring the money outside.'
      : 'The amount paid on your behalf is not a fee — it is money returned to us. Only the commission is our charge.')
    table(
      hasTransferFee ? [
        { header: 'Shipment', width: 78 }, { header: 'Goods value', width: 74, align: 'right' },
        { header: 'You paid', width: 60, align: 'right' }, { header: 'Paid on your behalf', width: 82, align: 'right' },
        { header: 'Commission', width: 70, align: 'right' }, { header: 'Transfer fee', width: 70, align: 'right' }, { header: 'Balance due', width: 81, align: 'right' },
      ] : [
        { header: 'Shipment', width: 80 }, { header: 'Goods value', width: 80, align: 'right' },
        { header: 'You paid', width: 80, align: 'right' }, { header: 'Paid on your behalf', width: 88, align: 'right' },
        { header: 'Commission', width: 80, align: 'right' }, { header: 'Balance due', width: 107, align: 'right' },
      ],
      goodsLines.map((s) => {
        const g = s.goods!
        if (g.state === 'NOT_CONFIRMED') return [s.shipmentNumber, `${g.currency} ${amount(g.value)}`, '—', '—', '—', ...(hasTransferFee ? ['—'] : []), 'Not confirmed yet']
        return [
          s.shipmentNumber, `${g.currency} ${amount(g.value)}`, amount(g.paidByCustomer), amount(g.fundedByCompany),
          g.state === 'COMPANY_FUNDED' && money(g.commission).gt(0) ? `${amount(g.commission)} (${g.commissionPercent}%)` : '0.00',
          ...(hasTransferFee ? [g.transferFee ? `${amount(g.transferFee)} (${g.transferFeePercent}%)` : '0.00'] : []),
          amount(g.owed),
        ]
      }),
    )
  }

  // ---- totals
  const t = snapshot.totals
  const hasGoodsOwed = money(t.goodsOwed).gt(0)
  const hasDiscount = money(t.discounts).gt(0)
  // Pre-discount shipping subtotal = base + delivery + additional (before discount is applied)
  const shippingBeforeDiscount = money(t.shipping).plus(t.deliveryFees).plus(t.additionalFees)
  const totalRows: Array<{ label: string; value: string; bold?: boolean; rule?: boolean }> = [
    { label: 'Shipping charges', value: amount(t.shipping) },
    ...(money(t.deliveryFees).plus(t.additionalFees).gt(0) ? [{ label: 'Delivery fees and extras', value: amount(money(t.deliveryFees).plus(t.additionalFees).toFixed(2)) }] : []),
    // If there's a discount, show the pre-discount total so the discount line below makes sense
    ...(hasDiscount ? [{ label: 'Shipping total (before discount)', value: amount(shippingBeforeDiscount.toFixed(2)) }] : [{ label: 'Shipping total', value: amount(t.shippingTotal), bold: true }]),
    ...(hasGoodsOwed
      ? [
          { label: 'Goods Purchased in Turkey (paid on your behalf)', value: amount(t.goodsFunded) },
          ...(money(t.commission).gt(0) ? [{ label: 'Commission', value: amount(t.commission) }] : []),
          ...(hasTransferFee ? [{ label: 'Money transfer fee', value: amount(t.transferFees!) }] : []),
          { label: 'Goods total', value: amount(t.goodsOwed), bold: true },
        ]
      : []),
    ...(hasDiscount ? [{ label: 'Discount', value: `-${amount(t.discounts)}` }] : []),
    { label: 'Invoice total', value: `${cur} ${amount(t.grandTotal)}`, bold: true, rule: true },
    ...(money(t.paidRecorded).gt(0) ? [{ label: 'Payments recorded on these shipments', value: `-${amount(t.paidRecorded)}` }] : []),
    ...(money(t.paidEstimatedShipping).plus(t.paidEstimatedGoods).gt(0)
      ? [{ label: 'Estimated from payments on your account', value: `-${amount(money(t.paidEstimatedShipping).plus(t.paidEstimatedGoods).toFixed(2))}` }]
      : []),
    ...(money(t.paidDeposit ?? 0).gt(0) ? [{ label: 'Paid from your deposit', value: `-${amount(t.paidDeposit!)}` }] : []),
    ...(money(t.creditNotes ?? 0).gt(0) ? [{ label: 'Credit notes (shipping)', value: `-${amount(t.creditNotes!)}` }] : []),
    ...(money(t.goodsRefunds ?? 0).gt(0) ? [{ label: 'Goods refunds (returned goods)', value: `-${amount(t.goodsRefunds!)}` }] : []),
    { label: 'Balance Due', value: `${cur} ${amount(t.remaining)}`, bold: true, rule: true },
  ]
  ensure(totalRows.length * 15 + 30)
  const tx = M + 250
  for (const r of totalRows) {
    if (r.rule) {
      doc.moveTo(tx, y).lineTo(M + W, y).lineWidth(st.lineWidth * 2).strokeColor(st.accent).stroke()
      y += 3
    }
    put(doc, r.label, tx, y, 150, { size: r.bold ? 9.5 : 9, bold: r.bold, color: st.text })
    put(doc, r.value, tx + 150, y, 115, { size: r.bold ? 9.5 : 9, bold: r.bold, align: 'right', color: st.text })
    y += 15
  }
  y += 8

  // ---- payment details: recorded and estimated kept apart
  const paidRows: string[][] = []
  for (const s of snapshot.shipments) {
    if (money(s.paidRecorded).gt(0) || money(s.paidEstimated).gt(0)) paidRows.push([`${s.shipmentNumber} shipping`, amount(s.paidRecorded), amount(s.paidEstimated)])
    if (s.goods && money(s.goods.paidEstimated).gt(0)) paidRows.push([`${s.shipmentNumber} goods`, '—', amount(s.goods.paidEstimated)])
    if (money(s.paidDeposit ?? 0).gt(0)) paidRows.push([`${s.shipmentNumber} shipping (deposit)`, '—', amount(s.paidDeposit!)])
    if (s.goods && money(s.goods.paidDeposit ?? 0).gt(0)) paidRows.push([`${s.shipmentNumber} goods (deposit)`, '—', amount(s.goods.paidDeposit!)])
    if (s.goods && money(s.goods.refunded ?? 0).gt(0)) paidRows.push([`${s.shipmentNumber} goods (refund, returned goods)`, '—', amount(s.goods.refunded!)])
  }
  if (paidRows.length > 0) {
    sectionTitle('Payments received', 'Recorded = money recorded against the shipment. Estimated = from payments on your account, shown oldest first for this invoice only.')
    table(
      [{ header: 'For', width: 235 }, { header: 'Recorded', width: 140, align: 'right' }, { header: 'Estimated', width: 140, align: 'right' }],
      paidRows,
    )
  }

  // ---- notes and remarks
  const remarks = [...(snapshot.notes ? [snapshot.notes] : []), ...snapshot.remarks, ...(snapshot.shipments.some((s) => !s.charged) ? ['* Not charged yet.'] : [])]
  if (remarks.length > 0) {
    ensure(20 + remarks.length * 12)
    for (const line of remarks) {
      doc.fontSize(8).font(pickFont(line)).fillColor(st.muted).text(line, M, y, { width: W })
      y = doc.y + 3
    }
  }

  // ---- page footers
  const range = doc.bufferedPageRange()
  for (let i = range.start; i < range.start + range.count; i += 1) {
    doc.switchToPage(i)
    doc.fontSize(8).font('Helvetica').fillColor(st.muted)
    doc.text(`${snapshot.invoiceNumber} · saved copy issued ${invoiceDateLabel(snapshot.issuedAt)} · Page ${i - range.start + 1} of ${range.count}`, M, 790, { width: W, align: 'center', lineBreak: false })
    if (voidInfo) {
      // A big diagonal VOID across every page. The saved copy itself is unchanged; only this printout carries the mark.
      doc.save()
      doc.rotate(-35, { origin: [297, 420] })
      doc.fontSize(130).font('Helvetica-Bold').fillColor(mode === 'download' ? '#dc2626' : '#000000').fillOpacity(mode === 'download' ? 0.16 : 0.12)
      doc.text('VOID', 90, 350, { width: 420, align: 'center', lineBreak: false })
      doc.restore()
    }
  }

  return pdfToBuffer(doc)
}
