import type { Prisma, PrismaClient, UserRole } from '@prisma/client'
import type { FastifyReply, FastifyRequest } from 'fastify'
import { env } from '../config/env.js'
import { AppError } from '../utils/errors.js'
import type { Permission } from '../auth/permissions.js'
import { assertPermissionGranted } from '../auth/permissions.js'
import { resolveUserPermissions } from '../auth/resolvePermissions.js'
import { checkSession } from '../auth/sessions.js'

export interface AuthUser {
  id: string
  email: string
  name: string
  role: UserRole
  driverId?: string | null
  /** Set only for a CUSTOMER login. */
  customerId?: string | null
  permissions: Permission[]
  sessionId: string
  /** The person must choose a new password before doing anything else. */
  mustChangePassword: boolean
}

declare module 'fastify' {
  interface FastifyRequest {
    authUser?: AuthUser
  }
}

/** The only routes a person who must change their password may use. */
const ALLOWED_WHILE_PASSWORD_CHANGE_PENDING = new Set(['/api/auth/me', '/api/auth/logout', '/api/auth/change-password'])

const UNSAFE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE'])

/** Origins whose browsers may change data with the session cookie. */
function allowedHosts(request: FastifyRequest): Set<string> {
  const hosts = new Set<string>([request.hostname.toLowerCase()])
  try {
    hosts.add(new URL(env.CORS_ORIGIN).host.toLowerCase())
  } catch {
    // ignore a malformed CORS_ORIGIN; the environment check reports it at start-up
  }
  if (env.APP_ENV === 'development') {
    hosts.add('127.0.0.1:5173')
    hosts.add('localhost:5173')
  }
  return hosts
}

/**
 * A browser that signs in with the cookie must prove the request really came from our own page
 * (cross-site request protection). Requests that carry the token in the Authorization header are exempt.
 */
function assertSameOriginForCookie(request: FastifyRequest) {
  // Only a request that relies on the session cookie needs the check; with no cookie it is simply "not signed in".
  if (request.headers.authorization || !UNSAFE_METHODS.has(request.method) || !request.cookies?.token) return
  const origin = request.headers.origin ?? request.headers.referer
  let host = ''
  try {
    host = origin ? new URL(origin).host.toLowerCase() : ''
  } catch {
    host = ''
  }
  if (!host || !allowedHosts(request).has(host)) {
    throw new AppError('CSRF_BLOCKED', 'This request did not come from the application. Reload the page and try again.', 403)
  }
}

export async function authenticate(request: FastifyRequest, _reply: FastifyReply) {
  try {
    assertSameOriginForCookie(request)
    const payload = await request.jwtVerify<{ id: string; sid?: string }>()
    if (!payload.sid) throw new AppError('UNAUTHORIZED', 'Please sign in again.', 401)
    const prisma = request.server.prisma as PrismaClient
    // The person and the session are looked up at the same time (one round trip instead of two: it matters on a far database).
    const [user, state] = await Promise.all([
      prisma.user.findUnique({
        where: { id: payload.id },
        select: {
          id: true,
          email: true,
          name: true,
          role: true,
          driverId: true,
          customerId: true,
          active: true,
          mustChangePassword: true,
          permissionGrants: true,
          permissionDenies: true,
        },
      }),
      checkSession(prisma, payload.sid, payload.id),
    ])
    if (!user?.active) throw new AppError('UNAUTHORIZED', 'User inactive.', 401)
    if (state !== 'ok') {
      throw new AppError('SESSION_ENDED', state === 'idle' ? 'You were signed out because of inactivity. Please sign in again.' : 'Your session has ended. Please sign in again.', 401)
    }
    request.authUser = {
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
      driverId: user.driverId,
      customerId: user.customerId,
      permissions: await resolveUserPermissions(prisma, user),
      sessionId: payload.sid,
      mustChangePassword: user.mustChangePassword,
    }
    // A customer login reaches its own page and its own sign-in routes, nothing else, even routes that only ask for a signed-in person.
    const url = request.routeOptions.url ?? ''
    if (user.role === 'CUSTOMER' && (!user.customerId || !(url.startsWith('/api/portal/') || ALLOWED_WHILE_PASSWORD_CHANGE_PENDING.has(url)))) {
      throw new AppError('FORBIDDEN', 'You do not have permission to perform this action.', 403)
    }
    if (user.mustChangePassword && !ALLOWED_WHILE_PASSWORD_CHANGE_PENDING.has(request.routeOptions.url ?? '')) {
      throw new AppError('PASSWORD_CHANGE_REQUIRED', 'You must choose a new password before you continue.', 403)
    }
  } catch (e) {
    if (e instanceof AppError) throw e
    throw new AppError('UNAUTHORIZED', 'Authentication required.', 401)
  }
}

// Marks the guard so the route table can tell which routes require a signed-in user.
Object.assign(authenticate, { isAuthentication: true })

export function requirePermission(permission: Permission) {
  const guard = async (request: FastifyRequest) => {
    if (!request.authUser) throw new AppError('UNAUTHORIZED', 'Authentication required.', 401)
    assertPermissionGranted(request.authUser.permissions, permission)
  }
  // Tagged so the route table (and its test) can read which permission every route needs.
  return Object.assign(guard, { requiredPermission: permission })
}

export async function writeAudit(
  prisma: PrismaClient | Prisma.TransactionClient,
  input: {
    userId?: string
    action: import('@prisma/client').AuditAction
    entityType: string
    entityId: string
    beforeJson?: unknown
    afterJson?: unknown
    ipAddress?: string
    userAgent?: string
  },
) {
  await prisma.auditLog.create({
    data: {
      userId: input.userId,
      action: input.action,
      entityType: input.entityType,
      entityId: input.entityId,
      beforeJson: input.beforeJson as object | undefined,
      afterJson: input.afterJson as object | undefined,
      ipAddress: input.ipAddress,
      userAgent: input.userAgent,
    },
  })
}
