import PDFDocument from 'pdfkit'
import { pickFont, registerPdfFonts } from './pdfFonts.js'

type PDFDocumentType = InstanceType<typeof PDFDocument>

export interface PdfTableColumn {
  header: string
  width: number
  align?: 'left' | 'right' | 'center'
}

export interface PdfCompanyInfo {
  companyName: string
  subtitle?: string
}

export interface PdfDocumentMeta {
  title: string
  reference?: string
  dateLabel?: string
  partyLines?: string[]
  footerNote?: string
}

const PAGE_MARGIN = 40
const FOOTER_Y = 780

export function createPdfDocument(): PDFDocumentType {
  const doc = new PDFDocument({ size: 'A4', margin: PAGE_MARGIN, bufferPages: true })
  registerPdfFonts(doc)
  return doc
}

export function pdfToBuffer(doc: PDFDocumentType): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    doc.on('data', (chunk: Buffer) => chunks.push(chunk))
    doc.on('end', () => resolve(Buffer.concat(chunks)))
    doc.on('error', reject)
    doc.end()
  })
}

export function drawDocumentHeader(
  doc: PDFDocumentType,
  company: PdfCompanyInfo,
  meta: PdfDocumentMeta,
) {
  doc.fontSize(16).font('Helvetica-Bold').text(company.companyName, PAGE_MARGIN, PAGE_MARGIN)
  if (company.subtitle) {
    doc.fontSize(9).font('Helvetica').fillColor('#666666').text(company.subtitle, PAGE_MARGIN, doc.y + 2)
    doc.fillColor('#000000')
  }
  doc.moveDown(0.5)
  doc.fontSize(14).font('Helvetica-Bold').text(meta.title)
  if (meta.reference) {
    doc.fontSize(10).font('Helvetica').text(`Reference: ${meta.reference}`)
  }
  if (meta.dateLabel) {
    doc.fontSize(10).text(meta.dateLabel)
  }
  if (meta.partyLines?.length) {
    doc.moveDown(0.3)
    for (const line of meta.partyLines) {
      doc.fontSize(10).font(pickFont(line)).text(line)
    }
  }
  doc.moveDown(0.8)
}

export function drawTable(
  doc: PDFDocumentType,
  columns: PdfTableColumn[],
  rows: string[][],
  startY?: number,
): number {
  let y = startY ?? doc.y
  const tableWidth = columns.reduce((sum, c) => sum + c.width, 0)
  const rowHeight = 18
  const headerHeight = 20

  const drawHeader = () => {
    let x = PAGE_MARGIN
    doc.fontSize(8).font('Helvetica-Bold')
    for (const col of columns) {
      doc.rect(x, y, col.width, headerHeight).fillAndStroke('#f0f0f0', '#cccccc')
      doc.fillColor('#000000').text(col.header, x + 4, y + 5, {
        width: col.width - 8,
        align: col.align ?? 'left',
        lineBreak: false,
      })
      x += col.width
    }
    y += headerHeight
  }

  drawHeader()
  doc.font('Helvetica').fontSize(8)

  for (const row of rows) {
    if (y > FOOTER_Y - rowHeight) {
      doc.addPage()
      y = PAGE_MARGIN
      drawHeader()
    }
    let x = PAGE_MARGIN
    for (let i = 0; i < columns.length; i++) {
      const col = columns[i]
      doc.rect(x, y, col.width, rowHeight).stroke('#dddddd')
      const cell = row[i] ?? ''
      doc.font(pickFont(cell)).text(cell, x + 4, y + 4, {
        width: col.width - 8,
        align: col.align ?? 'left',
        lineBreak: false,
      })
      x += col.width
    }
    y += rowHeight
  }

  void tableWidth
  return y
}

export function drawTotalsByCurrency(
  doc: PDFDocumentType,
  totals: Array<{ code: string; amount: string; label?: string }>,
  startY: number,
) {
  let y = startY + 12
  doc.fontSize(10).font('Helvetica-Bold').text('Totals by Currency', PAGE_MARGIN, y)
  y += 16
  doc.font('Helvetica').fontSize(9)
  for (const t of totals) {
    doc.text(`${t.label ? `${t.label}: ` : ''}${t.code} ${t.amount}`, PAGE_MARGIN, y)
    y += 14
  }
  return y
}

export function drawDocumentFooter(doc: PDFDocumentType, note?: string) {
  const generated = new Date().toISOString().replace('T', ' ').slice(0, 19)
  doc.fontSize(8).font('Helvetica').fillColor('#666666')
  doc.text(`Generated: ${generated}`, PAGE_MARGIN, FOOTER_Y, { align: 'left' })
  if (note) {
    doc.text(note, PAGE_MARGIN, FOOTER_Y + 12, { width: 515 })
  }
  doc.fillColor('#000000')
}

export async function getCompanyInfo(prisma: import('@prisma/client').PrismaClient): Promise<PdfCompanyInfo> {
  const settings = await prisma.appSetting.findMany({
    where: { key: { in: ['companyName', 'turkeyOffice', 'lebanonOffice'] } },
  })
  const map = new Map(settings.map((s) => [s.key, s.value]))
  const companyName = typeof map.get('companyName') === 'string'
    ? (map.get('companyName') as string)
    : 'SKY CARGO SERVICES'
  const turkey = typeof map.get('turkeyOffice') === 'string' ? (map.get('turkeyOffice') as string) : ''
  const lebanon = typeof map.get('lebanonOffice') === 'string' ? (map.get('lebanonOffice') as string) : ''
  const subtitle = [turkey, lebanon].filter(Boolean).join(' · ')
  return { companyName, subtitle: subtitle || 'AIR · SEA · LOGISTICS' }
}
