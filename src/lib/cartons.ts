/** Carton numbers as people write them: [4,5,6,9] ⇄ "4-6, 9". */
export function formatCartons(numbers: number[]): string {
  const sorted = [...new Set(numbers)].sort((a, b) => a - b)
  const parts: string[] = []
  for (let i = 0; i < sorted.length; i++) {
    const from = sorted[i]
    while (sorted[i + 1] === sorted[i] + 1) i++
    parts.push(from === sorted[i] ? `${from}` : `${from}-${sorted[i]}`)
  }
  return parts.join(', ')
}

/** Returns null when the text is not a list of carton numbers inside the allowed range. */
export function parseCartons(text: string, range: { from: number; to: number }): number[] | null {
  const out = new Set<number>()
  for (const part of text.replace(/\s*[-–]\s*/g, '-').split(/[,;\s]+/).filter(Boolean)) {
    const m = /^#?(\d+)(?:-#?(\d+))?$/.exec(part)
    if (!m) return null
    const a = Number(m[1]), b = Number(m[2] ?? m[1])
    if (a > b || a < range.from || b > range.to) return null
    for (let n = a; n <= b; n++) out.add(n)
  }
  return [...out].sort((x, y) => x - y)
}

export const rangeLabel = (r: { from: number; to: number }) => (r.from === r.to ? `#${r.from}` : `#${r.from}–#${r.to}`)
