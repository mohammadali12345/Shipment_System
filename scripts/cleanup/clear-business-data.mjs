#!/usr/bin/env node
/**
 * Go-live clean-up: removes the business (mock) records from ONE database and keeps the system configured.
 *
 *   node scripts/cleanup/clear-business-data.mjs --target hosted|copy [--keep keep.json] [--backup backups/staging/<time>]
 *        with no --confirm it only prints the plan and changes nothing
 *        --confirm "DELETE BUSINESS DATA IN <hosted|copy>" carries it out
 *
 * hosted = the database of .env.staging. Only after the owner's separate yes to the printed list.
 * copy   = a local copy made by make-local-copy.mjs (CLEANUP_COPY_URL).
 * keep.json: { "customers": ["S-300"], "merchants": ["M-007"], "employees": ["EMP-005"], "drivers": [] }
 *   Kept people keep their code, name, phone and settings. Their orders, goods and money are removed: they start at zero.
 *
 * Safety: every table must be listed below, or it stops. Carrying it out needs a backup whose rows equal the database
 * row for row. Everything runs in ONE transaction with the tables locked; any failed check undoes all of it.
 */
import { existsSync, readFileSync } from 'node:fs'
import { PrismaClient, fail, publicTables, stagingConnection } from '../staging/_common.mjs'

// Children before parents.
const EMPTY = [
  'whatsapp_notifications', 'payment_notices', 'import_issues', 'import_jobs', 'depot_batch_lines', 'depot_batches', 'depot_checks', 'depot_issues',
  'goods_return_settlements', 'goods_returns', 'goods_cost_adjustments', 'driver_shortage_actions',
  'ledger_entries', 'financial_reversals', 'cashbox_day_closes', 'cash_counts', 'cash_movements', 'settlements', 'transfers', 'handovers', 'collections',
  'invoice_voids', 'invoices', 'expenses', 'deliveries', 'shipments', 'receiving_lines', 'receivings', 'loads', 'merchant_orders', 'customer_orders',
  'customer_exceptions', 'customer_pricing_exceptions', 'audit_logs', 'user_sessions',
]
const PEOPLE = { customers: 'customer_id', merchants: 'merchant_id', employees: 'employee_id', drivers: 'driver_id' }
const PARTLY = ['accounts', 'driver_areas', 'number_sequences', ...Object.keys(PEOPLE)]
const KEEP = ['users', 'currencies', 'areas', 'goods_types', 'airports_ports', 'pricing_rules', 'expense_categories', 'app_settings', 'import_mapping_templates']
const GUARDS = [
  ['invoices', 'invoices_no_update_delete'], ['invoice_voids', 'invoice_voids_no_update_delete'],
  ['ledger_entries', 'ledger_entries_no_change_delete'], ['audit_logs', 'audit_logs_no_update_delete'],
]
const SESSION_NOISE = new Set(['user_sessions', 'users']) // change with every sign-in

const arg = (name) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : undefined }
const target = arg('target')
let url
if (target === 'hosted') url = stagingConnection().url
else if (target === 'copy') {
  url = process.env.CLEANUP_COPY_URL ?? ''
  if (!/^postgresql:\/\/[^/]*@127\.0\.0\.1:\d+\/[a-z0-9_]+_cleanup_rehearsal(\?|$)/.test(url)) fail('CLEANUP_COPY_URL must be a local database named ..._cleanup_rehearsal.')
} else fail('Give --target hosted or --target copy.')
const phrase = `DELETE BUSINESS DATA IN ${target}`
const confirm = arg('confirm')
if (confirm !== undefined && confirm !== phrase) fail(`The confirmation must be exactly: ${phrase}`)

const keep = { customers: [], merchants: [], employees: [], drivers: [] }
if (arg('keep')) {
  const given = JSON.parse(readFileSync(arg('keep'), 'utf8'))
  for (const [k, v] of Object.entries(given)) {
    if (!(k in keep) || !Array.isArray(v)) fail(`keep file: unknown list "${k}"`)
    keep[k] = v
  }
}

const prisma = new PrismaClient({ datasources: { db: { url } } })
const stop = async (m) => { await prisma.$disconnect(); fail(m) }
const tables = await publicTables(prisma)
const known = [...EMPTY, ...PARTLY, ...KEEP]
const unknown = tables.filter((t) => !known.includes(t))
const missing = known.filter((t) => !tables.includes(t))
if (unknown.length || missing.length) await stop(`This tool does not match the database. Not listed: ${unknown.join(', ') || 'none'}. Missing: ${missing.join(', ') || 'none'}.`)

const count = async (db, t) => (await db.$queryRawUnsafe(`SELECT count(*)::int AS n FROM "${t}"`))[0].n
const rowsOf = async (db, t) => (await db.$queryRawUnsafe(`SELECT row_to_json(t)::text AS j FROM "${t}" t`)).map((r) => r.j).sort()

/** Ids of the people who stay: the named codes, plus every driver a login points at. */
async function keptPeople(db) {
  const out = {}
  for (const t of Object.keys(PEOPLE)) {
    const linked = t === 'drivers' ? 'OR id IN (SELECT driver_id FROM users WHERE driver_id IS NOT NULL)' : ''
    const rows = await db.$queryRawUnsafe(`SELECT id::text, code, name FROM "${t}" WHERE code = ANY($1::text[]) ${linked} ORDER BY code`, keep[t])
    const lost = keep[t].filter((c) => !rows.some((r) => r.code === c))
    if (lost.length) throw new Error(`keep file: no ${t} with code ${lost.join(', ')}`)
    out[t] = rows
  }
  const logins = await db.$queryRawUnsafe(`SELECT name FROM users WHERE customer_id IS NOT NULL AND NOT (customer_id::text = ANY($1::text[]))`, out.customers.map((r) => r.id))
  if (logins.length) throw new Error(`${logins.length} customer login(s) belong to customers that would be deleted. Decide on them first.`)
  return out
}

const kept = await keptPeople(prisma).catch((e) => stop(e.message))
console.log(`\nTARGET: ${target}\n\nDELETED COMPLETELY`)
for (const t of EMPTY) { const n = await count(prisma, t); if (n) console.log(`  ${t}: ${n}`) }
console.log('\nPEOPLE')
for (const t of Object.keys(PEOPLE)) {
  const all = await prisma.$queryRawUnsafe(`SELECT code, name FROM "${t}" ORDER BY code`)
  const stay = new Set(kept[t].map((r) => r.code))
  console.log(`  ${t}: delete ${all.length - stay.size}, keep ${stay.size}`)
  for (const r of all) console.log(`    ${stay.has(r.code) ? 'KEEP  ' : 'delete'} ${r.code}  ${r.name}`)
}
console.log('\nKEPT UNCHANGED')
for (const t of KEEP) console.log(`  ${t}: ${await count(prisma, t)}`)
console.log('  cashboxes (balances become 0.00)\n\nAlso: numbers restart, and everybody has to sign in again.\n')

if (!confirm) {
  await prisma.$disconnect()
  console.log('PLAN ONLY. Nothing was changed.')
  process.exit(0)
}

const backup = arg('backup')
if (!backup || !existsSync(`${backup}/manifest.json`)) await stop('Carrying it out needs --backup <folder of a fresh backup>.')

try {
  await prisma.$transaction(async (tx) => {
    const run = (q, ...p) => tx.$executeRawUnsafe(q, ...p)
    await run(`SET LOCAL lock_timeout = '15s'`)
    await run(`SET LOCAL ship_erp.maintenance = 'on'`)
    await run(`SET LOCAL timezone = 'UTC'`) // times written as in the backup, so rows compare letter for letter
    await run(`LOCK TABLE ${tables.map((t) => `"${t}"`).join(', ')} IN EXCLUSIVE MODE`)

    // The backup must hold exactly what is about to be deleted.
    for (const t of tables) {
      if (SESSION_NOISE.has(t)) continue
      const file = `${backup}/${t}.jsonl`
      const saved = existsSync(file) ? readFileSync(file, 'utf8').split('\n').filter(Boolean).sort() : null
      const now = await rowsOf(tx, t)
      if (!saved || saved.length !== now.length || saved.some((r, i) => r !== now[i])) throw new Error(`The backup is not the same as the database now (${t}). Take a new backup.`)
    }

    const people = await keptPeople(tx)
    const ids = Object.fromEntries(Object.entries(people).map(([t, rows]) => [t, rows.map((r) => r.id)]))
    const stays = async () => {
      const out = {}
      for (const t of KEEP) out[t] = (await rowsOf(tx, t)).join('\n')
      out.cashboxes = JSON.stringify(await tx.$queryRawUnsafe(`SELECT row_to_json(a)::text AS j FROM accounts a WHERE type = 'INTERNAL' ORDER BY id`))
      for (const t of Object.keys(PEOPLE)) out[t] = JSON.stringify(await tx.$queryRawUnsafe(`SELECT row_to_json(p)::text AS j FROM "${t}" p WHERE id::text = ANY($1::text[]) ORDER BY id`, ids[t]))
      return out
    }
    const before = await stays()

    for (const [t, g] of GUARDS.slice(0, 2)) await run(`ALTER TABLE ${t} DISABLE TRIGGER ${g}`)
    for (const t of EMPTY) {
      if (t === 'ledger_entries') {
        // A reversal points at the entry it cancels, so the newest layer goes first.
        while ((await count(tx, t)) > 0) {
          const n = await run(`DELETE FROM ledger_entries l WHERE NOT EXISTS (SELECT 1 FROM ledger_entries r WHERE r.reverses_entry_id = l.id)`)
          if (n === 0) throw new Error('The money entries point at each other in a circle.')
        }
      } else await run(`DELETE FROM "${t}"`)
    }
    for (const [t, g] of GUARDS.slice(0, 2)) await run(`ALTER TABLE ${t} ENABLE TRIGGER ${g}`)

    const ownerKept = Object.entries(PEOPLE).map(([t, col], i) => `${col}::text = ANY($${i + 1}::text[])`).join(' OR ')
    await run(`DELETE FROM accounts WHERE type <> 'INTERNAL' AND NOT COALESCE(${ownerKept}, false)`, ...Object.keys(PEOPLE).map((t) => ids[t]))
    await run(`DELETE FROM driver_areas WHERE NOT (driver_id::text = ANY($1::text[]))`, ids.drivers)
    for (const t of Object.keys(PEOPLE)) await run(`DELETE FROM "${t}" WHERE NOT (id::text = ANY($1::text[]))`, ids[t])

    // Numbers restart; for people they continue after the highest kept code of the same prefix. (New customers skip used codes by themselves.)
    await run('UPDATE number_sequences SET last_value = 0')
    for (const [key, t] of [['merchant', 'merchants'], ['employee', 'employees'], ['driver', 'drivers']]) {
      await run(`UPDATE number_sequences s SET last_value = COALESCE((SELECT max(substr(p.code, length(s.prefix) + 1)::int) FROM "${t}" p
        WHERE left(p.code, length(s.prefix)) = s.prefix AND substr(p.code, length(s.prefix) + 1) ~ '^[0-9]{1,8}$'), 0) WHERE s.entity_key = '${key}'`)
    }

    for (const t of EMPTY) if (await count(tx, t)) throw new Error(`${t} is not empty`)
    for (const t of Object.keys(PEOPLE)) if ((await count(tx, t)) !== ids[t].length) throw new Error(`${t}: wrong number of people left`)
    const after = await stays()
    for (const k of Object.keys(before)) if (before[k] !== after[k]) throw new Error(`${k} changed, but must stay as it was`)
    for (const [t, g] of GUARDS) {
      const [r] = await tx.$queryRawUnsafe(`SELECT tgenabled::text AS e FROM pg_trigger WHERE tgrelid = '${t}'::regclass AND tgname = '${g}'`)
      if (r?.e !== 'O') throw new Error(`The protection of ${t} is not on`)
    }
  }, { timeout: 300_000, maxWait: 30_000 })
} catch (e) {
  await stop(`${e.message}\nEverything was undone. Nothing was deleted.`)
}
console.log('DONE. All checks passed. Rows now:')
for (const t of tables) { const n = await count(prisma, t); if (n) console.log(`  ${t}: ${n}`) }
await prisma.$disconnect()
