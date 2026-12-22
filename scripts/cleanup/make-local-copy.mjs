#!/usr/bin/env node
/**
 * Loads a backup (backups/staging/<time>) into a database on THIS computer, to rehearse the clean-up or to prove a backup.
 *   CLEANUP_COPY_URL=postgresql://postgres@127.0.0.1:5437/<name>_cleanup_rehearsal node scripts/cleanup/make-local-copy.mjs <backup folder>
 * The database is dropped and made again each time; only names ending in _cleanup_rehearsal on 127.0.0.1 are accepted.
 */
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { PrismaClient, fail, publicTables } from '../staging/_common.mjs'

const dir = process.argv[2]
if (!dir || !existsSync(`${dir}/manifest.json`)) fail('Give the backup folder.')
const url = process.env.CLEANUP_COPY_URL ?? ''
const m = /^(postgresql:\/\/[^/]*@127\.0\.0\.1:\d+)\/([a-z0-9_]+_cleanup_rehearsal)$/.exec(url)
if (!m) fail('CLEANUP_COPY_URL must be a local database named ..._cleanup_rehearsal.')

const admin = new PrismaClient({ datasources: { db: { url: `${m[1]}/postgres` } } })
await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${m[2]}" WITH (FORCE)`)
await admin.$executeRawUnsafe(`CREATE DATABASE "${m[2]}"`)
// The hosted database writes times in UTC; do the same here so rows can be compared letter for letter.
await admin.$executeRawUnsafe(`ALTER DATABASE "${m[2]}" SET timezone TO 'UTC'`)
await admin.$disconnect()
if (spawnSync('npx', ['prisma', 'migrate', 'deploy'], { env: { ...process.env, DATABASE_URL: url }, shell: process.platform === 'win32', stdio: 'ignore' }).status !== 0) fail('Making the tables failed.')

const db = new PrismaClient({ datasources: { db: { url } } })
const tables = await publicTables(db)
const saved = Object.keys(JSON.parse(readFileSync(`${dir}/manifest.json`, 'utf8')).tables)
const read = (t) => readFileSync(`${dir}/${t}.jsonl`, 'utf8').split('\n').filter(Boolean)
await db.$transaction(async (tx) => {
  await tx.$executeRawUnsafe('SET LOCAL session_replication_role = replica')
  await tx.$executeRawUnsafe(`TRUNCATE TABLE ${tables.map((t) => `"${t}"`).join(', ')} CASCADE`)
  for (const t of saved) await tx.$executeRawUnsafe(`INSERT INTO "${t}" SELECT * FROM json_populate_recordset(null::"${t}", $1::json)`, `[${read(t).join(',')}]`)
}, { timeout: 120_000 })
for (const t of saved) {
  const now = (await db.$queryRawUnsafe(`SELECT row_to_json(t)::text AS j FROM "${t}" t`)).map((r) => r.j).sort()
  const was = read(t).sort()
  if (now.length !== was.length || now.some((r, i) => r !== was[i])) { await db.$disconnect(); fail(`${t} differs from the backup.`) }
}
await db.$disconnect()
console.log(`COPY READY: ${saved.length} tables, every row equal to the backup.`)
