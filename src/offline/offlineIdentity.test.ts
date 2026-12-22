import { beforeEach, describe, expect, it, vi } from 'vitest'

const store = new Map<string, string>()
vi.stubGlobal('localStorage', {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, v),
  removeItem: (k: string) => void store.delete(k),
})
const nav = { onLine: true }
vi.stubGlobal('navigator', nav)

const { rememberOfflineUser, loadOfflineUser, forgetOfflineUser, isNoConnectionError } = await import('./offlineIdentity')

const staff = { id: 'u1', email: 'turkey@x.local', name: 'Turkey Ops', role: 'TURKEY_OPERATIONS' } as never

describe('who is signed in, kept for working offline', () => {
  beforeEach(() => {
    store.clear()
    nav.onLine = true
  })

  it('is kept unless offline saving was switched off', () => {
    rememberOfflineUser(staff)
    expect(loadOfflineUser()?.id).toBe('u1')
    store.set('ship_erp_offline_enabled', '0')
    expect(loadOfflineUser()).toBeNull()
    store.clear()
    store.set('ship_erp_offline_enabled', '0')
    rememberOfflineUser(staff)
    expect(store.has('ship_erp_offline_user')).toBe(false)
  })

  it('is never kept for a customer login', () => {
    store.set('ship_erp_offline_enabled', '1')
    rememberOfflineUser({ ...(staff as object), role: 'CUSTOMER' } as never)
    expect(loadOfflineUser()).toBeNull()
  })

  it('is forgotten on sign-out and after three days', () => {
    store.set('ship_erp_offline_enabled', '1')
    rememberOfflineUser(staff)
    forgetOfflineUser()
    expect(loadOfflineUser()).toBeNull()
    store.set('ship_erp_offline_user', JSON.stringify({ user: staff, savedAt: Date.now() - 4 * 24 * 3600 * 1000 }))
    expect(loadOfflineUser()).toBeNull()
    expect(store.has('ship_erp_offline_user')).toBe(false)
  })

  it('tells "no connection" apart from a refusal by the server', () => {
    expect(isNoConnectionError(new TypeError('Failed to fetch'))).toBe(true)
    expect(isNoConnectionError({ status: 502 })).toBe(true)
    expect(isNoConnectionError({ status: 401 })).toBe(false)
    expect(isNoConnectionError({ status: 403 })).toBe(false)
    nav.onLine = false
    expect(isNoConnectionError({ status: 401 })).toBe(true)
  })
})
