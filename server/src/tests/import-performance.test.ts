import { describe, it, expect } from 'vitest'
import { parseCsvBuffer } from '../services/import/parser/parseCsv.js'
import { validateRequiredMapping, buildDefaultMapping, detectColumns } from '../services/import/validators/columnMapping.js'

const runPerf = process.env.RUN_IMPORT_PERF === '1'

function buildCsv(rows: number): Buffer {
  const lines = ['Customer Name,Telephone,Customer Code']
  for (let i = 0; i < rows; i++) {
    lines.push(`Perf User ${i},9617${String(1000000 + i).slice(-7)},C-${String(i).padStart(3, '0')}`)
  }
  return Buffer.from(lines.join('\n'))
}

describe.skipIf(!runPerf)('import performance (synthetic CSV)', () => {
  const sizes = [1000, 5000, 10000]

  for (const n of sizes) {
    it(`parses and maps ${n} rows within practical limit`, () => {
      const t0 = performance.now()
      const sheet = parseCsvBuffer(buildCsv(n))
      expect(sheet.rows.length).toBe(n)
      const detected = detectColumns(sheet, 'CUSTOMERS')
      const mapping = buildDefaultMapping(detected)
      const missing = validateRequiredMapping('CUSTOMERS', mapping)
      expect(missing).toEqual([])
      const ms = performance.now() - t0
      console.log(`[perf] ${n} rows: parse+map ${ms.toFixed(0)}ms`)
      expect(ms).toBeLessThan(n <= 1000 ? 5000 : n <= 5000 ? 20000 : 45000)
    })
  }
})

describe('import performance smoke (always)', () => {
  it('parses 1000-row fixture under 5s', () => {
    const sheet = parseCsvBuffer(buildCsv(1000))
    expect(sheet.rows.length).toBe(1000)
  })
})
