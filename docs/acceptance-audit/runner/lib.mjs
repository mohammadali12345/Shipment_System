// Acceptance-audit harness: talks ONLY to the audit API (127.0.0.1:3014) and the audit database
// (127.0.0.1:5437/ship_erp_acceptance_test). Every call is written to the journal with role, status and ids.
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'

const here = dirname(fileURLToPath(import.meta.url))
export const ROOT = join(here, '..', '..', '..')
export const EVIDENCE = join(here, '..', 'evidence')
mkdirSync(EVIDENCE, { recursive: true })

export const API = 'http://127.0.0.1:3014/api'
export const DB_URL = 'postgresql://postgres@127.0.0.1:5437/ship_erp_acceptance_test?schema=public'
if (!/127\.0\.0\.1:5437\/ship_erp_acceptance_test\?/.test(DB_URL) || !API.startsWith('http://127.0.0.1:3014/')) {
  throw new Error('Refusing: not the isolated acceptance environment')
}

const require = createRequire(join(ROOT, 'package.json'))
const { PrismaClient, Prisma } = require('@prisma/client')
export const db = new PrismaClient({ datasourceUrl: DB_URL })
export const D = (v) => new Prisma.Decimal(v ?? 0)

/** Prove isolation before any write: the DB we read is the audit DB, and the API answers for the same data. */
export async function assertIsolated() {
  const [row] = await db.$queryRaw`select current_database() as db, inet_server_port() as port`
  if (row.db !== 'ship_erp_acceptance_test' || Number(row.port) !== 5437) throw new Error(`Refusing: connected to ${row.db}:${row.port}`)
  return row
}

export function password() {
  const m = /^SEED_PASSWORD=(.+)$/m.exec(readFileSync(join(ROOT, '.env.isolated'), 'utf8'))
  if (!m) throw new Error('SEED_PASSWORD missing')
  return m[1].trim()
}

const JOURNAL = join(EVIDENCE, 'journal.ndjson')
let step = existsSync(JOURNAL) ? readFileSync(JOURNAL, 'utf8').split('\n').filter(Boolean).length : 0
export function note(section, text, data) {
  appendFileSync(JOURNAL, JSON.stringify({ n: ++step, at: new Date().toISOString(), section, note: text, data }) + '\n')
}

const tokens = {}
export const who = {} // role key -> { email, id, role }
// Audit users are created with the seed password and must choose a new one on first sign-in (a system rule).
// Their chosen test password is kept outside the repository, in the OS temp folder.
const ACC_PW_FILE = join(process.env.TEMP ?? '.', 'claude-shiperp-acceptance-users.txt')
export function accPassword() {
  if (!existsSync(ACC_PW_FILE)) writeFileSync(ACC_PW_FILE, `Acc-${Math.random().toString(36).slice(2, 10)}-Audit!7`)
  return readFileSync(ACC_PW_FILE, 'utf8').trim()
}
async function rawLogin(email, pw) {
  // After a snapshot restore the API's pooled connections are stale for one request; retry once.
  for (let i = 0; i < 3; i++) {
    const r = await fetch(`${API}/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password: pw }) })
    if (r.status !== 500) return { res: r, body: await r.json().catch(() => ({})) }
    await new Promise((ok) => setTimeout(ok, 500))
  }
  const res = await fetch(`${API}/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password: pw }) })
  return { res, body: await res.json().catch(() => ({})) }
}
export async function login(key, email) {
  const isAcc = email.endsWith('@audit.test')
  let { res, body } = await rawLogin(email, isAcc ? accPassword() : password())
  if (!res.ok && isAcc) ({ res, body } = await rawLogin(email, password()))
  if (!res.ok) throw new Error(`login ${email} -> ${res.status} ${JSON.stringify(body).slice(0, 200)}`)
  if (body.user?.mustChangePassword) {
    const ch = await fetch(`${API}/auth/change-password`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${body.token}` }, body: JSON.stringify({ currentPassword: password(), newPassword: accPassword() }) })
    if (!ch.ok) throw new Error(`change-password ${email} -> ${ch.status} ${await ch.text()}`)
    ;({ res, body } = await rawLogin(email, accPassword()))
    if (!res.ok) throw new Error(`relogin ${email} -> ${res.status}`)
  }
  tokens[key] = body.token
  who[key] = { email, id: body.user?.id, role: body.user?.role }
  return body
}

const redact = (p) => (p && typeof p === 'object' ? Object.fromEntries(Object.entries(p).map(([k, v]) => [k, /password/i.test(k) ? '[redacted]' : v])) : p)

let section = 'setup'
export const setSection = (s) => { section = s }

/** Raw call; never throws on HTTP errors. Journaled. */
export async function call(key, method, url, payload, { quiet = false } = {}) {
  const res = await fetch(`${API}${url}`, {
    method,
    headers: { ...(payload !== undefined ? { 'content-type': 'application/json' } : {}), ...(key ? { authorization: `Bearer ${tokens[key]}` } : {}) },
    body: payload !== undefined ? JSON.stringify(payload) : undefined,
  })
  const text = await res.text()
  let body = text
  try { body = JSON.parse(text) } catch { /* not json */ }
  const code = body?.error?.code ?? body?.code
  if (!quiet || res.status >= 300) {
    appendFileSync(JOURNAL, JSON.stringify({
      n: ++step, at: new Date().toISOString(), section, user: who[key]?.email ?? key, method, url,
      payload: payload && JSON.stringify(payload).length < 600 ? redact(payload) : payload ? '[large]' : undefined,
      status: res.status, code, id: body?.id, number: body?.number ?? body?.shipmentNumber ?? body?.loadNumber ?? body?.deliveryNumber ?? body?.receivingNumber ?? body?.orderNumber ?? body?.invoiceNumber ?? body?.code,
      message: res.status >= 300 ? (body?.error?.message ?? body?.message) : undefined,
    }) + '\n')
  }
  return { status: res.status, body, code }
}

/** Call that must succeed. */
export async function ok(key, method, url, payload) {
  const r = await call(key, method, url, payload)
  if (r.status >= 300) throw new Error(`${key} ${method} ${url} -> ${r.status} ${JSON.stringify(r.body).slice(0, 400)}`)
  return r.body
}

/** Call that must be refused with one of the given statuses. Returns the result for evidence. */
export async function refused(key, method, url, payload, statuses = [400, 403, 404, 409, 422]) {
  const r = await call(key, method, url, payload)
  return { ...r, refused: statuses.includes(r.status) }
}

// ---------- results / checks ----------
const results = []
export function check(area, name, expected, actual, { kind = 'equal', evidence } = {}) {
  let pass
  if (kind === 'equal') pass = String(expected) === String(actual)
  else if (kind === 'money') pass = D(expected).equals(D(actual))
  else if (kind === 'true') pass = actual === true
  else pass = Boolean(actual)
  const row = { area, name, expected: String(expected), actual: String(actual), result: pass ? 'PASS' : 'FAIL', evidence }
  results.push(row)
  appendFileSync(JOURNAL, JSON.stringify({ n: ++step, at: new Date().toISOString(), section, check: row }) + '\n')
  if (!pass) console.log(`  FAIL ${area} :: ${name} expected=${expected} actual=${actual}`)
  return pass
}
export function record(area, name, result, detail) {
  const row = { area, name, expected: '', actual: detail ?? '', result }
  results.push(row)
  appendFileSync(JOURNAL, JSON.stringify({ n: ++step, at: new Date().toISOString(), section, check: row }) + '\n')
}
export function saveResults(file) {
  writeFileSync(join(EVIDENCE, file), JSON.stringify(results, null, 2))
  const by = results.reduce((m, r) => ((m[r.result] = (m[r.result] ?? 0) + 1), m), {})
  console.log(file, by)
  return results
}

// ---------- state shared between phases ----------
const STATE = join(EVIDENCE, 'state.json')
export const state = existsSync(STATE) ? JSON.parse(readFileSync(STATE, 'utf8')) : {}
export const saveState = () => writeFileSync(STATE, JSON.stringify(state, null, 2))

// ---------- independent balances straight from the ledger table ----------
export async function ledgerBalance(accountId) {
  const [r] = await db.$queryRaw`select coalesce(sum(debit),0)::text d, coalesce(sum(credit),0)::text c from ledger_entries where account_id = ${accountId}::uuid`
  return { debit: D(r.d), credit: D(r.c), net: D(r.d).minus(D(r.c)) }
}
export async function entries(accountId) {
  return db.ledgerEntry.findMany({ where: { accountId }, orderBy: [{ occurredAt: 'asc' }, { entryNumber: 'asc' }] })
}
export const uid = (() => { const t = Date.now().toString(36); let i = 0; return (l) => `acc-${t}-${l}-${++i}` })()

// ---------- the independent expected ledger ----------
// Every expected posting is written here BEFORE the action runs, computed by hand from the documented rules
// (not read back from the application). Reconciliation compares this list with the ledger table.
export function expectPost(accountId, type, debit, credit, why, appliesTo = null) {
  state.expected = state.expected ?? []
  state.expected.push({ accountId, type, debit: D(debit).toFixed(2), credit: D(credit).toFixed(2), why, appliesTo, at: new Date().toISOString() })
}
export const r2 = (x) => D(x).toDecimalPlaces(2, 4) // ROUND_HALF_UP
export async function cashboxes() {
  const rows = await db.account.findMany({ where: { type: 'INTERNAL' }, include: { currency: true }, orderBy: { createdAt: 'asc' } })
  return Object.fromEntries(rows.map((a) => [a.label, { id: a.id, cur: a.currency.code }]))
}
