import { existsSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
export const { PrismaClient } = require('@prisma/client')

export function parseEnvFile(file) {
  const out = {}
  if (!existsSync(file)) return out
  for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line)
    if (!m || line.trim().startsWith('#')) continue
    out[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2')
  }
  return out
}

export function fail(message) {
  console.error(`\nSTOPPED: ${message}\n`)
  process.exit(1)
}

/** The confirmed STAGING database from .env.staging, or stop. Same rules as the setup script and the seeds. */
export function stagingConnection() {
  const cfg = parseEnvFile('.env.staging')
  if (!cfg.DATABASE_URL || /PASTE_/.test(cfg.DATABASE_URL)) fail('.env.staging has no DATABASE_URL. Run: node scripts/staging/setup-database.mjs --init')
  const url = new URL(cfg.DATABASE_URL)
  const host = url.hostname.toLowerCase()
  // ALLOW_LOCAL_DATABASE=true exists only to rehearse these scripts on a throw-away local database; never set it for the real staging.
  if (/^(localhost|127\.|0\.0\.0\.0|\[?::1\]?$)/.test(host) && process.env.ALLOW_LOCAL_DATABASE !== 'true') fail('This is a database on this computer, not the hosted staging database.')
  if (host !== (cfg.STAGING_DATABASE_HOST ?? '').trim().toLowerCase()) fail('STAGING_DATABASE_HOST must equal the host of DATABASE_URL exactly.')
  const local = /^(localhost|127\.|0\.0\.0\.0|\[?::1\]?$)/.test(host)
  if (!local && !url.searchParams.has('sslmode')) url.searchParams.set('sslmode', 'require')
  // A hosted pooler refuses a crowd of connections: these tools use only a few.
  for (const [k, v] of [['connection_limit', '3'], ['pool_timeout', '60'], ['connect_timeout', '30']]) if (!url.searchParams.has(k)) url.searchParams.set(k, v)
  return { url: url.toString(), host, database: decodeURIComponent(url.pathname.slice(1)) }
}

export async function publicTables(prisma) {
  const rows = await prisma.$queryRaw`SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations' ORDER BY tablename`
  return rows.map((r) => r.tablename)
}
