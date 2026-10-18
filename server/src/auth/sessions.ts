import type { PrismaClient } from '@prisma/client'
import { env } from '../config/env.js'

/**
 * Server-side sessions. A token carries a session id; every request checks the session is still valid,
 * so signing out, changing a password, disabling a person or an Admin action ends access at once.
 */
export type SessionState = 'ok' | 'missing' | 'revoked' | 'expired' | 'idle'

const TOUCH_EVERY_MS = 60_000

export async function createSession(prisma: PrismaClient, userId: string, ip?: string, userAgent?: string) {
  const expiresAt = new Date(Date.now() + env.SESSION_MAX_HOURS * 3_600_000)
  return prisma.userSession.create({
    data: { userId, expiresAt, ip: ip?.slice(0, 64), userAgent: userAgent?.slice(0, 300) },
  })
}

export async function checkSession(prisma: PrismaClient, sessionId: string, userId: string): Promise<SessionState> {
  const session = await prisma.userSession.findUnique({ where: { id: sessionId } })
  if (!session || session.userId !== userId) return 'missing'
  if (session.revokedAt) return 'revoked'
  const now = Date.now()
  if (session.expiresAt.getTime() <= now) return 'expired'
  if (now - session.lastSeenAt.getTime() > env.SESSION_IDLE_MINUTES * 60_000) return 'idle'
  if (now - session.lastSeenAt.getTime() > TOUCH_EVERY_MS) {
    await prisma.userSession.update({ where: { id: sessionId }, data: { lastSeenAt: new Date(now) } })
  }
  return 'ok'
}

export async function revokeSession(prisma: PrismaClient, sessionId: string, reason: string) {
  await prisma.userSession.updateMany({ where: { id: sessionId, revokedAt: null }, data: { revokedAt: new Date(), revokedReason: reason } })
}

/** Ends every open session of a person (optionally keeping one). Returns how many were ended. */
export async function revokeUserSessions(prisma: PrismaClient, userId: string, reason: string, exceptSessionId?: string) {
  const result = await prisma.userSession.updateMany({
    where: { userId, revokedAt: null, ...(exceptSessionId ? { id: { not: exceptSessionId } } : {}) },
    data: { revokedAt: new Date(), revokedReason: reason },
  })
  return result.count
}
