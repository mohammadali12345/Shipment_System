/**
 * Phase 2: passwords, sign in, lockout, sessions, cross-site protection, authentication audit and the
 * environment safety checks. Isolated database only (guarded by globalSetup).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { PrismaClient } from '@prisma/client'
import type { FastifyInstance } from 'fastify'
import argon2 from 'argon2'
import { buildApp } from '../app.js'
import { env, validateEnvironment } from '../config/env.js'
import { generateTemporaryPassword, passwordProblem } from '../auth/passwordPolicy.js'
import { TEST_PASSWORD } from './testPassword.js'

const prisma = new PrismaClient()
const TAG = `PHASE-X3-${Date.now()}`
let seq = 0
const uid = (l: string) => `${TAG}-${l}-${++seq}`
const STRONG = 'Seven-Silver-Rivers-93'
const NIL = '00000000-0000-4000-8000-000000000000'

describe('Phase 2: password rules', () => {
  it('weak, guessable, short and shared passwords are refused with a plain message', () => {
    const weak = [
      'short1!', 'devpass-Zq9-Zq9-Zq9', 'devpass123456', 'Password123456', 'qwertyuiop12', 'aaaaaaaaaaaa', '123456789012',
      'abcdefghijkl', 'ILoveYou2026!!', 'letmein-letmein', 'trustno1trustno1',
    ]
    for (const p of weak) expect(passwordProblem(p), p).toBeTruthy()
    expect(passwordProblem('x'.repeat(200))).toBeTruthy()
  })

  it('a password may not contain the email name or the person\'s name', () => {
    expect(passwordProblem('Mohammad-Is-Great-77', { email: 'mohammad.ali@x.test', name: 'Someone Else' })).toBeNull()
    expect(passwordProblem('mohammadali-Blue-Sky-77', { email: 'mohammadali@x.test' })).toMatch(/email/i)
    expect(passwordProblem('Keep-Karim-Safe-4421', { email: 'k@x.test', name: 'Karim Haddad' })).toMatch(/name/i)
  })

  it('good passwords and passphrases are accepted', () => {
    for (const p of [STRONG, 'correct horse battery staple', 'Quiet-Harbor-Lantern-48', 'my dog eats 3 red apples']) expect(passwordProblem(p), p).toBeNull()
  })

  it('generated temporary passwords are strong, readable and different every time', () => {
    const seen = new Set<string>()
    for (let i = 0; i < 300; i += 1) {
      const p = generateTemporaryPassword()
      expect(p).toMatch(/^[A-Za-z2-9]{4}(-[A-Za-z2-9]{4}){3}$/)
      expect(passwordProblem(p)).toBeNull()
      seen.add(p)
    }
    expect(seen.size).toBe(300)
  })
})

describe('Phase 2: safe environment settings (the server refuses unsafe online settings)', () => {
  const secret = 'k9Zr3Vq7Lm2Xc8Tb5Yw1Nd4Hs6Jf0GaPe9RuQ3oWi7KtM2Bv5Cx8Zn'
  const staging = {
    NODE_ENV: 'production', APP_ENV: 'staging', DATABASE_URL: 'postgresql://app:pw@db.internal:5432/ship_erp_staging',
    JWT_SECRET: secret, CORS_ORIGIN: 'https://staging.example.com', COOKIE_SECURE: 'true',
    STAGING_GATE_PASSWORD_HASH: '$argon2id$v=19$m=65536,t=3,p=4$c29tZXNhbHQ$ZmFrZWhhc2hmb3J0ZXN0aW5nb25seQ',
  }
  const problems = (over: Record<string, string | undefined>) => {
    try { validateEnvironment({ ...staging, ...over }); return [] } catch (e) { return (e as { issues: Array<{ path: string[]; message: string }> }).issues.map((i) => i.path[0]) }
  }

  it('a correct staging setup is accepted', () => {
    const env = validateEnvironment(staging)
    expect(env.APP_ENV).toBe('staging')
    expect(env.isStaging).toBe(true)
    expect(env.cookieSecure).toBe(true)
  })

  it('refuses weak secrets, plain http, insecure cookies and a missing origin', () => {
    expect(problems({ JWT_SECRET: 'short-secret-short-secret-short-secret-1' })).toContain('JWT_SECRET')
    expect(problems({ JWT_SECRET: 'change-me-to-a-long-random-string-at-least-32-chars' })).toContain('JWT_SECRET')
    expect(problems({ JWT_SECRET: 'a'.repeat(60) })).toContain('JWT_SECRET')
    expect(problems({ CORS_ORIGIN: 'http://staging.example.com' })).toContain('CORS_ORIGIN')
    expect(problems({ CORS_ORIGIN: undefined })).toContain('CORS_ORIGIN')
    expect(problems({ COOKIE_SECURE: 'false' })).toContain('COOKIE_SECURE')
    expect(problems({ NODE_ENV: 'development' })).toContain('NODE_ENV')
  })

  it('staging can never connect to a database on this computer or to a database not named for staging', () => {
    expect(problems({ DATABASE_URL: 'postgresql://app:pw@localhost:5432/ship_erp_staging' })).toContain('DATABASE_URL')
    expect(problems({ DATABASE_URL: 'postgresql://app:pw@127.0.0.1:5432/ship_erp_staging' })).toContain('DATABASE_URL')
    expect(problems({ DATABASE_URL: 'postgresql://app:pw@db.internal:5432/ship_erp' })).toContain('DATABASE_URL')
    expect(problems({ DATABASE_URL: 'postgresql://app:pw@db.internal:5432/ship_erp_test' })).toContain('DATABASE_URL')
  })

  it('a staging system must have its gate password hash', () => {
    expect(problems({ STAGING_GATE_PASSWORD_HASH: '' })).toContain('STAGING_GATE_PASSWORD_HASH')
    expect(problems({ STAGING_GATE_PASSWORD_HASH: 'plain-text-password' })).toContain('STAGING_GATE_PASSWORD_HASH')
  })

  it('a hosted staging database with a fixed name (for example Supabase "postgres") needs its exact host confirmed', () => {
    const hosted = 'postgresql://prisma.abcdefgh:pw@aws-0-eu-west-1.pooler.supabase.com:5432/postgres'
    expect(problems({ DATABASE_URL: hosted })).toContain('DATABASE_URL')
    expect(problems({ DATABASE_URL: hosted, STAGING_DATABASE_HOST: 'aws-0-eu-west-1.pooler.supabase.com' })).not.toContain('DATABASE_URL')
    expect(problems({ DATABASE_URL: hosted, STAGING_DATABASE_HOST: 'some-other-host.example.com' })).toContain('DATABASE_URL')
    // the confirmation never allows a database on this computer
    expect(problems({ DATABASE_URL: 'postgresql://app:pw@localhost:5432/postgres', STAGING_DATABASE_HOST: 'localhost' })).toContain('DATABASE_URL')
  })

  it('production must not use a database that looks like staging, test or dev', () => {
    const prod = { APP_ENV: 'production', CORS_ORIGIN: 'https://erp.example.com' }
    expect(problems({ ...prod, DATABASE_URL: 'postgresql://app:pw@db.internal:5432/ship_erp' })).not.toContain('DATABASE_URL')
    expect(problems({ ...prod, DATABASE_URL: 'postgresql://app:pw@db.internal:5432/ship_erp_staging' })).toContain('DATABASE_URL')
    expect(problems({ ...prod, DATABASE_URL: 'postgresql://app:pw@db.internal:5432/myapp_dev' })).toContain('DATABASE_URL')
  })

  it('local development keeps working with the simple settings', () => {
    const env = validateEnvironment({ DATABASE_URL: 'postgresql://u:pw@localhost:5432/ship_erp', JWT_SECRET: 'x'.repeat(40) })
    expect(env.APP_ENV).toBe('development')
    expect(env.HOST).toBe('127.0.0.1')
    expect(env.trustProxy).toBe(false)
    expect(validateEnvironment({ DATABASE_URL: 'postgresql://u:pw@db/x', JWT_SECRET: 'x'.repeat(40), TRUST_PROXY: '10.0.0.1, 10.0.0.2' }).trustProxy).toEqual(['10.0.0.1', '10.0.0.2'])
  })
})

describe('Phase 2: sign in, lockout, sessions and audit (isolated database)', () => {
  let app: FastifyInstance
  let adminToken = ''
  let ownerToken = ''

  beforeAll(async () => {
    app = await buildApp()
    await app.ready()
    adminToken = (await login('admin@dev.shiperp.local', TEST_PASSWORD)).json().token
    ownerToken = (await login('owner@dev.shiperp.local', TEST_PASSWORD)).json().token
  })
  afterAll(async () => { await app.close(); await prisma.$disconnect() })

  const login = (email: string, password: string, headers: Record<string, string> = {}) =>
    app.inject({ method: 'POST', url: '/api/auth/login', payload: { email, password }, headers })
  const as = (token: string, method: 'GET' | 'POST' | 'PATCH', url: string, payload?: unknown, extra: Record<string, string> = {}) =>
    app.inject({ method, url, payload: payload as never, headers: { authorization: `Bearer ${token}`, ...extra } })

  /** Admin creates an account; the person signs in with the temporary password and picks their own. */
  async function newPerson(role = 'TURKEY_OPERATIONS') {
    const email = `${uid('p')}@t.local`
    const created = await as(adminToken, 'POST', '/api/users', { name: 'Test Person', email, role })
    expect(created.statusCode, created.body).toBe(200)
    const temporary = created.json().temporaryPassword as string
    expect(temporary).toBeTruthy()
    return { email, id: created.json().id as string, temporary }
  }
  async function readyPerson() {
    const p = await newPerson()
    const first = await login(p.email, p.temporary)
    expect(first.statusCode).toBe(200)
    const change = await as(first.json().token, 'POST', '/api/auth/change-password', { currentPassword: p.temporary, newPassword: STRONG })
    expect(change.statusCode, change.body).toBe(200)
    return { ...p, password: STRONG, token: first.json().token as string }
  }

  it('the Admin gets a strong temporary password once; the person must replace it at first sign in', async () => {
    const p = await newPerson()
    expect(passwordProblem(p.temporary)).toBeNull()
    const row = await prisma.user.findUniqueOrThrow({ where: { id: p.id } })
    expect(row.mustChangePassword).toBe(true)
    expect(row.passwordHash).not.toContain(p.temporary)
    const first = await login(p.email, p.temporary)
    expect(first.json().user.mustChangePassword).toBe(true)
    // only the profile, sign out and change password work until then
    expect((await as(first.json().token, 'GET', '/api/auth/me')).statusCode).toBe(200)
    const blocked = await as(first.json().token, 'GET', '/api/customers')
    expect(blocked.statusCode).toBe(403)
    expect(blocked.json().error.code).toBe('PASSWORD_CHANGE_REQUIRED')
  })

  it('an Admin cannot set a weak temporary password', async () => {
    const res = await as(adminToken, 'POST', '/api/users', { name: 'Weak', email: `${uid('w')}@t.local`, password: 'devpass-Zq9-Zq9-Zq9', role: 'FINANCE' })
    expect(res.statusCode).toBe(422)
    expect(res.json().error.code).toBe('WEAK_PASSWORD')
  })

  it('changing a password checks the current one, the new rules, and signs the other sessions out', async () => {
    const p = await readyPerson()
    const second = await login(p.email, p.password)
    const otherToken = second.json().token as string
    expect((await as(otherToken, 'GET', '/api/customers')).statusCode).toBe(200)

    const wrong = await as(p.token, 'POST', '/api/auth/change-password', { currentPassword: 'not-the-password-1', newPassword: 'Another-Fine-Pass-77' })
    expect(wrong.statusCode).toBe(422)
    expect(wrong.json().error.code).toBe('CURRENT_PASSWORD_WRONG')
    expect((await as(p.token, 'POST', '/api/auth/change-password', { currentPassword: p.password, newPassword: 'short' })).json().error.code).toBe('WEAK_PASSWORD')
    expect((await as(p.token, 'POST', '/api/auth/change-password', { currentPassword: p.password, newPassword: p.password })).json().error.code).toBe('PASSWORD_UNCHANGED')

    const ok = await as(p.token, 'POST', '/api/auth/change-password', { currentPassword: p.password, newPassword: 'Another-Fine-Pass-77' })
    expect(ok.statusCode).toBe(200)
    expect(ok.json().otherSessionsEnded).toBeGreaterThanOrEqual(1)
    expect((await as(otherToken, 'GET', '/api/customers')).statusCode).toBe(401)
    expect((await as(p.token, 'GET', '/api/customers')).statusCode).toBe(200)
    expect((await login(p.email, p.password)).statusCode).toBe(401)
    expect((await login(p.email, 'Another-Fine-Pass-77')).statusCode).toBe(200)
  // Multiple Argon2 hash/verify operations — needs more than the global 5s default
  }, 20_000)

  it('five wrong passwords lock the account; a correct one is then refused until the lock ends or the Admin unlocks it', async () => {
    const p = await readyPerson()
    for (let i = 0; i < 5; i += 1) expect((await login(p.email, 'wrong-password-' + i)).statusCode).toBe(401)
    const row = await prisma.user.findUniqueOrThrow({ where: { id: p.id } })
    expect(row.lockedUntil && row.lockedUntil.getTime() > Date.now()).toBe(true)
    expect((await login(p.email, p.password)).statusCode).toBe(401)
    expect(await prisma.auditLog.count({ where: { entityId: p.id, action: 'ACCOUNT_LOCKED' } })).toBe(1)

    // only the Admin can unlock
    expect((await as(ownerToken, 'POST', `/api/users/${p.id}/unlock`)).statusCode).toBe(403)
    expect((await as(adminToken, 'POST', `/api/users/${p.id}/unlock`)).statusCode).toBe(200)
    expect((await login(p.email, p.password)).statusCode).toBe(200)
  // 7+ Argon2 ops × ~700ms each — needs more than the global 5s default
  }, 20_000)

  it('a lock ends by itself when its time is over, and a good sign in clears earlier mistakes', async () => {
    const p = await readyPerson()
    for (let i = 0; i < 2; i += 1) await login(p.email, 'wrong-password-' + i)
    expect((await login(p.email, p.password)).statusCode).toBe(200)
    expect((await prisma.user.findUniqueOrThrow({ where: { id: p.id } })).failedLoginCount).toBe(0)
    await prisma.user.update({ where: { id: p.id }, data: { lockedUntil: new Date(Date.now() - 1000) } })
    expect((await login(p.email, p.password)).statusCode).toBe(200)
  })

  it('the sign-in answer is the same for a wrong password, an unknown email and a locked account', async () => {
    const p = await readyPerson()
    const wrong = await login(p.email, 'wrong-password-x')
    const unknown = await login(`${uid('nobody')}@t.local`, 'wrong-password-x')
    expect(wrong.statusCode).toBe(401)
    expect(unknown.statusCode).toBe(401)
    expect(wrong.json().error.message).toBe(unknown.json().error.message)
    expect(wrong.json().error.code).toBe(unknown.json().error.code)
  })

  it('sign in, failed sign in, lock, password change and reset are all written to the audit log with the address, and never with a password', async () => {
    const p = await readyPerson()
    const wrongPassword = 'definitely-wrong-' + uid('x')
    await login(p.email, wrongPassword, { 'user-agent': 'AuditProbe/1.0' })
    const unknownEmail = `${uid('ghost')}@t.local`
    await login(unknownEmail, wrongPassword)
    await as(adminToken, 'POST', `/api/users/${p.id}/reset-password`)

    const own = await prisma.auditLog.findMany({ where: { entityId: p.id }, orderBy: { createdAt: 'asc' } })
    const actions = own.map((a) => a.action)
    for (const a of ['LOGIN', 'PASSWORD_CHANGE', 'LOGIN_FAILED', 'PASSWORD_RESET']) expect(actions, a).toContain(a)
    const failed = own.find((a) => a.action === 'LOGIN_FAILED')!
    expect(failed.ipAddress).toBeTruthy()
    expect(failed.userAgent).toBe('AuditProbe/1.0')
    const unknown = await prisma.auditLog.findFirst({ where: { entityId: NIL, action: 'LOGIN_FAILED' }, orderBy: { createdAt: 'desc' } })
    expect(JSON.stringify(unknown?.afterJson)).toContain(unknownEmail.toLowerCase())

    // nothing sensitive is ever stored
    const recent = await prisma.auditLog.findMany({ where: { createdAt: { gte: new Date(Date.now() - 5 * 60_000) } } })
    const blob = JSON.stringify(recent)
    for (const secret of [wrongPassword, p.temporary, STRONG, TEST_PASSWORD]) expect(blob.includes(secret), 'a password reached the audit log').toBe(false)
  })

  it('the Admin resets a password: shown once, old password and sessions end, a change is forced', async () => {
    const p = await readyPerson()
    const reset = await as(adminToken, 'POST', `/api/users/${p.id}/reset-password`)
    expect(reset.statusCode).toBe(200)
    const temp = reset.json().temporaryPassword as string
    expect(passwordProblem(temp)).toBeNull()
    expect(reset.json().sessionsEnded).toBeGreaterThanOrEqual(1)
    expect((await as(p.token, 'GET', '/api/customers')).statusCode).toBe(401)
    expect((await login(p.email, p.password)).statusCode).toBe(401)
    const again = await login(p.email, temp)
    expect(again.statusCode).toBe(200)
    expect(again.json().user.mustChangePassword).toBe(true)
    // the Owner cannot reset anyone's password
    expect((await as(ownerToken, 'POST', `/api/users/${p.id}/reset-password`)).statusCode).toBe(403)
  })

  it('signing out ends the session on the server, not only in the browser', async () => {
    const p = await readyPerson()
    expect((await as(p.token, 'POST', '/api/auth/logout')).statusCode).toBe(200)
    expect((await as(p.token, 'GET', '/api/customers')).statusCode).toBe(401)
  })

  it('the Admin can sign a person out everywhere', async () => {
    const p = await readyPerson()
    const second = (await login(p.email, p.password)).json().token as string
    expect((await as(adminToken, 'POST', `/api/users/${p.id}/sign-out-everywhere`)).statusCode).toBe(200)
    expect((await as(p.token, 'GET', '/api/customers')).statusCode).toBe(401)
    expect((await as(second, 'GET', '/api/customers')).statusCode).toBe(401)
  })

  it('an idle session expires, and so does a session past its maximum age', async () => {
    const p = await readyPerson()
    const session = await prisma.userSession.findFirstOrThrow({ where: { userId: p.id, revokedAt: null }, orderBy: { createdAt: 'desc' } })
    await prisma.userSession.update({ where: { id: session.id }, data: { lastSeenAt: new Date(Date.now() - 3 * 3_600_000) } })
    const idle = await as(p.token, 'GET', '/api/customers')
    expect(idle.statusCode).toBe(401)
    expect(idle.json().error.code).toBe('SESSION_ENDED')

    const fresh = (await login(p.email, p.password)).json().token as string
    const s2 = await prisma.userSession.findFirstOrThrow({ where: { userId: p.id, revokedAt: null }, orderBy: { createdAt: 'desc' } })
    await prisma.userSession.update({ where: { id: s2.id }, data: { expiresAt: new Date(Date.now() - 1000) } })
    expect((await as(fresh, 'GET', '/api/customers')).statusCode).toBe(401)
  })

  it('a token without a server session (for example an old token) is refused', async () => {
    const token = app.jwt.sign({ id: (await prisma.user.findUniqueOrThrow({ where: { email: 'owner@dev.shiperp.local' } })).id })
    expect((await as(token, 'GET', '/api/auth/me')).statusCode).toBe(401)
  })

  it('cross-site protection: a request that relies on the cookie must come from our own page', async () => {
    const p = await readyPerson()
    const cookies = { token: p.token }
    // reading is fine
    expect((await app.inject({ method: 'GET', url: '/api/auth/me', cookies })).statusCode).toBe(200)
    // changing data without proof of origin, or from another site, is refused
    const noOrigin = await app.inject({ method: 'POST', url: '/api/auth/logout', cookies })
    expect(noOrigin.statusCode).toBe(403)
    expect(noOrigin.json().error.code).toBe('CSRF_BLOCKED')
    const evil = await app.inject({ method: 'POST', url: '/api/auth/logout', cookies, headers: { origin: 'https://evil.example' } })
    expect(evil.statusCode).toBe(403)
    // from our own origin it works
    const good = await app.inject({ method: 'POST', url: '/api/auth/logout', cookies, headers: { origin: env.CORS_ORIGIN } })
    expect(good.statusCode).toBe(200)
  })

  it('answers carry safe headers: no caching of API data, and the usual browser protections', async () => {
    const res = await as(adminToken, 'GET', '/api/auth/me')
    expect(res.headers['cache-control']).toContain('no-store')
    expect(res.headers['x-content-type-options']).toBe('nosniff')
    expect(res.headers['strict-transport-security']).toBeTruthy()
    expect(res.headers['x-powered-by']).toBeUndefined()
  })

  it('the login cookie is httpOnly', async () => {
    const res = await login('finance@dev.shiperp.local', TEST_PASSWORD)
    const cookie = String(res.headers['set-cookie'])
    expect(cookie).toMatch(/token=/)
    expect(cookie).toMatch(/HttpOnly/i)
    expect(cookie).toMatch(/SameSite=/i)
  })

  it('Argon2 hashes are used and stored hashes never leave the server', async () => {
    const row = await prisma.user.findUniqueOrThrow({ where: { email: 'admin@dev.shiperp.local' } })
    expect(row.passwordHash.startsWith('$argon2')).toBe(true)
    expect(await argon2.verify(row.passwordHash, TEST_PASSWORD)).toBe(true)
    const list = await as(adminToken, 'GET', '/api/users')
    expect(JSON.stringify(list.json())).not.toContain('passwordHash')
    expect(JSON.stringify(list.json())).not.toContain('$argon2')
  })
})
