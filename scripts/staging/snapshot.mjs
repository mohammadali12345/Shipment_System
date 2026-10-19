#!/usr/bin/env node
/**
 * A fingerprint of the STAGING data (row counts of every table, ledger totals, cashbox balances), read only. Run it
 * before and after a restart or redeploy and compare: nothing may change.
 *   node scripts/staging/snapshot.mjs [file.json]      (writes the fingerprint; with no file name it just prints it)
 *   node scripts/staging/snapshot.mjs compare a.json b.json
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { PrismaClient, fail, publicTables, stagingConnection } from './_common.mjs'

if (process.argv[2] === 'compare') {
  const a = JSON.parse(readFileSync(process.argv[3], 'utf8'))
  const b = JSON.parse(readFileSync(process.argv[4], 'utf8'))
  const diffs = []
  for (const k of new Set([...Object.keys(a.tables), ...Object.keys(b.tables)])) if (a.tables[k] !== b.tables[k]) diffs.push(`${k}: ${a.tables[k]} -> ${b.tables[k]}`)
  for (const k of ['ledgerDebit', 'ledgerCredit']) if (a[k] !== b[k]) diffs.push(`${k}: ${a[k]} -> ${b[k]}`)
  if (JSON.stringify(a.cashboxes) !== JSON.stringify(b.cashboxes)) diffs.push('cashbox balances differ')
  console.log(diffs.length ? `DIFFERENT:\n  ${diffs.join('\n  ')}` : `IDENTICAL: ${Object.keys(a.tables).length} tables, ${Object.values(a.tables).reduce((x, y) => x + y, 0)} rows, ledger and cashboxes unchanged.`)
  process.exit(diffs.length ? 1 : 0)
}

const conn = stagingConnection()
const prisma = new PrismaClient({ datasources: { db: { url: conn.url } } })
const tables = {}
for (const t of await publicTables(prisma)) {
  if (t === 'user_sessions' || t === 'audit_logs') continue // these change with every sign-in
  tables[t] = (await prisma.$queryRawUnsafe(`SELECT count(*)::int AS n FROM "${t}"`))[0].n
}
const [sums] = await prisma.$queryRaw`SELECT COALESCE(SUM(debit),0)::text AS d, COALESCE(SUM(credit),0)::text AS c FROM ledger_entries`
const boxes = await prisma.$queryRaw`SELECT a.label, (COALESCE(SUM(l.debit),0) - COALESCE(SUM(l.credit),0))::text AS balance FROM accounts a LEFT JOIN ledger_entries l ON l.account_id = a.id WHERE a.type = 'INTERNAL' GROUP BY a.label ORDER BY a.label`
const snap = { at: new Date().toISOString(), tables, ledgerDebit: sums.d, ledgerCredit: sums.c, cashboxes: boxes }
await prisma.$disconnect()
if (process.argv[2]) {
  writeFileSync(process.argv[2], JSON.stringify(snap, null, 2))
  console.log(`Snapshot saved: ${Object.keys(tables).length} tables, ${Object.values(tables).reduce((x, y) => x + y, 0)} rows, ledger debit ${snap.ledgerDebit} credit ${snap.ledgerCredit}.`)
} else console.log(JSON.stringify(snap, null, 2))
