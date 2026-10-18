import { existsSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import type PDFDocument from 'pdfkit'

type PDFDocumentType = InstanceType<typeof PDFDocument>

const ARABIC_RE = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF]/

let arabicFontPath: string | null = null

function resolveArabicFontPath(): string | null {
  if (arabicFontPath !== null) return arabicFontPath
  const here = dirname(fileURLToPath(import.meta.url))
  const candidates = [
    resolve(here, '../../../assets/fonts/NotoSansArabic-Regular.ttf'),
    resolve(process.cwd(), 'assets/fonts/NotoSansArabic-Regular.ttf'),
    resolve(process.cwd(), 'server/assets/fonts/NotoSansArabic-Regular.ttf'),
  ]
  for (const path of candidates) {
    if (existsSync(path)) {
      arabicFontPath = path
      return path
    }
  }
  arabicFontPath = ''
  return null
}

export function registerPdfFonts(doc: PDFDocumentType): void {
  const path = resolveArabicFontPath()
  if (path) {
    doc.registerFont('NotoArabic', path)
    doc.registerFont('NotoArabic-Bold', path)
  }
}

export function containsArabic(text: string): boolean {
  return ARABIC_RE.test(text)
}

export function pickFont(text: string, bold = false): string {
  if (containsArabic(text) && resolveArabicFontPath()) {
    return bold ? 'NotoArabic-Bold' : 'NotoArabic'
  }
  return bold ? 'Helvetica-Bold' : 'Helvetica'
}
