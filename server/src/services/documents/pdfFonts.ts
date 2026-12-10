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

/**
 * The words of one line in the order they are drawn, left to right. The PDF library shapes each Arabic word
 * correctly but puts the words from left to right, so an Arabic phrase would read backwards.
 */
export function visualWords(line: string): string[] {
  const words = line.split(/\s+/).filter(Boolean)
  if (!containsArabic(line)) return words
  // Arabic, or a number or sign standing beside Arabic: one right-to-left run. Latin words keep their own order.
  const latin = (w: string) => /[A-Za-z]/.test(w) && !containsArabic(w)
  const rtl = !latin(words.find((w) => containsArabic(w) || latin(w)) ?? '')
  const runs: Array<{ latin: boolean; words: string[] }> = []
  for (const w of words) {
    const last = runs[runs.length - 1]
    const isLatin = latin(w) || (!containsArabic(w) && Boolean(last?.latin ?? !rtl))
    if (last && last.latin === isLatin) last.words.push(w)
    else runs.push({ latin: isLatin, words: [w] })
  }
  const drawn = runs.map((r) => (r.latin ? r.words : [...r.words].reverse()))
  return (rtl ? drawn.reverse() : drawn).flat()
}
