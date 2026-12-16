import type { FastifyInstance, FastifyRequest } from 'fastify'
import { z } from 'zod'
import argon2 from 'argon2'
import { env } from '../config/env.js'
import { AppError } from '../utils/errors.js'
import { resolveUserPermissions } from '../auth/resolvePermissions.js'
import { createSession, revokeSession, revokeUserSessions } from '../auth/sessions.js'
import { passwordProblem } from '../auth/passwordPolicy.js'
import { writeAudit } from '../middleware/auth.js'
import { clientIp } from '../middleware/clientIp.js'

const NIL_UUID = '00000000-0000-4000-8000-000000000000'

const loginSchema = z.object({
  /** A work email, or a customer's code (C-024) for the customer page. */
  email: z.string().trim().min(1).max(254),
  password: z.string().min(1).max(256),
})

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1).max(256),
  newPassword: z.string().min(1).max(256),
})

/** The same wording for every sign-in failure, so nobody can find out which emails have accounts. */
const GENERIC_LOGIN_ERROR = 'Invalid email or password, or the account is temporarily locked.'

// A real hash to compare against when the email does not exist, so the answer takes the same time either way.
const DUMMY_HASH_PROMISE = argon2.hash('not-a-real-account-password')

/**
 * Sign-in tries per account name (email or customer code), whatever address they come from. The per-address limit
 * stops one computer; this one stops many computers taking turns on one account, and spares the server the slow
 * password check for them. The account's own lockout still applies on top.
 */
const IDENTIFIER_WINDOW_MS = 60_000
const identifierTries = new Map<string, { count: number; resetAt: number }>()
function tooManyTriesFor(identifier: string): boolean {
  const now = Date.now()
  if (identifierTries.size > 10_000) {
    for (const [key, entry] of identifierTries) if (entry.resetAt <= now) identifierTries.delete(key)
  }
  const entry = identifierTries.get(identifier)
  if (!entry || entry.resetAt <= now) {
    identifierTries.set(identifier, { count: 1, resetAt: now + IDENTIFIER_WINDOW_MS })
    return false
  }
  entry.count += 1
  return entry.count > (env.NODE_ENV === 'production' ? 10 : 300)
}

function clientInfo(request: FastifyRequest) {
  return { ipAddress: clientIp(request), userAgent: request.headers['user-agent']?.slice(0, 300) }
}

export async function authRoutes(app: FastifyInstance) {
  const audit = (request: FastifyRequest, action: Parameters<typeof writeAudit>[1]['action'], userId: string | undefined, details: Record<string, unknown>) =>
    writeAudit(app.prisma, {
      userId,
      action,
      entityType: 'User',
      entityId: userId ?? NIL_UUID,
      afterJson: details,
      ...clientInfo(request),
    })

  const cookieOptions = {
    path: '/',
    httpOnly: true,
    sameSite: (env.APP_ENV === 'development' || env.APP_ENV === 'test' ? 'lax' : 'strict') as 'lax' | 'strict',
    secure: env.cookieSecure,
    maxAge: env.SESSION_MAX_HOURS * 3600,
  }

  app.post('/login', {
    // Per visitor address. An account is also protected by its own lockout below.
    config: { rateLimit: { max: env.NODE_ENV === 'production' ? 20 : 120, timeWindow: '1 minute' } },
  }, async (request, reply) => {
    const body = loginSchema.parse(request.body)
    const email = body.email.toLowerCase()
    if (tooManyTriesFor(email)) {
      throw new AppError('TOO_MANY_REQUESTS', 'Too many sign-in tries for this account. Wait a minute and try again.', 429)
    }
    const user = email.includes('@')
      ? await app.prisma.user.findUnique({ where: { email } })
      : await app.prisma.user.findFirst({ where: { role: 'CUSTOMER', customer: { code: { equals: body.email, mode: 'insensitive' }, deletedAt: null } } })

    if (!user || !user.active) {
      await argon2.verify(await DUMMY_HASH_PROMISE, body.password).catch(() => false)
      await audit(request, 'LOGIN_FAILED', undefined, { email: email.slice(0, 120), reason: user ? 'inactive' : 'unknown_email' })
      throw new AppError('INVALID_CREDENTIALS', GENERIC_LOGIN_ERROR, 401)
    }

    if (user.lockedUntil && user.lockedUntil.getTime() > Date.now()) {
      await argon2.verify(user.passwordHash, body.password).catch(() => false)
      await audit(request, 'LOGIN_FAILED', user.id, { reason: 'locked' })
      throw new AppError('INVALID_CREDENTIALS', GENERIC_LOGIN_ERROR, 401)
    }

    const valid = await argon2.verify(user.passwordHash, body.password).catch(() => false)
    if (!valid) {
      const updated = await app.prisma.user.update({ where: { id: user.id }, data: { failedLoginCount: { increment: 1 } } })
      if (updated.failedLoginCount >= env.LOGIN_MAX_FAILURES) {
        const lockedUntil = new Date(Date.now() + env.LOCKOUT_MINUTES * 60_000)
        await app.prisma.user.update({ where: { id: user.id }, data: { lockedUntil, failedLoginCount: 0 } })
        await audit(request, 'ACCOUNT_LOCKED', user.id, { minutes: env.LOCKOUT_MINUTES })
      } else {
        await audit(request, 'LOGIN_FAILED', user.id, { reason: 'wrong_password', attempts: updated.failedLoginCount })
      }
      throw new AppError('INVALID_CREDENTIALS', GENERIC_LOGIN_ERROR, 401)
    }

    await app.prisma.user.update({
      where: { id: user.id },
      data: { lastLoginAt: new Date(), failedLoginCount: 0, lockedUntil: null },
    })
    const session = await createSession(app.prisma, user.id, clientIp(request), request.headers['user-agent'])
    await audit(request, 'LOGIN', user.id, { sessionId: session.id })

    const token = await reply.jwtSign({
      id: user.id,
      sid: session.id,
      email: user.email,
      name: user.name,
      role: user.role,
      driverId: user.driverId,
    })
    reply.setCookie('token', token, cookieOptions)

    const permissions = await resolveUserPermissions(app.prisma, user)
    return {
      // The screens use only the httpOnly cookie. The token in the answer is kept for the automated tests and local
      // tools, never on the hosted system, where a page script must not be able to read a session.
      ...(env.NODE_ENV === 'production' ? {} : { token }),
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role,
        driverId: user.driverId,
        customerId: user.customerId,
        permissions,
        mustChangePassword: user.mustChangePassword,
      },
    }
  })

  app.post('/logout', { preHandler: [app.authenticate] }, async (request, reply) => {
    await revokeSession(app.prisma, request.authUser!.sessionId, 'sign_out')
    await audit(request, 'LOGOUT', request.authUser!.id, {})
    reply.clearCookie('token', { path: '/' })
    return { ok: true }
  })

  app.get('/me', { preHandler: [app.authenticate] }, async (request) => {
    const user = await app.prisma.user.findUnique({
      where: { id: request.authUser!.id },
      select: {
        id: true,
        email: true,
        name: true,
        role: true,
        driverId: true,
        customerId: true,
        active: true,
        lastLoginAt: true,
        createdAt: true,
        mustChangePassword: true,
        permissionGrants: true,
        permissionDenies: true,
      },
    })
    if (!user?.active) throw new AppError('UNAUTHORIZED', 'User inactive.', 401)
    const permissions = await resolveUserPermissions(app.prisma, user)
    return { ...user, permissions }
  })

  // A person changes their own password. The current one is required; other sessions are signed out.
  app.post('/change-password', {
    config: { rateLimit: { max: env.NODE_ENV === 'production' ? 10 : 60, timeWindow: '1 minute' } },
    preHandler: [app.authenticate],
  }, async (request) => {
    const body = changePasswordSchema.parse(request.body)
    const actor = request.authUser!
    const user = await app.prisma.user.findUniqueOrThrow({ where: { id: actor.id } })

    if (user.lockedUntil && user.lockedUntil.getTime() > Date.now()) {
      throw new AppError('INVALID_CREDENTIALS', GENERIC_LOGIN_ERROR, 401)
    }
    const valid = await argon2.verify(user.passwordHash, body.currentPassword).catch(() => false)
    if (!valid) {
      const updated = await app.prisma.user.update({ where: { id: user.id }, data: { failedLoginCount: { increment: 1 } } })
      if (updated.failedLoginCount >= env.LOGIN_MAX_FAILURES) {
        await app.prisma.user.update({ where: { id: user.id }, data: { lockedUntil: new Date(Date.now() + env.LOCKOUT_MINUTES * 60_000), failedLoginCount: 0 } })
        await revokeUserSessions(app.prisma, user.id, 'locked')
        await audit(request, 'ACCOUNT_LOCKED', user.id, { minutes: env.LOCKOUT_MINUTES, during: 'change_password' })
      }
      throw new AppError('CURRENT_PASSWORD_WRONG', 'The current password is not correct.', 422)
    }
    const problem = passwordProblem(body.newPassword, { email: user.email, name: user.name })
    if (problem) throw new AppError('WEAK_PASSWORD', problem, 422)
    if (await argon2.verify(user.passwordHash, body.newPassword).catch(() => false)) {
      throw new AppError('PASSWORD_UNCHANGED', 'Choose a password that is different from the current one.', 422)
    }

    await app.prisma.user.update({
      where: { id: user.id },
      data: {
        passwordHash: await argon2.hash(body.newPassword),
        mustChangePassword: false,
        passwordChangedAt: new Date(),
        failedLoginCount: 0,
        lockedUntil: null,
      },
    })
    const ended = await revokeUserSessions(app.prisma, user.id, 'password_changed', actor.sessionId)
    await audit(request, 'PASSWORD_CHANGE', user.id, { otherSessionsEnded: ended })
    return { ok: true, otherSessionsEnded: ended }
  })
}
