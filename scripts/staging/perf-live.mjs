#!/usr/bin/env node
/**
 * Measures how long the main screens' API calls take on the LIVE staging address, as a signed-in Owner (read only).
 * Each call is made three times in a row; the first is "cold" and the others show the normal speed.
 *   node scripts/staging/perf-live.mjs
 */
import { readFileSync } from 'node:fs'

const SITE = (process.env.STAGING_URL ?? 'https://ship-erp-staging.pages.dev').replace(/\/$/, '')
const gate = /\n([a-z0-9]{5}(?:-[a-z0-9]{5}){4})\r?\n/.exec(readFileSync('staging-gate-credentials.local.txt', 'utf8'))[1]
const owner = readFileSync('qa-credentials.local.txt', 'utf8').split(/\r?\n/).find((l) => l.startsWith('OWNER')).split(' ')
const jar = {}
const call = async (method, path, body) => {
  const t = performance.now()
  const res = await fetch(SITE + path, {
    method,
    headers: { 'content-type': 'application/json', origin: SITE, cookie: Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; ') },
    body: body ? JSON.stringify(body) : undefined,
  })
  for (const c of res.headers.getSetCookie()) {
    const [kv] = c.split(';')
    const i = kv.indexOf('=')
    jar[kv.slice(0, i)] = kv.slice(i + 1)
  }
  await res.arrayBuffer()
  return { status: res.status, ms: Math.round(performance.now() - t) }
}
let r = await call('POST', '/api/gate/unlock', { password: gate })
console.log(`gate unlock            ${r.ms} ms`)
r = await call('POST', '/api/auth/login', { email: owner[1], password: owner[2] })
console.log(`sign in                ${r.ms} ms  [${r.status}]`)
const paths = [
  '/api/auth/me', '/api/dashboard', '/api/dashboard/today', '/api/dashboard/alerts', '/api/customers?page=1&pageSize=20',
  '/api/shipments?page=1&pageSize=20', '/api/receivings?page=1&pageSize=20', '/api/loads?page=1&pageSize=20', '/api/deliveries?page=1&pageSize=20',
  '/api/accounts?page=1&pageSize=20', '/api/debts?page=1&pageSize=20', '/api/cashboxes', '/api/cash/summary', '/api/merchants?page=1&pageSize=20', '/api/drivers?page=1&pageSize=20', '/api/collections?page=1&pageSize=20', '/api/reports/customer-balances',
]
const slow = []
for (const p of paths) {
  const times = []
  let status = 0
  for (let i = 0; i < 3; i++) {
    const x = await call('GET', p)
    times.push(x.ms)
    status = x.status
  }
  const warm = Math.min(...times.slice(1))
  if (warm > 2500 || status >= 400) slow.push(`${p} ${warm} ms [${status}]`)
  console.log(`${String(times[0]).padStart(6)} ${String(times[1]).padStart(6)} ${String(times[2]).padStart(6)} ms  [${status}]  ${p}`)
}
console.log(slow.length ? `\nSlower than 2.5 s (warm): ${slow.join('; ')}` : '\nEvery screen answers in under 2.5 s once warm.')
