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

import { hasSession, setUnauthorizedHandler } from '../../api/client'

import type { ApiUser } from '../../api/types'

import {

  hasPermissionInList,

  permissionsForRole,

  type Permission,

  type UserRole,

} from '../../auth/permissions'

import { queryKeys } from '../../hooks/queries/keys'

import { clearOfflineUserSession } from '../../offline/sessionReset'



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

    queryFn: () => authApi.me(),

    enabled: bootstrapped && hasSession(),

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

      isLoading: !bootstrapped || (hasSession() && meQuery.isLoading),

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


