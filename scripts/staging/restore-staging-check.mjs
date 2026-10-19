#!/usr/bin/env node
/**
 * Restore drill: restores a staging backup into a SCRATCH database on THIS computer (never the live staging database),
 * compares every table's row count with the manifest, runs the data checks, then drops the scratch database.
 *   node scripts/staging/restore-staging-check.mjs backups/staging/<time>
 * The local Postgres is the isolated test server: its password is ISOLATED_PG_PASSWORD in the git-ignored .env.isolated.
 */
import { spawnSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { PrismaClient, fail, parseEnvFile, publicTables } from './_common.mjs'

const dir = process.argv[2]
if (!dir || !existsSync(`${dir}/manifest.json`)) fail('Give the backup folder, for example: backups/staging/2026-10-18T10-00-00-000Z')
const manifest = JSON.parse(readFileSync(`${dir}/manifest.json`, 'utf8'))
const iso = parseEnvFile('.env.isolated')
if (!iso.ISOLATED_PG_PASSWORD) fail('Add ISOLATED_PG_PASSWORD=<password of the local isolated Postgres> to .env.isolated.')
const port = iso.ISOLATED_PG_PORT ?? '5433'
const SCRATCH = 'ship_erp_staging_restore_check'
const base = `postgresql://postgres:${encodeURIComponent(iso.ISOLATED_PG_PASSWORD)}@127.0.0.1:${port}`

const admin = new PrismaClient({ datasources: { db: { url: `${base}/postgres` } } })
await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${SCRATCH}" WITH (FORCE)`)
await admin.$executeRawUnsafe(`CREATE DATABASE "${SCRATCH}"`)
const scratchUrl = `${base}/${SCRATCH}`
const sh = (label, cmd, args, extra = {}) => {
  console.log(`== ${label}`)
  const r = spawnSync(cmd, args, { env: { ...process.env, DATABASE_URL: scratchUrl, ...extra }, shell: process.platform === 'win32', stdio: 'inherit' })
  return r.status === 0
}
let ok = sh('Creating the schema in the scratch database', 'npx', ['prisma', 'migrate', 'deploy'])

if (ok) {
  const scratch = new PrismaClient({ datasources: { db: { url: scratchUrl } } })
  const tables = await publicTables(scratch)
  // Load without checking links between tables (they are checked by the data checks afterwards).
  await scratch.$transaction(
    async (tx) => {
      await tx.$executeRawUnsafe('SET LOCAL session_replication_role = replica')
      // The migrations already created the built-in expense categories: empty the scratch tables so the backup is loaded as it was.
      await tx.$executeRawUnsafe(`TRUNCATE TABLE ${tables.map((x) => `"${x}"`).join(', ')} RESTART IDENTITY CASCADE`)
      for (const table of Object.keys(manifest.tables)) {
        if (!tables.includes(table)) throw new Error(`The scratch schema has no table ${table}`)
        const lines = readFileSync(`${dir}/${table}.jsonl`, 'utf8').split('\n').filter(Boolean)
        for (let i = 0; i < lines.length; i += 500) {
          const batch = '[' + lines.slice(i, i + 500).join(',') + ']'
          await tx.$executeRawUnsafe(`INSERT INTO "${table}" SELECT * FROM json_populate_recordset(null::"${table}", $1::json)`, batch)
        }
      }
    },
    { timeout: 120_000 },
  )
  let mismatches = 0
  for (const [table, expected] of Object.entries(manifest.tables)) {
    const [{ n }] = await scratch.$queryRawUnsafe(`SELECT count(*)::int AS n FROM "${table}"`)
    if (n !== expected) {
      mismatches++
      console.error(`MISMATCH ${table}: backup ${expected}, restored ${n}`)
    }
  }
  console.log(`Row counts compared for ${Object.keys(manifest.tables).length} tables: ${mismatches === 0 ? 'all equal' : mismatches + ' differ'}.`)
  ok = mismatches === 0
  await scratch.$disconnect()
}
if (ok) ok = sh('Running the data checks on the restored copy', 'npx', ['tsx', 'server/src/scripts/data-checks.ts'], { NODE_ENV: 'development', APP_ENV: 'development', JWT_SECRET: randomBytes(36).toString('base64url') })
await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${SCRATCH}" WITH (FORCE)`)
await admin.$disconnect()
if (!ok) fail('The restore drill FAILED (scratch database dropped).')
console.log('\nRESTORE DRILL PASSED (scratch database dropped).')
