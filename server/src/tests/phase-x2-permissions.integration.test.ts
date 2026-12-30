/**
 * Phase 2: role authority and API authorization.
 * Admin is the highest authority; Owner is below it and does not inherit Admin rights; the driver
 * cannot dispatch. The route table is read from the real route definitions, and every route is proven to
 * refuse every role that lacks its permission. Isolated database only (guarded by globalSetup).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { PrismaClient, type UserRole } from '@prisma/client'
import type { FastifyInstance } from 'fastify'
import { buildApp } from '../app.js'
import { ADMIN_DEFAULT_ONLY_PERMISSIONS, ADMIN_RESERVED_PERMISSIONS, ALL_PERMISSIONS, CUSTOMER_ONLY_PERMISSIONS, ROLE_PERMISSIONS, ROLE_RANK } from '../auth/permissions.js'
import { resolveEffectivePermissions, resolveUserPermissions } from '../auth/resolvePermissions.js'
import { createCustomer } from '../services/master/customerService.js'
import { createMerchant } from '../services/master/merchantService.js'
import { createReceiving, createShipmentFromReceiving } from '../services/operations/receivingService.js'
import { createLoad, assignShipmentsToLoad } from '../services/operations/shipmentLoadService.js'
import { processLoadArrival, updateLoadStatus } from '../services/operations/loadService.js'
import { TEST_PASSWORD } from './testPassword.js'

const prisma = new PrismaClient()
const TAG = `PHASE-X2-${Date.now()}`
let seq = 0
const uid = (l: string) => `${TAG}-${l}-${++seq}`
const NIL = '00000000-0000-4000-8000-000000000000'

/** Routes that are public on purpose. */
const PUBLIC_ROUTES = new Set([
  'POST /api/auth/login',
  'GET /health',
  'GET /ready',
  'GET /api/gate/status',
  'POST /api/gate/unlock',
  'POST /api/gate/lock',
  // Meta webhook endpoints — called by Meta's servers, not our frontend; no JWT auth
  'GET /api/webhooks/whatsapp',
  'POST /api/webhooks/whatsapp',
])

/** Routes that need a signed-in user but no single permission, with the reason (the handler filters by permission itself). */
const SIGNED_IN_ONLY: Record<string, string> = {
  'POST /api/auth/logout': "ends the caller's own session",
  'GET /api/auth/me': "the caller's own profile",
  'POST /api/auth/change-password': 'the caller changes their own password',
  'GET /api/dashboard/alerts': "alerts are filtered by the caller's permissions",
  'GET /api/dashboard/today': "home figures are filtered by the caller's permissions",
  'GET /api/work/summary': "workspace queues: each queue is included only when the caller holds its read permission (work-queues test)",
  'GET /api/dashboard/analytics': 'chart history: shipments block needs shipments:read, money block needs finance:sensitive; drivers get nothing',
  'GET /api/dashboard': "finance block follows the caller's permissions; drivers see only their own jobs",
  'GET /api/cashboxes': 'checked inside: only roles that record money and never drivers',
  'GET /api/currencies': 'every form needs the currency codes',
  'GET /api/goods-commission': 'the standard commission shown on the receiving form',
  'GET /api/transfer-fee': 'the standard money-transfer fee shown on the receiving and payment forms',
  'GET /api/expense-categories': 'the category list for expense forms',
  'GET /api/search': "search results are filtered by the caller's permissions",
  'GET /api/search/scan': "a scanned code opens only a record the caller's permissions allow (drivers: their own deliveries)",
  'PATCH /api/loads/:id/status': 'permission depends on the new status and is checked inside',
}

const ROLES: Array<{ role: UserRole; email: string }> = [
  { role: 'ADMIN', email: 'admin@dev.shiperp.local' },
  { role: 'OWNER', email: 'owner@dev.shiperp.local' },
  { role: 'FINANCE', email: 'finance@dev.shiperp.local' },
  { role: 'TURKEY_OPERATIONS', email: 'turkey@dev.shiperp.local' },
  { role: 'LEBANON_OPERATIONS', email: 'lebanon@dev.shiperp.local' },
  { role: 'DRIVER', email: 'driver@dev.shiperp.local' },
]

describe('Phase 2: who has authority', () => {
  it('Admin holds every permission; reserved rights belong to the Admin role alone', () => {
    // Every staff right; the customer page right belongs to customer logins only.
    expect([...ROLE_PERMISSIONS.ADMIN].sort()).toEqual(ALL_PERMISSIONS.filter((p) => !CUSTOMER_ONLY_PERMISSIONS.includes(p)).sort())
    expect(resolveEffectivePermissions('ADMIN', [...CUSTOMER_ONLY_PERMISSIONS], [])).not.toContain('portal:self')
    expect(resolveEffectivePermissions('CUSTOMER', ['finance:read', 'customers:read'], [])).toEqual(['portal:self'])
    for (const role of Object.keys(ROLE_PERMISSIONS) as UserRole[]) {
      if (role === 'ADMIN') continue
      for (const p of ADMIN_RESERVED_PERMISSIONS) expect(ROLE_PERMISSIONS[role], `${role} must not hold ${p}`).not.toContain(p)
    }
  })

  it('Owner is below Admin: an explicit list, no Admin-only rights, and no right the Admin lacks', () => {
    const owner = new Set(ROLE_PERMISSIONS.OWNER)
    for (const p of [...ADMIN_RESERVED_PERMISSIONS, ...ADMIN_DEFAULT_ONLY_PERMISSIONS]) expect(owner.has(p), `Owner must not hold ${p} by default`).toBe(false)
    for (const p of owner) expect(ROLE_PERMISSIONS.ADMIN).toContain(p)
    // existing Owner access is preserved, including invoices
    for (const p of ['invoices:read', 'invoices:write', 'reports:profit', 'finance:write', 'customers:override'] as const) expect(owner.has(p)).toBe(true)
    expect(ROLE_RANK.ADMIN).toBeGreaterThan(ROLE_RANK.OWNER)
    expect(ROLE_RANK.OWNER).toBeGreaterThan(ROLE_RANK.FINANCE)
    expect(ROLE_RANK.FINANCE).toBeGreaterThan(ROLE_RANK.DRIVER)
  })

  it('every permission is classified: the Owner either holds it on purpose or it is documented as excluded', () => {
    const excluded = new Set<string>([...ADMIN_RESERVED_PERMISSIONS, ...ADMIN_DEFAULT_ONLY_PERMISSIONS, ...CUSTOMER_ONLY_PERMISSIONS])
    for (const p of ALL_PERMISSIONS) {
      expect(ROLE_PERMISSIONS.OWNER.includes(p) || excluded.has(p), `${p} is neither in the Owner list nor documented as Admin-only`).toBe(true)
    }
  })

  it('a stored grant of an Admin-only right is ignored for everyone except the Admin role', () => {
    const owner = resolveEffectivePermissions('OWNER', ['users:manage', 'security:manage'], [])
    expect(owner).not.toContain('users:manage')
    expect(owner).not.toContain('security:manage')
    const ownerWithAudit = resolveEffectivePermissions('OWNER', ['audit:read'], [])
    expect(ownerWithAudit).toContain('audit:read') // the Admin may grant this one
    const admin = resolveEffectivePermissions('ADMIN', [], ['users:manage', 'security:manage'])
    expect(admin).toContain('users:manage')
    expect(admin).toContain('security:manage')
  })

  it('the Driver role cannot dispatch and Lebanon can; Turkey cannot export customers by default', () => {
    expect(ROLE_PERMISSIONS.DRIVER).not.toContain('deliveries:assign')
    expect(ROLE_PERMISSIONS.LEBANON_OPERATIONS).toContain('deliveries:assign')
    expect(ROLE_PERMISSIONS.TURKEY_OPERATIONS).not.toContain('customers:export')
  })
})

describe('Phase 2: API authorization (isolated database)', () => {
  let app: FastifyInstance
  const tokens: Record<string, string> = {}
  const effective: Record<string, string[]> = {}

  beforeAll(async () => {
    app = await buildApp()
    await app.ready()
    for (const r of ROLES) {
      const res = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: r.email, password: TEST_PASSWORD } })
      expect(res.statusCode, `login ${r.role}`).toBe(200)
      tokens[r.role] = (res.json() as { token: string }).token
      const user = await prisma.user.findUniqueOrThrow({ where: { email: r.email } })
      effective[r.role] = await resolveUserPermissions(prisma, user)
    }
  })
  afterAll(async () => { await app.close(); await prisma.$disconnect() })

  const call = (role: string | null, method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE', url: string, payload?: unknown) =>
    app.inject({ method, url, payload: payload as never, headers: role ? { authorization: `Bearer ${tokens[role]}` } : {} })

  it('only login and the health checks are public; every other route requires a signed-in user', () => {
    const routes = app.routeAccess
    expect(routes.length).toBeGreaterThan(100)
    const open = routes.filter((r) => !r.authenticated).map((r) => `${r.method} ${r.url}`)
    for (const key of open) expect(PUBLIC_ROUTES.has(key), `${key} is public but not on the allow-list`).toBe(true)
  })

  it('every signed-in route declares a permission, or is on the documented signed-in-only list', () => {
    for (const r of app.routeAccess.filter((x) => x.authenticated)) {
      const key = `${r.method} ${r.url}`
      if (r.permissions.length === 0) expect(SIGNED_IN_ONLY[key], `${key} has no declared permission and no documented reason`).toBeTruthy()
    }
    const keys = new Set(app.routeAccess.map((r) => `${r.method} ${r.url}`))
    for (const k of Object.keys(SIGNED_IN_ONLY)) expect(keys.has(k), `${k} is listed but does not exist`).toBe(true)
  })

  it('without a token every protected route answers 401; every role lacking the permission is refused with 403', async () => {
    let checked = 0
    for (const r of app.routeAccess.filter((x) => x.authenticated)) {
      const url = r.url.replace(/:[A-Za-z]+/g, NIL)
      const anon = await call(null, r.method as 'GET', url, r.method === 'GET' ? undefined : {})
      expect(anon.statusCode, `${r.method} ${r.url} without a token`).toBe(401)
      for (const { role } of ROLES) {
        const missing = r.permissions.filter((p) => !effective[role].includes(p))
        if (missing.length === 0) continue
        const res = await call(role, r.method as 'GET', url, r.method === 'GET' ? undefined : {})
        expect(res.statusCode, `${role} ${r.method} ${r.url} lacks ${missing.join(',')}`).toBe(403)
        checked += 1
      }
    }
    expect(checked).toBeGreaterThan(300)
  }, 120_000)

  it('the Owner cannot manage users, grant itself rights, or create an Admin', async () => {
    expect((await call('OWNER', 'GET', '/api/users')).statusCode).toBe(403)
    const adminUser = await prisma.user.findUniqueOrThrow({ where: { email: 'admin@dev.shiperp.local' } })
    expect((await call('OWNER', 'PATCH', `/api/users/${adminUser.id}`, { active: false })).statusCode).toBe(403)
    expect((await call('OWNER', 'POST', '/api/users', { name: 'x', email: `${uid('a')}@dev.test`, password: 'Aa1!aaaaaaaaaaaa', role: 'ADMIN' })).statusCode).toBe(403)
    const owner = await prisma.user.findUniqueOrThrow({ where: { email: 'owner@dev.shiperp.local' } })
    expect((await call('OWNER', 'PATCH', `/api/users/${owner.id}`, { role: 'ADMIN' })).statusCode).toBe(403)
  })

  it('the Admin cannot give an Admin-only right to another role', async () => {
    const owner = await prisma.user.findUniqueOrThrow({ where: { email: 'owner@dev.shiperp.local' } })
    const res = await call('ADMIN', 'PATCH', `/api/users/${owner.id}`, { permissions: [...ROLE_PERMISSIONS.OWNER, 'users:manage'] })
    expect(res.statusCode).toBe(403)
    const after = await prisma.user.findUniqueOrThrow({ where: { id: owner.id } })
    expect(after.permissionGrants).not.toContain('users:manage')
  })

  it('customer lists can be exported only by roles that hold the export right', async () => {
    for (const role of ['TURKEY_OPERATIONS', 'LEBANON_OPERATIONS', 'DRIVER']) expect((await call(role, 'GET', '/api/exports/customers')).statusCode, role).toBe(403)
    for (const role of ['ADMIN', 'OWNER', 'FINANCE']) expect((await call(role, 'GET', '/api/exports/customers')).statusCode, role).toBe(200)
  })

  it("Home finance figures follow the person's permissions, not only the role name", async () => {
    const owner = await prisma.user.findUniqueOrThrow({ where: { email: 'owner@dev.shiperp.local' } })
    expect((await call('OWNER', 'GET', '/api/dashboard')).json().finance).not.toBeNull()
    await prisma.user.update({ where: { id: owner.id }, data: { permissionDenies: ['finance:sensitive'] } })
    try {
      expect((await call('OWNER', 'GET', '/api/dashboard')).json().finance).toBeNull()
    } finally {
      await prisma.user.update({ where: { id: owner.id }, data: { permissionDenies: [] } })
    }
  })

  describe('delivery dispatch rules', () => {
    async function readyDelivery() {
      const owner = (await prisma.user.findUniqueOrThrow({ where: { email: 'owner@dev.shiperp.local' } })).id
      const turkey = (await prisma.user.findUniqueOrThrow({ where: { email: 'turkey@dev.shiperp.local' } })).id
      const lebanon = (await prisma.user.findUniqueOrThrow({ where: { email: 'lebanon@dev.shiperp.local' } })).id
      const usd = (await prisma.currency.findUniqueOrThrow({ where: { code: 'USD' } })).id
      const goodsType = (await prisma.goodsType.findFirstOrThrow()).id
      const customer = await createCustomer(prisma, { name: uid('c'), phone: '+96170000000', seaShippingRatePerKg: '10.00', canManageRules: true, userId: owner, clientMutationId: uid('cm') })
      const merchant = await createMerchant(prisma, { name: uid('m'), userId: owner })
      const receiving = await createReceiving(prisma, { customerId: customer.id, merchantId: merchant.id, goodsTypeId: goodsType, description: 'x', parcels: 1, pieces: 1, weightKg: '10.000', goodsInvoiceValue: '100.00', goodsCurrencyId: usd, createdById: turkey, clientMutationId: uid('r') })
      const shipment = await createShipmentFromReceiving(prisma, receiving.id, { method: 'SEA', shippingCurrencyId: usd, manualRateOverride: true, shippingRatePerKg: '10.00', manualRateOverrideReason: 't', createdById: turkey, clientMutationId: uid('s') })
      const load = await createLoad(prisma, { method: 'SEA', origin: 'a', destination: 'b', createdById: turkey, clientMutationId: uid('l') })
      await prisma.load.update({ where: { id: load.id }, data: { depotHandoverRequired: false } }) // a pre-4-Dec-2026 load: no mandatory depot handover (rule tested in operations-workflow)
      await assignShipmentsToLoad(prisma, { shipmentIds: [shipment.id], loadId: load.id, userId: turkey })
      for (const s of ['LOADING', 'ON_THE_WAY', 'ARRIVED'] as const) await updateLoadStatus(prisma, load.id, s, turkey)
      await processLoadArrival(prisma, load.id, lebanon, uid('a'))
      await updateLoadStatus(prisma, load.id, 'UNLOADING', lebanon)
      await updateLoadStatus(prisma, load.id, 'READY_FOR_DELIVERY', lebanon)
      return prisma.delivery.findFirstOrThrow({ where: { shipmentId: shipment.id } })
    }

    it('a driver cannot assign or bulk-assign deliveries, to himself or anyone else', async () => {
      const d = await readyDelivery()
      const driverUser = await prisma.user.findUniqueOrThrow({ where: { email: 'driver@dev.shiperp.local' } })
      expect((await call('DRIVER', 'POST', `/api/deliveries/${d.id}/assign-driver`, { driverId: driverUser.driverId })).statusCode).toBe(403)
      expect((await call('DRIVER', 'POST', '/api/deliveries/bulk-assign-driver', { deliveryIds: [d.id], driverId: driverUser.driverId })).statusCode).toBe(403)
      const after = await prisma.delivery.findUniqueOrThrow({ where: { id: d.id } })
      expect(after.deliveryStatus).toBe('READY')
      expect(after.driverId).toBeNull()
    })

    it('nobody can mark a delivery Assigned without naming a driver', async () => {
      const d = await readyDelivery()
      for (const role of ['DRIVER', 'LEBANON_OPERATIONS', 'OWNER', 'ADMIN']) {
        const res = await call(role, 'PATCH', `/api/deliveries/${d.id}/status`, { status: 'ASSIGNED' })
        expect(res.statusCode, role).toBeGreaterThanOrEqual(400)
      }
      const after = await prisma.delivery.findUniqueOrThrow({ where: { id: d.id } })
      expect(after.deliveryStatus).toBe('READY')
      expect(after.driverId).toBeNull()
    })

    it('a driver can only move his own deliveries; on his own he can start, collect and finish', async () => {
      const d = await readyDelivery()
      const driverUser = await prisma.user.findUniqueOrThrow({ where: { email: 'driver@dev.shiperp.local' } })
      expect((await call('DRIVER', 'PATCH', `/api/deliveries/${d.id}/status`, { status: 'OUT_FOR_DELIVERY' })).statusCode).toBe(403)
      const assigned = await call('LEBANON_OPERATIONS', 'POST', `/api/deliveries/${d.id}/assign-driver`, { driverId: driverUser.driverId })
      expect(assigned.statusCode, JSON.stringify(assigned.json())).toBe(200)
      expect((await call('DRIVER', 'PATCH', `/api/deliveries/${d.id}/status`, { status: 'READY' })).statusCode).toBe(403)
      expect((await call('DRIVER', 'PATCH', `/api/deliveries/${d.id}/status`, { status: 'OUT_FOR_DELIVERY' })).statusCode).toBe(200)
      const col = await call('DRIVER', 'POST', '/api/collections', { deliveryId: d.id, amount: '100.00', paymentMethod: 'CASH' })
      expect(col.statusCode, JSON.stringify(col.json())).toBe(200)
      expect((await call('DRIVER', 'PATCH', `/api/deliveries/${d.id}/status`, { status: 'DELIVERED' })).statusCode).toBe(200)
      const other = await prisma.delivery.findFirst({ where: { driverId: { not: null }, NOT: { driverId: driverUser.driverId } } })
      if (other) expect((await call('DRIVER', 'PATCH', `/api/deliveries/${other.id}/status`, { status: 'DELIVERED' })).statusCode).toBe(403)
    })

    it('only people with the dispatch right can take a delivery back from its driver', async () => {
      const d = await readyDelivery()
      const driverUser = await prisma.user.findUniqueOrThrow({ where: { email: 'driver@dev.shiperp.local' } })
      const first = await call('LEBANON_OPERATIONS', 'POST', `/api/deliveries/${d.id}/assign-driver`, { driverId: driverUser.driverId })
      expect(first.statusCode, first.body).toBe(200)
      expect((await call('TURKEY_OPERATIONS', 'PATCH', `/api/deliveries/${d.id}/status`, { status: 'READY' })).statusCode).toBe(403)
      const back = await call('LEBANON_OPERATIONS', 'PATCH', `/api/deliveries/${d.id}/status`, { status: 'READY' })
      expect(back.statusCode, back.body).toBe(200)
    })
  })
})
