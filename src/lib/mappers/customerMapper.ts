import type { ApiCustomerListItem } from '../../api/types'
import type { Customer } from '../../data/types/entities'
import { formatDate } from '../formatters'

export function mapApiCustomerToListItem(row: ApiCustomerListItem): Customer {
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    phone: row.phone,
    area: row.area?.name ?? '—',
    activeShipments: row.activeShipments ?? 0,
    balance: Number(row.balance ?? 0),
    money: row.money ?? null,
    orders: row.orders ?? null,
    lastActivity: formatDate(row.updatedAt),
    created: formatDate(row.createdAt),
    status:
      row.status === 'ACTIVE' ? 'active'
        : row.status === 'ON_HOLD' ? 'on-hold'
          : row.status === 'BLOCKED' ? 'blocked'
            : 'inactive',
  }
}
