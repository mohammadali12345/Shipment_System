import { Navigate, useLocation } from 'react-router-dom'

import { useAuth } from '../../app/providers/AuthProvider'

import { canAccessPath, type UserRole } from '../../auth/permissions'

import { PageSkeleton } from '../ui/Skeleton'

import { ForbiddenPage } from './ForbiddenPage'
import { MustChangePasswordGate } from './MustChangePasswordGate'



interface ProtectedRouteProps {

  children: React.ReactNode

}



export function ProtectedRoute({ children }: ProtectedRouteProps) {

  const { isAuthenticated, isLoading, role, permissions, mustChangePassword } = useAuth()

  const location = useLocation()



  if (isLoading) return <PageSkeleton />



  if (!isAuthenticated) {

    return <Navigate to="/login" replace state={{ from: location.pathname }} />

  }

  // A temporary password must be replaced before anything else can be used.
  if (mustChangePassword) return <MustChangePasswordGate />



  if (role && !canAccessPath(permissions, role as UserRole, location.pathname)) {

    if (role === 'CUSTOMER') return <Navigate to="/portal" replace />
    if (role === 'DRIVER' && location.pathname === '/') {

      return <Navigate to="/deliveries" replace />

    }

    return <ForbiddenPage />

  }



  return children

}


