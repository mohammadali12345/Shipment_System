/**
 * Phase 5: no request, however malformed, may produce a server error (5xx). Every route of the application is called
 * with garbage in every field a screen can send (wrong types, signs, huge numbers, huge text, nulls, empty values,
 * bad ids, bad dates). The answer must be a clear 4xx (or a normal result), never a crash. Isolated database only.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { FastifyInstance } from 'fastify'
import { buildApp } from '../app.js'
import { TEST_PASSWORD } from './testPassword.js'

/** Routes not fuzzed: they sign people in or out (lockout side effects) or need a real file upload. */
const SKIP = new Set([
  'POST /api/auth/login', 'POST /api/auth/logout', 'POST /api/auth/change-password',
  'POST /api/imports/upload', 'POST /api/imports/:id/upload',
])

const BODY_FIELDS = [
  'accountId', 'active', 'additionalFees', 'address', 'airShippingRatePerKg', 'airportPortId', 'airportReference', 'allowCredit', 'appliesTo',
  'areaId', 'areaIds', 'capacityKg', 'cashboxAccountId', 'category', 'categoryId', 'clientMutationId', 'codeNumber', 'columnMapping',
  'commissionPercent', 'commitToken', 'companyPaidNow', 'confirmDuplicate', 'creditLimit', 'currencyId', 'currentPassword', 'customerId',
  'deductionReason', 'defaultCurrencyId', 'defaultDeliveryEarning', 'deliveryFee', 'deliveryId', 'deliveryIds', 'department', 'departureDate',
  'description', 'destination', 'discount', 'driverId', 'email', 'employeeAccountId', 'employeeId', 'estimatedArrivalDate', 'explanation',
  'externalDocumentNumber', 'failureReason', 'fromAccountId', 'fundedAmount', 'goodsAmountPaid', 'goodsCurrencyId', 'goodsInvoiceValue',
  'goodsPaymentArrangement', 'goodsPaymentStatus', 'goodsTypeId', 'goodsValue', 'hireDate', 'id', 'kind', 'loadId', 'manualRateOverride',
  'manualRateOverrideReason', 'merchantId', 'merchantType', 'method', 'name', 'newPassword', 'noGoodsValue', 'notes', 'office', 'origin',
  'overrideReason', 'packageBagNumber', 'parcels', 'password', 'paymentDueDays', 'paymentMethod', 'paymentRule', 'paymentTerms', 'person',
  'phone', 'pieces', 'preferDayFirst', 'reason', 'receivedAt', 'reference', 'referenceAirportNumber', 'referenceId', 'referenceType',
  'rescheduledFor', 'responsibility', 'roleTitle', 'seaShippingRatePerKg', 'settledAt', 'shipmentIds', 'shippingCurrencyId',
  'shippingRatePerKg', 'shortageReason', 'skipPossibleDuplicates', 'status', 'statusReason', 'symbol', 'toAccountId', 'transferredAt', 'type',
  'weightKg',
  // amounts and dates that use shared parsers
  'amount', 'amountReceived', 'earningsApplied', 'advanceApplied', 'shortage', 'submittedAmount', 'countedAmount', 'limits', 'decision',
  'note', 'countedAt', 'occurredAt', 'expenseDate', 'value', 'values', 'ids', 'permissions', 'role', 'prefix', 'payload', 'rate', 'ratePerKg',
  'effectiveFrom', 'dateFrom', 'dateTo', 'from', 'to', 'format', 'mode', 'search', 'limit', 'pageSize', 'page',
]

const QUERY_FIELDS = [
  'page', 'pageSize', 'search', 'status', 'paymentStatus', 'driverId', 'areaId', 'loadId', 'customerId', 'merchantId', 'employeeId', 'accountId',
  'method', 'type', 'outstanding', 'from', 'to', 'dateFrom', 'dateTo', 'collectedFrom', 'collectedTo', 'currencyId', 'category', 'categoryId',
  'office', 'entryType', 'direction', 'accountType', 'sortBy', 'sortOrder', 'format', 'mode', 'kind', 'originalId', 'includeArchived',
  'loadAssignment', 'arrivalProcessed', 'assignment', 'view', 'deliveryId', 'shipmentId', 'action', 'entityType', 'entityId', 'userId', 'q',
]

type Variant = { name: string; value: (field: string) => unknown }
const isIdField = (f: string) => /(^id$|Id$|^ids$|Ids$)/.test(f)
const VARIANTS: Variant[] = [
  { name: 'words', value: (f) => (isIdField(f) ? 'not-a-uuid' : 'abc') },
  { name: 'negative', value: (f) => (isIdField(f) ? '00000000-0000-4000-8000-000000000000' : -1) },
  { name: 'negative text', value: () => '-1' },
  { name: 'huge number', value: () => 1e308 },
  { name: 'huge digits', value: () => '99999999999999999999999999999.999999' },
  { name: 'exponent', value: () => '1e999' },
  { name: 'null', value: () => null },
  { name: 'empty', value: () => '' },
  { name: 'long text', value: () => 'x'.repeat(6000) },
  { name: 'array', value: () => [] },
  { name: 'object', value: () => ({}) },
  { name: 'array of junk', value: () => ['abc', -1, null] },
  { name: 'bad dates', value: (f) => (/date|At$|^from$|^to$/i.test(f) ? '2026-13-45' : 'abc') },
  { name: 'boolean', value: () => true },
  { name: 'nil ids with small numbers', value: (f) => (isIdField(f) ? '00000000-0000-4000-8000-000000000000' : f.toLowerCase().includes('date') || /At$/.test(f) ? '2026-01-01' : '1') },
]

/** One line per route and reason, with how many requests hit it, so a long list stays readable. */
function summarise(failures: string[]): string[] {
  const seen = new Map<string, { n: number; sample: string }>()
  for (const f of failures) {
    const route = f.split(' [')[0]
    const reason = f.split(' ## ')[1] ?? ''
    const key = `${route} :: ${reason}`
    const cur = seen.get(key)
    if (cur) cur.n += 1
    else seen.set(key, { n: 1, sample: (f.split(' ## ')[0] ?? '').slice(route.length) })
  }
  return [...seen.entries()].map(([k, v]) => `${k}  (x${v.n})${v.sample}`)
}

/** The last meaningful line of what went wrong (testing mode shows it), cut short. */
function reasonOf(body: string): string {
  try {
    const debug = String((JSON.parse(body) as { error?: { details?: { debug?: string } } }).error?.details?.debug ?? '')
    const lines = debug.split(String.fromCharCode(10)).map((l) => l.trim()).filter(Boolean)
    return (lines[lines.length - 1] ?? '').slice(0, 160)
  } catch {
    return body.slice(0, 160)
  }
}

describe.skipIf(process.env.RUN_DB_INTEGRATION !== '1')('Malformed requests never crash the server (isolated database)', () => {
  let app: FastifyInstance
  let token = ''

  beforeAll(async () => {
    app = await buildApp()
    await app.ready()
    const res = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: 'admin@dev.shiperp.local', password: TEST_PASSWORD } })
    token = (res.json() as { token: string }).token
  })
  afterAll(async () => {
    await app.close()
    // Prisma's N-API engine keeps UV handles alive after $disconnect(), preventing
    // the fork worker from exiting naturally. We schedule the force-exit WITHOUT
    // awaiting it, so afterAll returns first. Vitest then calls onFinished() and
    // sends its final IPC "done" to the parent before the timer fires and exits.
    setTimeout(() => process.exit(0), 500)
  })

  const pathFor = (url: string, id: string) => url.replace(/:[A-Za-z]+/g, id)
  const auth = { authorization: `Bearer ${token}` }
  const headers = () => ({ authorization: `Bearer ${token}` })
  void auth

  it('every changing route survives garbage in every field', async () => {
    const routes = app.routeAccess.filter((r) => ['POST', 'PUT', 'PATCH', 'DELETE'].includes(r.method) && !SKIP.has(`${r.method} ${r.url}`))
    expect(routes.length).toBeGreaterThan(50)
    const failures: string[] = []
    for (const route of routes) {
      for (const id of ['not-a-uuid', '00000000-0000-4000-8000-000000000000']) {
        const url = pathFor(route.url, id)
        const payloads: Array<[string, unknown]> = [['empty object', {}], ['null', null], ['text body', 'just text'], ['array body', []]]
        for (const v of VARIANTS) payloads.push([v.name, Object.fromEntries(BODY_FIELDS.map((f) => [f, v.value(f)]))])
        for (const [label, payload] of payloads) {
          const res = await app.inject({
            method: route.method as 'POST',
            url,
            headers: { ...headers(), ...(typeof payload === 'string' ? { 'content-type': 'application/json' } : {}) },
            payload: payload as never,
          })
          if (res.statusCode >= 500) failures.push(`${route.method} ${route.url} [${id === 'not-a-uuid' ? 'bad id' : 'nil id'}, ${label}] -> ${res.statusCode} ## ${reasonOf(res.body)}`)
        }
      }
    }
    expect(failures, failures.slice(0, 40).join('\n')).toEqual([])
  }, 600_000)

  it('every reading route survives garbage in the address and the filters', async () => {
    const routes = app.routeAccess.filter((r) => r.method === 'GET' && !SKIP.has(`GET ${r.url}`))
    expect(routes.length).toBeGreaterThan(60)
    const failures: string[] = []
    for (const route of routes) {
      for (const id of ['not-a-uuid', '00000000-0000-4000-8000-000000000000']) {
        const base = pathFor(route.url, id)
        for (const v of VARIANTS) {
          const qs = QUERY_FIELDS.map((f) => `${f}=${encodeURIComponent(String(JSON.stringify(v.value(f))).replace(/^"|"$/g, ''))}`).join('&')
          const res = await app.inject({ method: 'GET', url: `${base}?${qs}`, headers: headers() })
          if (res.statusCode >= 500) failures.push(`GET ${route.url} [${id === 'not-a-uuid' ? 'bad id' : 'nil id'}, ${v.name}] -> ${res.statusCode} ${res.body.slice(0, 400)}`)
        }
      }
    }
    expect(failures, failures.slice(0, 40).join('\n')).toEqual([])
  }, 600_000)
})
