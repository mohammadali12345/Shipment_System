/**
 * Read-only report of likely dev/test rows. Does NOT delete anything.
 * Usage: node scripts/report-dev-test-data.mjs
 * Requires DATABASE_URL (same as server).
 */
/**
 * Uses server/node_modules/pg when run from repo root:
 * node --experimental-vm-modules scripts/report-dev-test-data.mjs
 * Or: cd server && node ../scripts/report-dev-test-data.mjs (with NODE_PATH)
 */
import { createRequire } from 'module'
const require = createRequire(import.meta.url)
const pg = require('../server/node_modules/pg')

const patterns = [
  { label: 'Advance Test employees', sql: `SELECT id, name, code FROM "Employee" WHERE name ILIKE 'Advance Test%'` },
  { label: 'Test charge/payment descriptions', sql: `SELECT id, description FROM "LedgerEntry" WHERE description ILIKE '%Test %' LIMIT 50` },
  { label: 'Import smoke files', sql: `SELECT id, "fileName", "entityType", status FROM "ImportJob" ORDER BY "createdAt" DESC LIMIT 20` },
]

const url = process.env.DATABASE_URL
if (!url) {
  console.error('Set DATABASE_URL to run this report.')
  process.exit(1)
}

const client = new pg.Client({ connectionString: url })
await client.connect()

console.log('# Dev / test data report (read-only)\n')

for (const { label, sql } of patterns) {
  console.log(`## ${label}`)
  try {
    const res = await client.query(sql)
    if (res.rows.length === 0) console.log('(none)\n')
    else {
      console.table(res.rows)
      console.log('')
    }
  } catch (e) {
    console.log(`(query skipped: ${e.message})\n`)
  }
}

console.log('Safe cleanup: review rows above, then delete by id in a transaction after backup.')
console.log('Do not run destructive cleanup on production without explicit approval.')

await client.end()
