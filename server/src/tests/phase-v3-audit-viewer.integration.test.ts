/**
 * Phase 5: the audit log viewer. The Admin sees everything; someone given the audit right (the Owner, for example) sees
 * business events only; secrets never appear. Isolated database only.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { PrismaClient } from '@prisma/client'
import type { FastifyInstance } from 'fastify'
import { buildApp } from '../app.js'
import { redact } from '../services/audit/auditViewService.js'
import { TEST_PASSWORD } from './testPassword.js'
import { makeWorld } from './fixtures.js'

const prisma = new PrismaClient()
const TAG = `PHASE-V3-${Date.now()}`
let seq = 0
const uid = (l: string) => `${TAG}-${l}-${++seq}`

describe('redaction (no database)', () => {
  it('removes secret-looking keys deeply and shortens very long text', () => {
    const out = redact({ name: 'A', passwordHash: '$argon2id$abc', nested: { token: 'x', ok: 1, list: [{ password: 'p' }] }, long: 'y'.repeat(700) }) as Record<string, unknown>
    expect(JSON.stringify(out)).not.toContain('argon2')
    expect(out.passwordHash).toBe('[hidden]')
    expect((out.nested as { token: string }).token).toBe('[hidden]')
    expect(((out.nested as { list: Array<{ password: string }> }).list[0]).password).toBe('[hidden]')
    expect((out.long as string).length).toBeLessThan(620)
  })
})

describe.skipIf(process.env.RUN_DB_INTEGRATION !== '1')('Audit viewer (isolated database)', () => {
  let w: Awaited<ReturnType<typeof makeWorld>>
  let app: FastifyInstance
  const tokens: Record<string, string> = {}
  let ownerGrants: string[] = []

  const get = (role: string, url: string) => app.inject({ method: 'GET', url, headers: { authorization: `Bearer ${tokens[role]}` } })

  beforeAll(async () => {
    await prisma.$connect()
    w = await makeWorld(prisma, uid)
    app = await buildApp()
    await app.ready()
    for (const role of ['owner', 'admin', 'finance', 'turkey']) {
      const res = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: `${role}@dev.shiperp.local`, password: TEST_PASSWORD } })
      tokens[role] = (res.json() as { token: string }).token
    }
    ownerGrants = (await prisma.user.findUniqueOrThrow({ where: { id: w.owner } })).permissionGrants
  })
  afterAll(async () => {
    await prisma.user.update({ where: { id: w.owner }, data: { permissionGrants: ownerGrants } })
    await app.close()
    await prisma.$disconnect()
  })

  it('only people with the audit right can open it: the Admin by default, the Owner only when granted', async () => {
    for (const role of ['owner', 'finance', 'turkey']) expect((await get(role, '/api/audit')).statusCode, role).toBe(403)
    expect((await get('admin', '/api/audit')).statusCode).toBe(200)
    await prisma.user.update({ where: { id: w.owner }, data: { permissionGrants: [...ownerGrants, 'audit:read'] } })
    expect((await get('owner', '/api/audit')).statusCode).toBe(200)
  })

  it('the Admin sees sign-ins and where they came from; the Owner sees business events only', async () => {
    await prisma.user.update({ where: { id: w.owner }, data: { permissionGrants: [...ownerGrants, 'audit:read'] } })
    const admin = (await get('admin', '/api/audit?pageSize=100')).json() as { data: Array<{ action: string; ipAddress?: string | null }>; canSeeSecurity: boolean }
    expect(admin.canSeeSecurity).toBe(true)
    expect(admin.data.some((r) => r.action === 'LOGIN')).toBe(true)
    expect(admin.data.some((r) => 'ipAddress' in r)).toBe(true)

    const owner = (await get('owner', '/api/audit?pageSize=100')).json() as { data: Array<{ action: string }>; canSeeSecurity: boolean }
    expect(owner.canSeeSecurity).toBe(false)
    expect(owner.data.length).toBeGreaterThan(0)
    for (const row of owner.data) {
      expect(['LOGIN', 'LOGIN_FAILED', 'LOGOUT', 'PASSWORD_CHANGE', 'PASSWORD_RESET', 'ACCOUNT_LOCKED', 'ACCOUNT_UNLOCKED', 'SESSION_REVOKED', 'PERMISSION_CHANGE', 'SETTING_CHANGE']).not.toContain(row.action)
      expect('ipAddress' in row).toBe(false)
    }
    expect((await get('owner', '/api/audit?action=LOGIN')).statusCode).toBe(403)
    const filters = (await get('owner', '/api/audit/filters')).json() as { actions: string[] }
    expect(filters.actions).not.toContain('LOGIN')
  })

  it('secrets never appear, even for the Admin', async () => {
    const email = `${uid('person')}@example.com`
    const created = await app.inject({ method: 'POST', url: '/api/users', payload: { name: uid('New user'), email, role: 'TURKEY_OPERATIONS' } as never, headers: { authorization: `Bearer ${tokens.admin}` } })
    expect(created.statusCode).toBe(200)
    const body = (await get('admin', `/api/audit?entityType=User&entityId=${created.json().id}`)).body
    expect(body.length).toBeGreaterThan(20)
    expect(body).not.toContain('$argon2')
    expect(body.toLowerCase()).not.toContain('passwordhash":"$')
  })

  it('filters by record, person, kind and date; the page size is capped; bad filters are refused cleanly', async () => {
    const d = await w.readyDelivery()
    const byRecord = (await get('admin', `/api/audit?entityType=Shipment&entityId=${d.shipment.id}`)).json() as { data: Array<{ entityId: string }>; pagination: { total: number } }
    expect(byRecord.pagination.total).toBeGreaterThan(0)
    expect(byRecord.data.every((r) => r.entityId === d.shipment.id)).toBe(true)

    const byUser = (await get('admin', `/api/audit?userId=${w.lebanon}&pageSize=5`)).json() as { data: Array<{ user: { id: string } | null }> }
    expect(byUser.data.every((r) => r.user?.id === w.lebanon)).toBe(true)

    const future = (await get('admin', '/api/audit?from=2099-01-01')).statusCode
    expect([400, 422]).toContain(future)
    const capped = (await get('admin', '/api/audit?pageSize=100000')).json() as { pagination: { pageSize: number } }
    expect(capped.pagination.pageSize).toBe(100)
    expect((await get('admin', '/api/audit?entityId=not-a-uuid')).statusCode).toBe(400)
    const today = new Date().toISOString().slice(0, 10)
    const todays = (await get('admin', `/api/audit?from=${today}&to=${today}&pageSize=100`)).json() as { data: unknown[] }
    expect(todays.data.length).toBeGreaterThan(0)
    const none = (await get('admin', '/api/audit?search=zzzz-no-such-thing')).json() as { data: unknown[] }
    expect(none.data).toEqual([])
  })
})
