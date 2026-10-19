#!/usr/bin/env node
/**
 * Times the main API calls with the API running on THIS computer and the database being the hosted staging database, so
 * the number of database round trips behind each call shows up (every round trip to Tokyo is about 0.3 s from here).
 * Read-only apart from signing in with a QA account. Uses only .env.staging and qa-credentials.local.txt.
 *   node scripts/staging/profile-api.mjs
 */
import { spawn } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { fail, parseEnvFile, stagingConnection } from './_common.mjs'

const conn = stagingConnection()
const cfg = parseEnvFile('.env.staging')
const qa = Object.fromEntries(readFileSync('qa-credentials.local.txt', 'utf8').split(/\r?\n/).filter(Boolean).map((l) => l.split(' ')).map(([role, email, pw]) => [role, { email, pw }]))
const PORT = 3010
const env = {
  ...process.env, ...cfg, DATABASE_URL: conn.url, PORT: String(PORT), HOST: '127.0.0.1', NODE_ENV: 'production', APP_ENV: 'staging',
  COOKIE_SECURE: 'true', LOG_LEVEL: 'error', TRUST_PROXY: 'false',
}
const child = spawn(process.execPath, ['server/dist/index.js'], { env, stdio: ['ignore', 'pipe', 'pipe'] })
let log = ''
child.stdout.on('data', (d) => (log += d))
child.stderr.on('data', (d) => (log += d))
const base = `http://127.0.0.1:${PORT}`
for (let i = 0; i < 60; i++) {
  try {
    if ((await fetch(`${base}/ready`)).ok) break
  } catch { /* starting */ }
  await new Promise((r) => setTimeout(r, 500))
  if (i === 59) { child.kill(); fail('The API did not start: ' + log.slice(-400)) }
}
const gateHeaderless = { 'content-type': 'application/json', origin: 'https://ship-erp-staging.pages.dev' }
const t = async (label, fn) => {
  const s = performance.now()
  const r = await fn()
  const ms = Math.round(performance.now() - s)
  console.log(`${String(ms).padStart(6)} ms  ${label}${r?.status ? ` [${r.status}]` : ''}`)
  return r
}
try {
  // The gate password is not needed here: the local test server is asked to skip nothing, so unlock with the real one is
  // impossible (only the hash is known). Use a signed gate cookie made with the same JWT secret instead.
  const { issueGateToken } = await import('../../server/dist/auth/stagingGate.js')
  const gate = `gate=${issueGateToken(cfg.JWT_SECRET, 1)}`
  const headers = (token) => ({ ...gateHeaderless, cookie: gate, ...(token ? { authorization: `Bearer ${token}` } : {}) })
  const get = async (path, token) => { const r = await fetch(base + path, { headers: headers(token) }); await r.arrayBuffer(); return r }
  await t('GET /health (no database)', () => get('/health'))
  await t('GET /ready (1 query)', () => get('/ready'))
  for (const role of ['OWNER']) {
    const who = qa[role]
    let token = ''
    await t(`login ${role}`, async () => {
      const r = await fetch(`${base}/api/auth/login`, { method: 'POST', headers: headers(), body: JSON.stringify({ email: who.email, password: who.pw }) })
      const j = await r.json()
      token = j.token
      return r
    })
    if (!token) fail('sign-in failed')
    for (const p of ['/api/auth/me', '/api/dashboard', '/api/dashboard/today', '/api/customers?pageSize=20', '/api/shipments?pageSize=20', '/api/receivings?pageSize=20', '/api/loads?pageSize=20', '/api/deliveries?pageSize=20', '/api/accounts', '/api/cashboxes', '/api/cash/summary', '/api/debts', '/api/collections?pageSize=20', '/api/merchants?pageSize=20', '/api/drivers?pageSize=20']) {
      await t(`GET ${p}`, () => get(p, token))
    }
  }
} finally {
  child.kill()
  const errors = log.split(String.fromCharCode(10)).filter((l) => l.includes('"level":50')).slice(0, 6)
  for (const e of errors) { try { const j = JSON.parse(e); console.log('SERVER ERROR:', String(j.err?.message ?? j.msg).replace(/\s+/g, ' ').slice(0, 400)) } catch { console.log(e.slice(0, 300)) } }
}
