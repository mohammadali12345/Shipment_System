import { Prisma } from '@prisma/client'

/**
 * One spelling for searching, the same in JavaScript and in SQL: Arabic letter forms staff type either way
 * (أ إ آ → ا, ى → ي, ة → ه), Arabic and Persian digits → 0-9, Latin accents and Turkish letters → plain letters,
 * Arabic vowel marks and stretching removed. Client copy: `src/lib/searchText.ts`.
 */
const FROM = 'أإآٱىیئةکؤ٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹İIıçÇşŞğĞüÜöÖéÉèÈêÊëËàÀâÂîÎïÏôÔûÛùÙ'
const TO = 'ااااييي' + 'هكو' + '0123456789' + '0123456789' + 'iiiccssgguuooeeeeeeeeaaaaiiiioouuuu'
const REMOVED = 'ـًٌٍَُِّْٰٕٓٔ‎‏'
const MAP = new Map([...FROM].map((ch, i) => [ch, TO[i]]))

export function foldText(text: string): string {
  let out = ''
  for (const ch of text) if (!REMOVED.includes(ch)) out += MAP.get(ch) ?? ch.toLowerCase()
  return out.replace(/\s+/g, ' ').trim()
}

/** SQL version of `foldText` (characters after the end of TO are removed by `translate`). */
export const foldSql = (column: Prisma.Sql) =>
  Prisma.sql`btrim(regexp_replace(lower(translate(coalesce(${column}, ''), ${FROM + REMOVED}, ${TO})), '\\s+', ' ', 'g'))`

/** Only the digits, with Arabic and Persian digits as 0-9. */
export const digitsSql = (column: Prisma.Sql) =>
  Prisma.sql`regexp_replace(translate(coalesce(${column}, ''), '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹', '01234567890123456789'), '[^0-9]', '', 'g')`

/** The ways one phone can be typed: as is, without 00 / 0 in front, and without Lebanon's 961. */
export function phoneForms(text: string): string[] {
  if (!/^[\d\s()+./-]+$/.test(text)) return []
  const digits = text.replace(/\D/g, '')
  const bare = digits.replace(/^0+/, '')
  const local = bare.startsWith('961') && bare.length >= 10 ? bare.slice(3).replace(/^0+/, '') : bare
  return [...new Set([digits, bare, local])].filter((d) => d.length >= 3)
}
