/**
 * Customer numbers: automatic numbering keeps working, the Admin may choose a number, nothing is duplicated.
 * Isolated database only.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { PrismaClient } from '@prisma/client'
import type { FastifyInstance } from 'fastify'
import { buildApp } from '../app.js'
import { TEST_PASSWORD } from './testPassword.js'

const runIntegration = process.env.RUN_DB_INTEGRATION === '1'
const prisma = new PrismaClient()
const TAG = `PHASE-R-${Date.now()}`
let seq = 0
const uid = (l: string) => `${TAG}-${l}-${++seq}`
const phone = () => `+9617${String(Date.now() + ++seq).slice(-7)}`

describe.skipIf(!runIntegration)('Customer codes (isolated database)', () => {
  let app: FastifyInstance
  const tokens: Record<string, string> = {}
  let originalLast = 0

  const call = (role: string, method: 'GET' | 'POST' | 'PATCH', url: string, payload?: unknown) =>
    app.inject({ method, url, payload: payload as never, headers: { authorization: `Bearer ${tokens[role]}` } })

  beforeAll(async () => {
    await prisma.$connect()
    const [{ current_database: db }] = await prisma.$queryRaw<Array<{ current_database: string }>>`SELECT current_database()`
    if (db === 'ship_erp') throw new Error('Refusing to run against the business database.')
    app = await buildApp()
    await app.ready()
    for (const role of ['owner', 'admin', 'turkey']) {
      const res = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: `${role}@dev.shiperp.local`, password: TEST_PASSWORD } })
      tokens[role] = (res.json() as { token: string }).token
    }
    originalLast = (await prisma.numberSequence.findUnique({ where: { entityKey: 'customer' } }))?.lastValue ?? 0
  })

  afterAll(async () => {
    await prisma.numberSequence.update({ where: { entityKey: 'customer' }, data: { lastValue: originalLast } })
    await app.close()
    await prisma.$disconnect()
  })

  it('the Admin chooses a number; it is used in the normal code format and cannot be used twice', async () => {
    const n = 60000 + (Date.now() % 30000)
    const created = await call('admin', 'POST', '/api/customers', { name: uid('cust'), phone: phone(), codeNumber: n })
    expect(created.statusCode).toBe(200)
    const code = created.json().code as string
    expect(code.endsWith(String(n))).toBe(true)
    expect(await prisma.customer.count({ where: { code } })).toBe(1)

    const again = await call('admin', 'POST', '/api/customers', { name: uid('cust'), phone: phone(), codeNumber: n })
    expect(again.statusCode).toBe(409)
    expect(again.json().error.code).toBe('CODE_TAKEN')

    const check = (await call('admin', 'GET', `/api/customers/code-check?number=${n}`)).json() as { available: boolean; code: string }
    expect(check.available).toBe(false)
    expect(check.code).toBe(code)
    const free = (await call('admin', 'GET', `/api/customers/code-check?number=${n + 1}`)).json() as { available: boolean }
    expect(free.available).toBe(true)
  })

  it('nobody except the Admin can choose a number', async () => {
    for (const role of ['owner', 'turkey']) {
      const res = await call(role, 'POST', '/api/customers', { name: uid('cust'), phone: phone(), codeNumber: 61234 })
      expect(res.statusCode).toBe(403)
    }
    // Automatic numbering still works for them.
    const auto = await call('turkey', 'POST', '/api/customers', { name: uid('cust'), phone: phone() })
    expect(auto.statusCode).toBe(200)
  })

  it('automatic numbering skips a number the Admin already took', async () => {
    const n = 70000 + (Date.now() % 20000)
    const taken = await call('admin', 'POST', '/api/customers', { name: uid('cust'), phone: phone(), codeNumber: n })
    expect(taken.statusCode).toBe(200)
    const takenCode = taken.json().code as string
    await prisma.numberSequence.update({ where: { entityKey: 'customer' }, data: { lastValue: n - 1 } })

    const preview = (await call('turkey', 'GET', '/api/customers/code-preview')).json() as { preview: string }
    const auto = await call('turkey', 'POST', '/api/customers', { name: uid('cust'), phone: phone() })
    expect(auto.statusCode).toBe(200)
    const autoCode = auto.json().code as string
    expect(autoCode).not.toBe(takenCode)
    expect(autoCode.endsWith(String(n + 1))).toBe(true)
    expect(preview.preview.endsWith(String(n + 1))).toBe(true)
  })

  it('existing customers keep their code when edited', async () => {
    const created = await call('admin', 'POST', '/api/customers', { name: uid('cust'), phone: phone() })
    const { id, code } = created.json() as { id: string; code: string }
    const edited = await call('admin', 'PATCH', `/api/customers/${id}`, { notes: 'edited', codeNumber: 99999 })
    expect(edited.statusCode).toBe(200)
    expect((await prisma.customer.findUniqueOrThrow({ where: { id } })).code).toBe(code)
  })
})
