import { PrismaClient } from '@prisma/client'
import { config as loadEnv } from 'dotenv'
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

// globalSetup runs in the main Vitest process before any worker (setupFiles run in workers),
// so we must load .env ourselves here — it is not yet loaded when this function runs.
const _dir = resolve(fileURLToPath(import.meta.url), '..')
const _rootEnv = resolve(_dir, '../../../.env')
const _localEnv = resolve(_dir, '../../.env')
if (existsSync(_rootEnv)) loadEnv({ path: _rootEnv })
else if (existsSync(_localEnv)) loadEnv({ path: _localEnv })

/**
 * Safety guard for every write-based test run.
 * Integration tests create and change records, so they may only ever run against the isolated
 * test database. This checks the REAL connection (not just the URL text) and refuses otherwise.
 */
export async function setup() {
  if (process.env.RUN_DB_INTEGRATION !== '1') return
  const url = process.env.DATABASE_URL ?? ''
  let urlName = ''
  let urlPort = ''
  try {
    const u = new URL(url)
    urlName = u.pathname.replace(/^\//, '').split('?')[0]
    urlPort = u.port
  } catch {
    throw new Error('Write-based tests refused: DATABASE_URL is missing or not readable.')
  }
  // On this computer the real database is on 5432, the isolated test copy on 5433, and the dev copy on 5434.
  // In CI the service has its own port, so there only the name rule applies (the real database is never named *_test or *_dev).
  const portOk = urlPort === '5433' || urlPort === '5434' || process.env.CI === 'true'
  if (!/(_(test|dev))$/.test(urlName) || !portOk) {
    throw new Error(
      `Write-based tests refused: DATABASE_URL must point to an isolated database (name ending in _test or _dev, port 5433 or 5434). Got database "${urlName}" on port "${urlPort}".`,
    )
  }
  const prisma = new PrismaClient()
  try {
    const rows = await prisma.$queryRaw<Array<{ db: string; port: number | null }>>`SELECT current_database() AS db, inet_server_port() AS port`
    const db = rows[0]?.db ?? ''
    const port = Number(rows[0]?.port ?? 0)
    if (!/(_(test|dev))$/.test(db) || (port !== 5433 && port !== 5434 && process.env.CI !== 'true')) {
      throw new Error(`Write-based tests refused: the live connection is database "${db}" on port ${port}, not an isolated test/dev database.`)
    }
  } finally {
    await prisma.$disconnect()
  }
}

export async function teardown() {
  if (process.env.RUN_DB_INTEGRATION !== '1') return
  // Prisma's native query engine keeps UV handles alive after $disconnect().
  // Force-exit the main process once all fork results have been reported via IPC.
  process.exit(process.exitCode ?? 0)
}
