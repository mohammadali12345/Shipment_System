#!/usr/bin/env node
/**
 * Shows how many database queries each main screen needs and how they overlap, against the STAGING database (read only).
 * Needs the server built first (npm run build --prefix server).
 *   node scripts/staging/profile-queries.mjs
 */
import { randomBytes } from 'node:crypto'
import { createRequire } from 'node:module'
import { stagingConnection } from './_common.mjs'

const require = createRequire(import.meta.url)
const { PrismaClient } = require('@prisma/client')
const conn = stagingConnection()
const url = new URL(conn.url)
url.searchParams.set('connection_limit', process.env.POOL ?? '10')
const prisma = new PrismaClient({ datasources: { db: { url: url.toString() } }, log: [{ emit: 'event', level: 'query' }] })
const events = []
prisma.$on('query', (e) => events.push({ at: e.timestamp.getTime(), ms: e.duration, sql: e.query.replace(/\s+/g, ' ').slice(0, 110) }))

// The services read the server settings when they are loaded: give them harmless ones (development mode, throw-away secret).
process.env.DATABASE_URL = url.toString()
process.env.JWT_SECRET = randomBytes(36).toString('base64url')
process.env.NODE_ENV = 'development'
process.env.APP_ENV = 'development'
const base = '../../server/dist/'
const { getTodayOverview, getAlerts } = await import(base + 'services/analytics/todayService.js')
const { getDashboard } = await import(base + 'services/analytics/dashboardService.js')
const { listAccounts } = await import(base + 'services/finance/financeService.js')
const { listCustomers } = await import(base + 'services/master/customerService.js')
const { listShipments } = await import(base + 'services/operations/shipmentLoadService.js')
const { listDeliveries } = await import(base + 'services/operations/deliveryService.js')
const { listDrivers } = await import(base + 'services/master/driverService.js')
const { listMerchants } = await import(base + 'services/master/merchantService.js')
const { listCollections } = await import(base + 'services/finance/financeService.js')
const { getCashSummary } = await import(base + 'services/finance/cashControlService.js')
const { ROLE_PERMISSIONS } = await import(base + 'auth/permissions.js')
const perms = ROLE_PERMISSIONS.OWNER

await prisma.$queryRaw`SELECT 1`
for (let i = 0; i < 4; i++) await prisma.$queryRaw`SELECT 1` // warm the connections
const rtt = []
for (let i = 0; i < 5; i++) {
  const s = performance.now()
  await prisma.$queryRaw`SELECT 1`
  rtt.push(performance.now() - s)
}
console.log(`one round trip to the database from this computer: ${Math.round(rtt.reduce((a, b) => a + b) / rtt.length)} ms\n`)

async function measure(label, fn) {
  events.length = 0
  const s = performance.now()
  let status = 'ok'
  try {
    await fn()
  } catch (e) {
    status = 'ERROR ' + String(e.message).slice(0, 80)
  }
  const wall = Math.round(performance.now() - s)
  // How many "waves" (groups of queries that did not overlap in time) the screen needed.
  const sorted = [...events].sort((a, b) => a.at - b.at)
  let waves = 0
  let end = 0
  for (const e of sorted) {
    if (e.at - e.ms > end) waves++
    end = Math.max(end, e.at)
  }
  console.log(`${String(wall).padStart(6)} ms  ${String(events.length).padStart(3)} queries  ~${String(waves).padStart(2)} sequential steps  ${label} ${status === 'ok' ? '' : status}`)
  return [...events]
}

const today = []
for (const [label, fn] of [
  ['listCustomers', () => listCustomers(prisma, { page: 1, pageSize: 20 })],
  ['listShipments', () => listShipments(prisma, { page: 1, pageSize: 20 })],
  ['listDeliveries', () => listDeliveries(prisma, { page: 1, pageSize: 20 })],
  ['listDrivers', () => listDrivers(prisma, { page: 1, pageSize: 20 })],
  ['listMerchants', () => listMerchants(prisma, { page: 1, pageSize: 20 })],
  ['listCollections', () => listCollections(prisma, { page: 1, pageSize: 20 })],
  ['listAccounts', () => listAccounts(prisma, { page: 1, pageSize: 20 })],
]) await measure(label, fn)
console.log('\nSlowest queries of "today":')
for (const e of [...today].sort((a, b) => b.ms - a.ms).slice(0, 6)) console.log(`  ${String(e.ms).padStart(5)} ms  ${e.sql}`)
console.log('\nMost repeated query shapes of "today":')
const shapes = new Map()
for (const e of today) shapes.set(e.sql.slice(0, 70), (shapes.get(e.sql.slice(0, 70)) ?? 0) + 1)
for (const [k, v] of [...shapes].sort((a, b) => b[1] - a[1]).slice(0, 6)) console.log(`  x${v}  ${k}`)
await prisma.$disconnect()
