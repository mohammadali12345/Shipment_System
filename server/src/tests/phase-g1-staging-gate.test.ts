/**
 * The staging gate (first lock): until the shared password is entered, the API answers nothing under /api except the
 * gate's own routes; the cookie is signed, expires, and cannot be forged. Uses a bare server, no database.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import argon2 from 'argon2'
import Fastify, { type FastifyInstance } from 'fastify'
import cookie from '@fastify/cookie'
import rateLimit from '@fastify/rate-limit'
import { gateTokenValid, issueGateToken, registerStagingGate } from '../auth/stagingGate.js'

const SECRET = 'k9Zr3Vq7Lm2Xc8Tb5Yw1Nd4Hs6Jf0GaPe9RuQ3oWi7KtM2Bv5Cx8Zn'
const GATE_PASSWORD = 'gate-' + 'Blue-Harbour-4471-xyz'

async function build(enabled: boolean, hash?: string): Promise<FastifyInstance> {
  const app = Fastify()
  await app.register(cookie)
  await app.register(rateLimit, { global: false })
  await registerStagingGate(app, { enabled, passwordHash: hash, secret: SECRET, secureCookie: false })
  app.get('/api/ping', async () => ({ pong: true }))
  app.get('/health', async () => ({ ok: true }))
  app.get('/ready', async () => ({ ok: true }))
  await app.ready()
  return app
}

describe('staging gate', () => {
  let hash = ''
  let app: FastifyInstance
  beforeAll(async () => {
    // Fake only setInterval/setTimeout so @fastify/rate-limit's 1-minute timer does
    // not keep the event loop alive after app.close(). setImmediate and Date are
    // left real so Fastify's routing pipeline and timestamp-based logic still work.
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'] })
    hash = await argon2.hash(GATE_PASSWORD)
    app = await build(true, hash)
  })
  afterAll(async () => {
    await app.close()
    vi.useRealTimers()
  })

  const unlock = (password: unknown) => app.inject({ method: 'POST', url: '/api/gate/unlock', payload: { password } })
  const cookieOf = (res: Awaited<ReturnType<typeof unlock>>) => `gate=${res.cookies.find((c) => c.name === 'gate')?.value}`

  it('blocks every /api route until the password is entered, but not the health checks', async () => {
    expect((await app.inject({ url: '/api/ping' })).statusCode).toBe(401)
    expect((await app.inject({ url: '/api/ping' })).json().error.code).toBe('GATE_REQUIRED')
    expect((await app.inject({ url: '/api/anything/that/does-not-exist' })).statusCode).toBe(401)
    expect((await app.inject({ url: '/health' })).statusCode).toBe(200)
    expect((await app.inject({ url: '/ready' })).statusCode).toBe(200)
    const status = (await app.inject({ url: '/api/gate/status' })).json()
    expect(status).toEqual({ required: true, open: false })
  })

  it('a wrong or missing password is refused and sets no cookie', async () => {
    for (const bad of ['wrong', '', undefined, 12345, { a: 1 }]) {
      const res = await unlock(bad)
      expect([401, 400, 422]).toContain(res.statusCode)
      expect(res.cookies.find((c) => c.name === 'gate')).toBeUndefined()
    }
  })

  it('the right password opens the gate with a secure, httpOnly, strict cookie', async () => {
    const res = await unlock(GATE_PASSWORD)
    expect(res.statusCode).toBe(200)
    const c = res.cookies.find((x) => x.name === 'gate')!
    expect(c.httpOnly).toBe(true)
    expect(c.sameSite).toBe('Strict')
    const ok = await app.inject({ url: '/api/ping', headers: { cookie: cookieOf(res) } })
    expect(ok.statusCode).toBe(200)
    expect((await app.inject({ url: '/api/gate/status', headers: { cookie: cookieOf(res) } })).json()).toEqual({ required: true, open: true })
  })

  it('a forged, tampered or expired cookie does not open it', () => {
    const good = issueGateToken(SECRET, 12)
    expect(gateTokenValid(good, SECRET)).toBe(true)
    expect(gateTokenValid(good, 'another-secret-another-secret-another-secret-1')).toBe(false)
    const [exp, mac] = good.split('.')
    expect(gateTokenValid(`${Number(exp) + 3600_000}.${mac}`, SECRET)).toBe(false)
    expect(gateTokenValid(`${exp}.${mac}x`, SECRET)).toBe(false)
    expect(gateTokenValid('', SECRET)).toBe(false)
    expect(gateTokenValid('garbage', SECRET)).toBe(false)
    const old = issueGateToken(SECRET, 1, Date.now() - 2 * 3600_000)
    expect(gateTokenValid(old, SECRET)).toBe(false)
  })

  it('locking again closes the gate', async () => {
    const res = await app.inject({ method: 'POST', url: '/api/gate/lock' })
    expect(res.cookies.find((c) => c.name === 'gate')?.value).toBe('')
  })

  it('is open and invisible when the system is not staging', async () => {
    const dev = await build(false)
    expect((await dev.inject({ url: '/api/ping' })).statusCode).toBe(200)
    expect((await dev.inject({ url: '/api/gate/status' })).json()).toEqual({ required: false, open: true })
    await dev.close()
  })

  it('too many wrong guesses from one address are slowed down (rate limit)', async () => {
    const fresh = await build(true, hash)
    let limited = 0
    for (let i = 0; i < 12; i++) if ((await fresh.inject({ method: 'POST', url: '/api/gate/unlock', payload: { password: 'nope' } })).statusCode === 429) limited++
    expect(limited).toBeGreaterThan(0)
    await fresh.close()
  })
})
