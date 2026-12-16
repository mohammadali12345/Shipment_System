import {

  createContext,

  useCallback,

  useContext,

  useEffect,

  useMemo,

  useState,

  type ReactNode,

} from 'react'

import { useQuery, useQueryClient } from '@tanstack/react-query'

import { authApi } from '../../api/auth'

import { hasSession, markSignedIn, setUnauthorizedHandler } from '../../api/client'

import type { ApiUser } from '../../api/types'

import {

  hasPermissionInList,

  permissionsForRole,

  type Permission,

  type UserRole,

} from '../../auth/permissions'

import { queryKeys } from '../../hooks/queries/keys'

import { clearOfflineUserSession } from '../../offline/sessionReset'

import {
  isNoConnectionError,
  loadOfflineUser,
  rememberOfflineUser,
  setCurrentUserId,
} from '../../offline/offlineIdentity'



interface AuthContextValue {

  user: ApiUser | null

  role: UserRole | null

  permissions: Permission[]

  isAuthenticated: boolean
  /** The person must choose a new password before using the system. */
  mustChangePassword: boolean
  /** Reload the signed-in person (for example after changing the password). */
  refreshUser: () => Promise<void>

  isLoading: boolean

  login: (email: string, password: string) => Promise<void>

  logout: () => Promise<void>

  can: (permission: Permission) => boolean

  canViewFinancialSensitive: boolean

}



const AuthContext = createContext<AuthContextValue | null>(null)



export function AuthProvider({ children }: { children: ReactNode }) {

  const queryClient = useQueryClient()

  const [bootstrapped, setBootstrapped] = useState(false)



  const meQuery = useQuery({

    queryKey: queryKeys.auth.me,

    queryFn: async () => {
      try {
        const me = await authApi.me()
        // The cookie is still valid (for example a new tab or a reopened app): this tab is signed in.
        markSignedIn()
        rememberOfflineUser(me)
        return me
      } catch (e) {
        // No connection: keep working as the person last signed in on this device (saved lists, queued work).
        // Any refusal from the server (session ended) is not covered: that still signs out.
        const saved = isNoConnectionError(e) ? loadOfflineUser() : null
        if (saved) return saved
        throw e
      }
    },

    // Check again whenever the connection comes back, so an ended session is noticed at once.
    refetchOnReconnect: true,

    // Run even with no connection: the check itself falls back to the person last signed in on this device.
    networkMode: 'always',

    enabled: bootstrapped && (hasSession() || loadOfflineUser() !== null),

    retry: false,

  })



  useEffect(() => {

    setBootstrapped(true)

    setUnauthorizedHandler(() => {

      queryClient.setQueryData(queryKeys.auth.me, null)

      void clearOfflineUserSession()

      queryClient.clear()

    })

  }, [queryClient])



  const login = useCallback(async (email: string, password: string) => {

    void clearOfflineUserSession()

    // Forget the previous person's data, but keep the sign-in query that the page is already watching.
    // Clearing it would leave the app unaware of the new user and send them back to the login page.
    queryClient.removeQueries({ predicate: (q) => q.queryKey[0] !== 'auth' })

    const result = await authApi.login(email, password)

    rememberOfflineUser(result.user)

    queryClient.setQueryData(queryKeys.auth.me, result.user)

  }, [queryClient])



  const logout = useCallback(async () => {

    await authApi.logout()

    await clearOfflineUserSession()

    queryClient.clear()

  }, [queryClient])



  const refreshUser = useCallback(async () => {
    await queryClient.invalidateQueries({ queryKey: queryKeys.auth.me })
  }, [queryClient])

  const user = meQuery.data ?? null

  // Offline work belongs to one person: tell the offline queue who that is.
  useEffect(() => {
    setCurrentUserId(user?.id ?? null)
    window.dispatchEvent(new Event('ship-erp-user-changed'))
  }, [user?.id])

  const role = (user?.role ?? null) as UserRole | null

  const permissions = useMemo(() => {

    if (user?.permissions?.length) return user.permissions

    return role ? permissionsForRole(role) : []

  }, [user?.permissions, role])



  const value = useMemo<AuthContextValue>(

    () => ({

      user,

      role,

      permissions,

      isAuthenticated: Boolean(user),
      mustChangePassword: Boolean(user?.mustChangePassword),
      refreshUser,

      isLoading: !bootstrapped || ((hasSession() || loadOfflineUser() !== null) && meQuery.isLoading),

      login,

      logout,

      can: (permission: Permission) => hasPermissionInList(permissions, permission),

      canViewFinancialSensitive: hasPermissionInList(permissions, 'finance:sensitive'),

    }),

    [user, role, permissions, bootstrapped, meQuery.isLoading, login, logout, refreshUser],

  )



  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>

}



export function useAuth() {

  const ctx = useContext(AuthContext)

  if (!ctx) throw new Error('useAuth must be used within AuthProvider')

  return ctx

}


