import { createHmac, timingSafeEqual } from 'node:crypto'
import argon2 from 'argon2'
import type { FastifyInstance } from 'fastify'
import { z } from 'zod'

/**
 * The staging gate: the first lock of a staging system, enforced by the API itself.
 *
 * Until a visitor has entered the shared gate password, EVERY /api request (except the gate's own three routes) is
 * answered with 401 GATE_REQUIRED, so nobody can reach the system by calling the API address directly. Entering the
 * password sets a signed, httpOnly, Secure, SameSite=Strict cookie that lasts a few hours. Signing in to the system
 * (second lock) is separate and unchanged.
 *
 * The password itself is never stored: only an Argon2 hash, given in STAGING_GATE_PASSWORD_HASH on the hosting service.
 */
export interface StagingGateOptions {
  enabled: boolean
  /** Argon2 hash of the gate password. */
  passwordHash?: string
  /** Secret used to sign the gate cookie (the server's JWT secret is reused, with a different purpose label). */
  secret: string
  secureCookie: boolean
  hours?: number
}

const COOKIE = 'gate'

function sign(expiresAt: number, secret: string): string {
  return createHmac('sha256', `${secret}:staging-gate`).update(String(expiresAt)).digest('base64url')
}

export function issueGateToken(secret: string, hours: number, now = Date.now()): string {
  const expiresAt = now + hours * 3600_000
  return `${expiresAt}.${sign(expiresAt, secret)}`
}

export function gateTokenValid(value: string | undefined, secret: string, now = Date.now()): boolean {
  if (!value) return false
  const [exp, mac] = value.split('.')
  const expiresAt = Number(exp)
  if (!mac || !Number.isFinite(expiresAt) || expiresAt < now) return false
  const expected = Buffer.from(sign(expiresAt, secret))
  const given = Buffer.from(mac)
  return given.length === expected.length && timingSafeEqual(given, expected)
}

const unlockSchema = z.object({ password: z.string().min(1).max(200) })

export async function registerStagingGate(app: FastifyInstance, options: StagingGateOptions) {
  const hours = options.hours ?? 12
  const cookieOptions = { path: '/', httpOnly: true, sameSite: 'strict' as const, secure: options.secureCookie, maxAge: hours * 3600 }
  const isOpen = (cookies: Record<string, string | undefined>) => gateTokenValid(cookies[COOKIE], options.secret)

  app.get('/api/gate/status', async (request) => ({
    required: options.enabled,
    open: !options.enabled || isOpen(request.cookies),
  }))

  app.post('/api/gate/unlock', {
    // Per visitor address; each guess also costs an Argon2 check.
    config: { rateLimit: { max: 8, timeWindow: '1 minute' } },
  }, async (request, reply) => {
    if (!options.enabled) return { ok: true }
    const body = unlockSchema.safeParse(request.body)
    const ok = body.success && !!options.passwordHash && (await argon2.verify(options.passwordHash, body.data.password).catch(() => false))
    if (!ok) {
      request.log.warn({ ip: request.ip }, 'staging gate: wrong password')
      return reply.status(401).send({ error: { code: 'GATE_WRONG_PASSWORD', message: 'That gate password is not correct.', details: {} } })
    }
    reply.setCookie(COOKIE, issueGateToken(options.secret, hours), cookieOptions)
    return { ok: true }
  })

  app.post('/api/gate/lock', async (_request, reply) => {
    reply.clearCookie(COOKIE, { path: '/' })
    return { ok: true }
  })

  if (!options.enabled) return
  app.addHook('onRequest', async (request, reply) => {
    const path = request.url.split('?')[0]
    if (!path.startsWith('/api/') || path.startsWith('/api/gate/') || request.method === 'OPTIONS') return
    if (isOpen(request.cookies)) return
    return reply.status(401).send({ error: { code: 'GATE_REQUIRED', message: 'Enter the staging gate password to continue.', details: {} } })
  })
}
