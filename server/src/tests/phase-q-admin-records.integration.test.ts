/**
 * Admin-only user management, the Admin's archive/delete policy, and safe archive/delete of people records.
 * Isolated database only: this test disables and deletes things.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { PrismaClient } from '@prisma/client'
import type { FastifyInstance } from 'fastify'
import { buildApp } from '../app.js'
import { clearRecordPolicyCache } from '../auth/recordPolicy.js'
import { TEST_PASSWORD } from './testPassword.js'
import { fundAllCashboxes, fundCashbox } from './testFunding.js'

const runIntegration = process.env.RUN_DB_INTEGRATION === '1'
const prisma = new PrismaClient()
const TAG = `PHASE-Q-${Date.now()}`
let seq = 0
const uid = (l: string) => `${TAG}-${l}-${++seq}`
const phone = () => `+9617${String(Date.now() + ++seq).slice(-7)}`

type Res = { statusCode: number; json: () => any }

const DEFAULT_ARCHIVE = ['OWNER', 'ADMIN', 'TURKEY_OPERATIONS', 'LEBANON_OPERATIONS', 'FINANCE']
const DEFAULT_DELETE = ['OWNER', 'ADMIN']

describe.skipIf(!runIntegration)('Admin, permissions and record management (isolated database)', () => {
  let app: FastifyInstance
  const tokens: Record<string, string> = {}
  const adminsToRestore: string[] = []

  const call = (role: string, method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE', url: string, payload?: unknown): Promise<Res> =>
    app.inject({ method, url, payload: payload as never, headers: { authorization: `Bearer ${tokens[role]}` } }) as unknown as Promise<Res>
  const code = (res: Res) => res.json().error?.code as string | undefined

  const setPolicy = async (policy: { archive?: string[]; delete?: string[] }) => {
    const res = await call('admin', 'PUT', '/api/users/record-policy', policy)
    expect(res.statusCode).toBe(200)
    clearRecordPolicyCache()
  }

  beforeAll(async () => {
    await prisma.$connect()
    const [{ current_database: db }] = await prisma.$queryRaw<Array<{ current_database: string }>>`SELECT current_database()`
    if (db === 'ship_erp') throw new Error('Refusing to run against the business database.')
    await fundAllCashboxes(prisma)
    app = await buildApp()
    await app.ready()
    for (const role of ['owner', 'admin', 'turkey', 'lebanon', 'finance']) {
      const res = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: `${role}@dev.shiperp.local`, password: TEST_PASSWORD } })
      tokens[role] = (res.json() as { token: string }).token
    }
  })

  afterAll(async () => {
    await call('admin', 'PUT', '/api/users/record-policy', { archive: DEFAULT_ARCHIVE, delete: DEFAULT_DELETE })
    if (adminsToRestore.length) await prisma.user.updateMany({ where: { id: { in: adminsToRestore } }, data: { active: true } })
    // Leave the user list as it was: remove the accounts this run created.
    // Their audit records point at them (set to empty on delete); the audit trail is permanent, so clean-up switches the guard off for this transaction.
    await prisma.$transaction([prisma.$executeRaw`SELECT set_config('ship_erp.maintenance', 'on', true)`, prisma.user.deleteMany({ where: { email: { startsWith: TAG.toLowerCase() } } })])
    await app.close()
    await prisma.$disconnect()
  })

  describe('user accounts belong to the Admin only', () => {
    it('only the Admin can see or manage users; the owner cannot', async () => {
      expect((await call('admin', 'GET', '/api/users')).statusCode).toBe(200)
      for (const role of ['owner', 'turkey', 'lebanon', 'finance']) {
        expect((await call(role, 'GET', '/api/users')).statusCode).toBe(403)
        const create = await call(role, 'POST', '/api/users', { name: 'x', email: `${uid('x')}@t.local`, password: 'Quiet-Harbor-Lantern-48', role: 'FINANCE' })
        expect(create.statusCode).toBe(403)
      }
    })

    it('the owner keeps every business permission except managing users', async () => {
      const me = (await call('owner', 'GET', '/api/auth/me')).json() as { permissions: string[] }
      expect(me.permissions).not.toContain('users:manage')
      for (const p of ['finance:sensitive', 'customers:override', 'handovers:net', 'records:delete', 'records:archive']) expect(me.permissions).toContain(p)
      const admin = (await call('admin', 'GET', '/api/auth/me')).json() as { permissions: string[] }
      expect(admin.permissions).toContain('users:manage')
    })

    it('the Admin creates an account that must set its own password, and can disable and reactivate it', async () => {
      const email = `${uid('staff')}@t.local`
      const temp = 'Quiet-Harbor-Lantern-48'
      const mine = 'Seven-Silver-Rivers-93'
      const created = await call('admin', 'POST', '/api/users', { name: 'Staff Test', email, password: temp, role: 'TURKEY_OPERATIONS' })
      expect(created.statusCode).toBe(200)
      const id = created.json().id as string
      expect(created.json().mustChangePassword).toBe(true)
      const login = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email, password: temp } })
      expect(login.statusCode).toBe(200)
      expect(login.json().user.mustChangePassword).toBe(true)
      const token = (login.json() as { token: string }).token
      const bearer = { authorization: `Bearer ${token}` }

      // until the person chooses a new password nothing else works
      const blocked = await app.inject({ method: 'GET', url: '/api/customers', headers: bearer })
      expect(blocked.statusCode).toBe(403)
      expect(blocked.json().error.code).toBe('PASSWORD_CHANGE_REQUIRED')
      const change = await app.inject({ method: 'POST', url: '/api/auth/change-password', headers: bearer, payload: { currentPassword: temp, newPassword: mine } })
      expect(change.statusCode, change.body).toBe(200)
      expect((await app.inject({ method: 'GET', url: '/api/customers', headers: bearer })).statusCode).toBe(200)

      // disabling ends the session at once and blocks sign in
      expect((await call('admin', 'PATCH', `/api/users/${id}`, { active: false })).statusCode).toBe(200)
      expect((await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email, password: mine } })).statusCode).toBe(401)
      expect((await app.inject({ method: 'GET', url: '/api/customers', headers: bearer })).statusCode).toBe(401)

      // reactivating does not bring the old session back; the person signs in again with their own password
      expect((await call('admin', 'PATCH', `/api/users/${id}`, { active: true })).statusCode).toBe(200)
      expect((await app.inject({ method: 'GET', url: '/api/customers', headers: bearer })).statusCode).toBe(401)
      const again = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email, password: mine } })
      expect(again.statusCode).toBe(200)
      expect(again.json().user.mustChangePassword).toBe(false)
      expect((await app.inject({ method: 'GET', url: '/api/customers', headers: { authorization: `Bearer ${again.json().token}` } })).statusCode).toBe(200)
    })

    it('nobody except an Admin can be given the right to manage users, and an Admin cannot lose it', async () => {
      const email = `${uid('esc')}@t.local`
      const bad = await call('admin', 'POST', '/api/users', { name: 'Esc', email, password: 'Quiet-Harbor-Lantern-48', role: 'FINANCE', permissions: ['users:manage', 'finance:read'] })
      expect(bad.statusCode).toBe(403)
      const ok = await call('admin', 'POST', '/api/users', { name: 'Esc', email, password: 'Quiet-Harbor-Lantern-48', role: 'FINANCE' })
      const id = ok.json().id as string
      const escalate = await call('admin', 'PATCH', `/api/users/${id}`, { permissions: ['users:manage', 'finance:read'] })
      expect(escalate.statusCode).toBe(403)
      const adminRow = await prisma.user.findFirstOrThrow({ where: { email: 'admin@dev.shiperp.local' } })
      expect((await call('admin', 'PATCH', `/api/users/${adminRow.id}`, { permissions: ['finance:read'] })).statusCode).toBe(403)
    })

    it('the last active Admin cannot be disabled or demoted', async () => {
      const admins = await prisma.user.findMany({ where: { role: 'ADMIN', active: true } })
      const keeper = admins.find((a) => a.email === 'admin@dev.shiperp.local')!
      for (const other of admins.filter((a) => a.id !== keeper.id)) {
        adminsToRestore.push(other.id)
        await prisma.user.update({ where: { id: other.id }, data: { active: false } })
      }
      const off = await call('admin', 'PATCH', `/api/users/${keeper.id}`, { active: false })
      expect(off.statusCode).toBe(422)
      expect(code(off)).toBe('LAST_ADMIN')
      const demote = await call('admin', 'PATCH', `/api/users/${keeper.id}`, { role: 'OWNER' })
      expect(demote.statusCode).toBe(422)
      expect(code(demote)).toBe('LAST_ADMIN')
      expect((await prisma.user.findUniqueOrThrow({ where: { id: keeper.id } })).active).toBe(true)
      await prisma.user.updateMany({ where: { id: { in: adminsToRestore } }, data: { active: true } })
      adminsToRestore.length = 0
      // With a second Admin active, one may step down.
      const second = await call('admin', 'POST', '/api/users', { name: 'Second Admin', email: `${uid('adm')}@t.local`, password: 'Quiet-Harbor-Lantern-48', role: 'ADMIN' })
      expect(second.statusCode).toBe(200)
      expect((await call('admin', 'PATCH', `/api/users/${second.json().id}`, { active: false })).statusCode).toBe(200)
    })
  })

  describe('who may archive and delete is controlled by the Admin', () => {
    it('only the Admin can read or change the policy', async () => {
      expect((await call('admin', 'GET', '/api/users/record-policy')).statusCode).toBe(200)
      for (const role of ['owner', 'turkey', 'finance']) {
        expect((await call(role, 'GET', '/api/users/record-policy')).statusCode).toBe(403)
        expect((await call(role, 'PUT', '/api/users/record-policy', { delete: ['TURKEY_OPERATIONS'] })).statusCode).toBe(403)
      }
    })

    it('Admin always keeps both rights, whatever the policy says', async () => {
      const res = await call('admin', 'PUT', '/api/users/record-policy', { archive: [], delete: [] })
      expect(res.statusCode).toBe(200)
      expect(res.json().policy.archive).toContain('ADMIN')
      expect(res.json().policy.delete).toContain('ADMIN')
      clearRecordPolicyCache()
      await setPolicy({ archive: DEFAULT_ARCHIVE, delete: DEFAULT_DELETE })
    })

    it('customers: archive and restore need the archive right; delete needs the delete right and no history', async () => {
      const make = async () => (await call('turkey', 'POST', '/api/customers', { name: uid('cust'), phone: phone() })).json().id as string
      const id = await make()

      expect((await call('turkey', 'PATCH', `/api/customers/${id}`, { status: 'INACTIVE' })).statusCode).toBe(200)
      expect((await call('turkey', 'PATCH', `/api/customers/${id}`, { status: 'ACTIVE' })).statusCode).toBe(200)

      // The Admin takes archiving away from Turkey. Editing other fields still works.
      await setPolicy({ archive: ['OWNER', 'ADMIN', 'LEBANON_OPERATIONS', 'FINANCE'] })
      expect((await call('turkey', 'PATCH', `/api/customers/${id}`, { status: 'INACTIVE' })).statusCode).toBe(403)
      expect((await call('turkey', 'PATCH', `/api/customers/${id}`, { notes: 'still editable' })).statusCode).toBe(200)
      expect((await call('owner', 'PATCH', `/api/customers/${id}`, { status: 'INACTIVE' })).statusCode).toBe(200)
      expect((await call('turkey', 'PATCH', `/api/customers/${id}`, { status: 'ACTIVE' })).statusCode).toBe(403)
      expect((await call('owner', 'PATCH', `/api/customers/${id}`, { status: 'ACTIVE' })).statusCode).toBe(200)
      await setPolicy({ archive: DEFAULT_ARCHIVE })

      // Delete: Turkey has no delete right by default.
      expect((await call('turkey', 'DELETE', `/api/customers/${id}`)).statusCode).toBe(403)
      expect((await call('turkey', 'GET', `/api/customers/${id}/delete-eligibility`)).statusCode).toBe(403)
      expect((await call('owner', 'GET', `/api/customers/${id}/delete-eligibility`)).json().canHardDelete).toBe(true)

      // A customer with money history cannot be deleted by anyone.
      const withHistory = await make()
      const account = await prisma.account.findFirstOrThrow({ where: { customerId: withHistory } })
      const owner = await prisma.user.findFirstOrThrow({ where: { email: 'owner@dev.shiperp.local' } })
      const usd = await prisma.currency.findUniqueOrThrow({ where: { code: 'USD' } })
      await prisma.ledgerEntry.create({
        data: { accountId: account.id, entryNumber: uid('LED'), type: 'ADJUSTMENT', referenceType: 'MANUAL', description: 'test', debit: '10', credit: '0', currencyId: usd.id, occurredAt: new Date(), createdById: owner.id },
      })
      const refused = await call('admin', 'DELETE', `/api/customers/${withHistory}`)
      expect(refused.statusCode).toBe(409)
      expect(refused.json().error.details.blockers.length).toBeGreaterThan(0)
      expect(await prisma.customer.count({ where: { id: withHistory } })).toBe(1)

      // Allowed for a role the Admin trusts with delete, only when the record is clean.
      await setPolicy({ delete: ['OWNER', 'ADMIN', 'TURKEY_OPERATIONS'] })
      expect((await call('turkey', 'DELETE', `/api/customers/${id}`)).statusCode).toBe(200)
      expect(await prisma.customer.count({ where: { id } })).toBe(0)
      expect(await prisma.account.count({ where: { customerId: id } })).toBe(0)
      expect(await prisma.auditLog.count({ where: { entityType: 'Customer', entityId: id, action: 'DELETE' } })).toBe(1)
      await setPolicy({ delete: DEFAULT_DELETE })
    })

    it('loads and shipments: delete needs the delete right; a load with shipments is kept', async () => {
      const usd = await prisma.currency.findUniqueOrThrow({ where: { code: 'USD' } })
      const goodsType = await prisma.goodsType.findFirstOrThrow()
      const customerId = (await call('turkey', 'POST', '/api/customers', { name: uid('cust'), phone: phone() })).json().id as string
      const merchantId = (await call('turkey', 'POST', '/api/merchants', { name: uid('merch') })).json().id as string

      const emptyLoad = (await call('turkey', 'POST', '/api/loads', { method: 'AIR' })).json().id as string
      expect((await call('turkey', 'GET', `/api/loads/${emptyLoad}/delete-eligibility`)).statusCode).toBe(403)
      expect((await call('turkey', 'DELETE', `/api/loads/${emptyLoad}`)).statusCode).toBe(403)
      expect((await call('owner', 'GET', `/api/loads/${emptyLoad}/delete-eligibility`)).json().canHardDelete).toBe(true)
      expect((await call('owner', 'DELETE', `/api/loads/${emptyLoad}`)).statusCode).toBe(200)
      expect(await prisma.load.count({ where: { id: emptyLoad } })).toBe(0)
      expect(await prisma.auditLog.count({ where: { entityType: 'Load', entityId: emptyLoad, action: 'DELETE' } })).toBe(1)

      const busyLoad = (await call('turkey', 'POST', '/api/loads', { method: 'AIR' })).json().id as string
      const shipment = await call('turkey', 'POST', '/api/shipments', {
        customerId, merchantId, goodsTypeId: goodsType.id, method: 'AIR', parcels: 1, pieces: 1, weightKg: '2.000',
        goodsValue: '10.00', goodsCurrencyId: usd.id, shippingCurrencyId: usd.id, loadId: busyLoad,
      })
      expect(shipment.statusCode).toBe(200)
      const refused = await call('admin', 'DELETE', `/api/loads/${busyLoad}`)
      expect(refused.statusCode).toBe(409)
      expect(refused.json().error.details.blockers.length).toBeGreaterThan(0)
      expect(await prisma.load.count({ where: { id: busyLoad } })).toBe(1)

      const loose = await call('turkey', 'POST', '/api/shipments', {
        customerId, merchantId, goodsTypeId: goodsType.id, method: 'AIR', parcels: 1, pieces: 1, weightKg: '1.000',
        goodsValue: '5.00', goodsCurrencyId: usd.id, shippingCurrencyId: usd.id,
      })
      const shipmentId = loose.json().id as string
      expect((await call('turkey', 'DELETE', `/api/shipments/${shipmentId}`)).statusCode).toBe(403)
      expect((await call('turkey', 'POST', `/api/shipments/${shipmentId}/archive`)).statusCode).toBe(200)
      expect((await call('turkey', 'POST', `/api/shipments/${shipmentId}/restore`)).statusCode).toBe(200)
      expect((await call('owner', 'DELETE', `/api/shipments/${shipmentId}`)).statusCode).toBe(200)
    })

    it('merchants: archive, restore and safe delete', async () => {
      const id = (await call('turkey', 'POST', '/api/merchants', { name: uid('merch') })).json().id as string
      expect((await call('turkey', 'PATCH', `/api/merchants/${id}`, { status: 'INACTIVE' })).statusCode).toBe(200)
      expect((await call('turkey', 'PATCH', `/api/merchants/${id}`, { status: 'ACTIVE' })).statusCode).toBe(200)
      expect((await call('turkey', 'DELETE', `/api/merchants/${id}`)).statusCode).toBe(403)
      expect((await call('owner', 'DELETE', `/api/merchants/${id}`)).statusCode).toBe(200)
      expect(await prisma.merchant.count({ where: { id } })).toBe(0)
    })

    it('employees: archive, restore and delete only when there is no advance or expense history', async () => {
      const mk = async () => (await call('finance', 'POST', '/api/employees', { name: uid('emp'), phone: phone(), roleTitle: 'Clerk', department: 'Admin' })).json().id as string
      const clean = await mk()
      expect((await call('finance', 'PATCH', `/api/employees/${clean}`, { status: 'INACTIVE' })).statusCode).toBe(200)
      expect((await call('finance', 'PATCH', `/api/employees/${clean}`, { status: 'ACTIVE' })).statusCode).toBe(200)
      expect((await call('finance', 'DELETE', `/api/employees/${clean}`)).statusCode).toBe(403)
      expect((await call('owner', 'GET', `/api/employees/${clean}/delete-eligibility`)).json().canHardDelete).toBe(true)
      expect((await call('owner', 'DELETE', `/api/employees/${clean}`)).statusCode).toBe(200)
      expect(await prisma.employee.count({ where: { id: clean } })).toBe(0)

      const withAdvance = await mk()
      const usd = await prisma.currency.findUniqueOrThrow({ where: { code: 'USD' } })
      const cashbox = await prisma.account.findFirstOrThrow({ where: { type: 'INTERNAL', currencyId: usd.id, label: { contains: 'Lebanon', mode: 'insensitive' } } })
      await fundCashbox(prisma, cashbox.id)
      const empAccount = await prisma.account.findFirstOrThrow({ where: { employeeId: withAdvance } })
      const advance = await call('finance', 'POST', '/api/advances', { employeeAccountId: empAccount.id, amount: '25.00', description: 'test advance', cashboxAccountId: cashbox.id })
      expect(advance.statusCode).toBe(200)
      const refused = await call('owner', 'DELETE', `/api/employees/${withAdvance}`)
      expect(refused.statusCode).toBe(409)
      expect(await prisma.employee.count({ where: { id: withAdvance } })).toBe(1)
      expect((await call('finance', 'PATCH', `/api/employees/${withAdvance}`, { status: 'INACTIVE' })).statusCode).toBe(200)
    })

    it('drivers: a driver with a login cannot be deleted; a clean driver can; archive follows the policy', async () => {
      const area = await prisma.area.findFirstOrThrow()
      const mk = async () => (await call('lebanon', 'POST', '/api/drivers', { name: uid('drv'), phone: phone(), areaIds: [area.id] })).json().id as string
      const clean = await mk()
      expect((await call('lebanon', 'PATCH', `/api/drivers/${clean}`, { status: 'OFF_DUTY' })).statusCode).toBe(200)
      expect((await call('lebanon', 'PATCH', `/api/drivers/${clean}`, { status: 'ACTIVE' })).statusCode).toBe(200)
      expect((await call('lebanon', 'DELETE', `/api/drivers/${clean}`)).statusCode).toBe(403)
      expect((await call('owner', 'DELETE', `/api/drivers/${clean}`)).statusCode).toBe(200)

      const loginDriver = await prisma.driver.findFirstOrThrow({ where: { user: { isNot: null } } })
      const refused = await call('owner', 'DELETE', `/api/drivers/${loginDriver.id}`)
      expect(refused.statusCode).toBe(409)
      expect(await prisma.driver.count({ where: { id: loginDriver.id } })).toBe(1)
    })
  })
})
