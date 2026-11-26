import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../../app/providers/AuthProvider'
import type { Permission } from '../../auth/permissions'
import { cn } from '../../lib/cn'

type Kind = 'customer' | 'merchant' | 'shipment' | 'load' | 'driver' | 'receiving' | 'order'
const ROUTE: Record<Kind, { to: (id: string) => string; permission: Permission }> = {
  customer: { to: (id) => `/customers/${id}`, permission: 'customers:read' },
  merchant: { to: (id) => `/merchants/${id}`, permission: 'merchants:read' },
  shipment: { to: (id) => `/shipments/${id}`, permission: 'shipments:read' },
  load: { to: (id) => `/loads/${id}`, permission: 'loads:read' },
  driver: { to: (id) => `/drivers/${id}`, permission: 'drivers:read' },
  receiving: { to: (id) => `/turkey-receiving?receiving=${id}`, permission: 'receiving:read' },
  order: { to: (id) => `/customer-orders/${id}/workspace`, permission: 'orders:read' },
}

/**
 * A related record shown as a link when the signed-in person may open it, and as plain text otherwise — so a record
 * is never a dead end, and nobody is sent to a page that answers "Forbidden".
 */
export function EntityLink({ kind, id, children, className, onClick }: { kind: Kind; id: string | null | undefined; children: ReactNode; className?: string; onClick?: () => void }) {
  const { can } = useAuth()
  const route = ROUTE[kind]
  if (!id || !can(route.permission)) return <span className={className}>{children}</span>
  return (
    <Link to={route.to(id)} onClick={onClick} className={cn('text-[var(--color-brand-link)] hover:underline', className)}>
      {children}
    </Link>
  )
}
