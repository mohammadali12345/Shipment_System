import { Outlet } from 'react-router-dom'

/**
 * Thin wrapper kept in the router tree so the route structure is unchanged.
 * Navigation is now handled by the sidebar's expandable groups instead of tab bars.
 */
export function WorkspaceLayout() {
  return <Outlet />
}
