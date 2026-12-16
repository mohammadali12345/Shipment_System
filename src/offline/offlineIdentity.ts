import type { ApiUser } from '../api/types'
import { getOfflineEnabled } from './preferences'

/**
 * Who was signed in on this device, kept only so the app can still open (showing saved lists and letting work be
 * queued) while there is no connection. It holds no password or token: the real session is the httpOnly cookie,
 * and every request to the server is still checked there. It is forgotten on sign-out, when the server says the
 * session ended, and after MAX_AGE.
 */
const KEY = 'ship_erp_offline_user'
const MAX_AGE_MS = 3 * 24 * 60 * 60 * 1000

let currentUserId: string | null = null

/** The person this tab is working as (set by the sign-in provider). Offline work is only sent for this person. */
export function getCurrentUserId(): string | null {
  return currentUserId
}

export function setCurrentUserId(id: string | null): void {
  currentUserId = id
}

export function rememberOfflineUser(user: ApiUser): void {
  if (!getOfflineEnabled()) return
  // A customer login never works offline: their page is online only.
  if (user.role === 'CUSTOMER') return
  try {
    localStorage.setItem(KEY, JSON.stringify({ user, savedAt: Date.now() }))
  } catch {
    /* storage full or private mode */
  }
}

export function loadOfflineUser(): ApiUser | null {
  if (!getOfflineEnabled()) return null
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as { user?: ApiUser; savedAt?: number }
    if (!parsed.user?.id || typeof parsed.savedAt !== 'number' || Date.now() - parsed.savedAt > MAX_AGE_MS) {
      localStorage.removeItem(KEY)
      return null
    }
    return parsed.user
  } catch {
    return null
  }
}

export function forgetOfflineUser(): void {
  try {
    localStorage.removeItem(KEY)
  } catch {
    /* ignore */
  }
}

/** A failed request that never reached the server (no connection, server asleep), as opposed to a refusal. */
export function isNoConnectionError(e: unknown): boolean {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return true
  if (e instanceof TypeError) return true
  const status = (e as { status?: number } | null)?.status
  return status === 502 || status === 503 || status === 504
}
