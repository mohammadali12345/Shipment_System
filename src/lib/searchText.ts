/**
 * One spelling for searching: Arabic letter forms, Arabic digits, Turkish letters and accents.
 * Server copy (also used in SQL): `server/src/utils/searchText.ts`.
 */
const FROM = 'أإآٱىیئةکؤ٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹İIıçÇşŞğĞüÜöÖéÉèÈêÊëËàÀâÂîÎïÏôÔûÛùÙ'
const TO = 'ااااييي' + 'هكو' + '0123456789' + '0123456789' + 'iiiccssgguuooeeeeeeeeaaaaiiiioouuuu'
const REMOVED = 'ـًٌٍَُِّْٰٕٓٔ‎‏'
const MAP = new Map([...FROM].map((ch, i) => [ch, TO[i]]))

/** The folded text, and for each folded character its position in the original (so a match can be marked). */
export function foldWithPositions(text: string): { folded: string; at: number[] } {
  let folded = ''
  const at: number[] = []
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (REMOVED.includes(ch)) continue
    folded += (MAP.get(ch) ?? ch.toLowerCase())[0]
    at.push(i)
  }
  return { folded, at }
}

export const foldText = (text: string) => foldWithPositions(text).folded.replace(/\s+/g, ' ').trim()

export const hasArabic = (text: string) => /[؀-ۿ]/.test(text)
