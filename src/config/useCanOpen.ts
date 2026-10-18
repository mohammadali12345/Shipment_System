import { useCallback } from 'react'
import { useAuth } from '../app/providers/AuthProvider'
import { navigationPermissionForPath } from '../auth/permissions'

/** Says whether the signed-in user may open a page. Used by the menu and the tab bars. */
export function useCanOpen(): (path: string) => boolean {
  const { user, can } = useAuth()
  const role = user?.role
  return useCallback(
    (path: string) => {
      if (path === '/') return role !== 'DRIVER'
      const permission = navigationPermissionForPath(path)
      return permission ? can(permission) : true
    },
    [can, role],
  )
}
