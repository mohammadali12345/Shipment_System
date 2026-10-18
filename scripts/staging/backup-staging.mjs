#!/usr/bin/env node
/**
 * Backup of the STAGING database (read only): every table as JSON lines plus a manifest with the row counts, written to
 * backups/staging/<time>/ on this computer (git-ignored). Works on the Supabase free plan (which has no automatic
 * backups) and needs no PostgreSQL client tools. Numbers and dates are kept exactly as stored.
 *   node scripts/staging/backup-staging.mjs
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { PrismaClient, publicTables, stagingConnection } from './_common.mjs'

const conn = stagingConnection()
const prisma = new PrismaClient({ datasources: { db: { url: conn.url } } })
const stamp = new Date().toISOString().replace(/[:.]/g, '-')
const dir = `backups/staging/${stamp}`
mkdirSync(dir, { recursive: true })

const tables = await publicTables(prisma)
const counts = {}
for (const table of tables) {
  // row_to_json(...)::text keeps every value exactly as the database holds it (no rounding of money).
  const rows = await prisma.$queryRawUnsafe(`SELECT row_to_json(t)::text AS j FROM "${table}" t`)
  writeFileSync(`${dir}/${table}.jsonl`, rows.map((r) => r.j).join('\n') + (rows.length ? '\n' : ''))
  counts[table] = rows.length
}
writeFileSync(`${dir}/manifest.json`, JSON.stringify({ createdAt: new Date().toISOString(), host: conn.host, database: conn.database, tables: counts }, null, 2))
await prisma.$disconnect()
const total = Object.values(counts).reduce((a, b) => a + b, 0)
console.log(`Backup written to ${dir}: ${tables.length} tables, ${total} rows. Keep it private.`)
