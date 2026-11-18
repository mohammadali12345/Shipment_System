import { ClipboardList, Plus } from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Button } from '../../components/ui/Button'
import { DataTable } from '../../components/ui/DataTable'
import { FilterSelect } from '../../components/ui/FilterSelect'
import { FilterToolbar } from '../../components/ui/FilterToolbar'
import { Pagination } from '../../components/ui/Pagination'
import { TableSkeleton } from '../../components/ui/Skeleton'
import { useDebouncedValue } from '../../hooks/useDebouncedValue'
import { useCustomerOrdersList } from '../../hooks/queries/useCustomerOrders'
import { formatDate } from '../../lib/formatters'
import { CustomerOrderStatusBadge } from './CustomerOrderStatusBadge'
import { NewCustomerOrderDrawer } from './NewCustomerOrderDrawer'
import { useAuth } from '../../app/providers/AuthProvider'

const PAGE_SIZE = 25

const STATUS_OPTIONS = [
  { value: 'all', label: 'All statuses' },
  { value: 'OPEN', label: 'Open' },
  { value: 'IN_PROGRESS', label: 'In Progress' },
  { value: 'FULLY_RECEIVED', label: 'Fully Received' },
  { value: 'PARTIALLY_SHIPPED', label: 'Partially Shipped' },
  { value: 'SHIPPED', label: 'Shipped' },
  { value: 'COMPLETED', label: 'Completed' },
  { value: 'CANCELLED', label: 'Cancelled' },
]

export function CustomerOrdersPage() {
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('all')
  const [page, setPage] = useState(1)
  const [addOpen, setAddOpen] = useState(false)
  const { can } = useAuth()
  const canWrite = can('orders:write')

  const navigate = useNavigate()
  const debouncedSearch = useDebouncedValue(search, 300)

  const ordersQuery = useCustomerOrdersList({
    page,
    pageSize: PAGE_SIZE,
    search: debouncedSearch || undefined,
    status: statusFilter !== 'all' ? statusFilter : undefined,
  })

  const orders = ordersQuery.data?.data ?? []
  const pagination = ordersQuery.data?.pagination
  const tableKey = `${debouncedSearch}-${statusFilter}-${page}`

  return (
    <div className="flex flex-col gap-6">
      <div className="ui-card overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-[var(--color-border)] bg-[var(--color-surface-header)] p-4">
          <FilterToolbar
            embedded
            search={search}
            onSearchChange={(v) => { setSearch(v); setPage(1) }}
            searchPlaceholder="Search orders, customers…"
            filters={
              <FilterSelect
                label="Status"
                value={statusFilter}
                onChange={(v) => { setStatusFilter(v); setPage(1) }}
                options={STATUS_OPTIONS}
              />
            }
            actions={
              canWrite ? (
                <Button size="sm" onClick={() => setAddOpen(true)} icon={<Plus className="size-3.5" />}>
                  New Order
                </Button>
              ) : undefined
            }
          />
        </div>

        {ordersQuery.isLoading && !ordersQuery.data ? (
          <TableSkeleton cols={6} rows={8} />
        ) : orders.length === 0 ? (
          <div className="flex flex-col items-center gap-2 py-12 text-[var(--color-text-muted)]">
            <ClipboardList className="w-8 h-8 opacity-40" />
            <p className="text-sm">No orders found.</p>
            {canWrite && (
              <Button size="sm" variant="ghost" onClick={() => setAddOpen(true)} icon={<Plus className="size-3.5" />}>
                Create the first order
              </Button>
            )}
          </div>
        ) : (
          <>
            <DataTable animateKey={tableKey}>
              <table className="ui-table w-full min-w-[800px] text-left text-[13px]">
                <thead>
                  <tr>
                    <th>Order #</th>
                    <th>Customer</th>
                    <th>Description</th>
                    <th>Merchants</th>
                    <th>Deadline</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {orders.map((order) => {
                    const hasDeadline = !!order.expectedCompletionDate
                    const today = new Date(); today.setHours(0, 0, 0, 0)
                    const due = hasDeadline ? new Date(order.expectedCompletionDate!) : null
                    if (due) due.setHours(0, 0, 0, 0)
                    const daysLeft = due ? Math.ceil((due.getTime() - today.getTime()) / 86400000) : null
                    const active = !['COMPLETED', 'CANCELLED', 'SHIPPED'].includes(order.status)
                    const isOverdue = active && daysLeft !== null && daysLeft < 0
                    const isSoon = active && daysLeft !== null && daysLeft >= 0 && daysLeft <= 3
                    return (
                      <tr key={order.id} className="is-clickable" onClick={() => navigate(`/customer-orders/${order.id}`)}>
                        <td>
                          <Link
                            to={`/customer-orders/${order.id}`}
                            className="font-mono text-xs font-semibold text-[var(--color-brand)] hover:underline"
                          >
                            {order.orderNumber}
                          </Link>
                        </td>
                        <td>
                          <Link
                            to={`/customers/${order.customerId}`}
                            className="text-sm font-medium text-[var(--color-text)] hover:underline"
                            onClick={(e) => e.stopPropagation()}
                          >
                            {order.customer.name}
                          </Link>
                        </td>
                        <td>
                          <span className="text-sm text-[var(--color-text-muted)] line-clamp-1">{order.description}</span>
                        </td>
                        <td>
                          <span className="text-sm text-[var(--color-text-muted)]">
                            {order.merchantOrders.length === 0
                              ? '—'
                              : order.merchantOrders.length === 1
                              ? order.merchantOrders[0].merchant.name
                              : `${order.merchantOrders.length} merchants`}
                          </span>
                        </td>
                        <td>
                          {hasDeadline ? (
                            <span
                              className={`text-sm font-medium ${
                                isOverdue
                                  ? 'text-[var(--color-danger)]'
                                  : isSoon
                                  ? 'text-[var(--color-warning,#d97706)]'
                                  : 'text-[var(--color-text-muted)]'
                              }`}
                            >
                              {formatDate(order.expectedCompletionDate!)}
                              {isOverdue && (
                                <span className="ml-1 text-[10px] font-bold uppercase tracking-wide">overdue</span>
                              )}
                              {isSoon && !isOverdue && (
                                <span className="ml-1 text-[10px] font-semibold">
                                  {daysLeft === 0 ? 'today' : `${daysLeft}d`}
                                </span>
                              )}
                            </span>
                          ) : (
                            <span className="text-sm text-[var(--color-text-muted)]">—</span>
                          )}
                        </td>
                        <td>
                          <CustomerOrderStatusBadge status={order.status} />
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </DataTable>
            <Pagination
              page={page}
              totalPages={pagination?.totalPages ?? 1}
              onPageChange={setPage}
              totalItems={pagination?.total ?? orders.length}
              pageSize={PAGE_SIZE}
            />
          </>
        )}
      </div>

      <NewCustomerOrderDrawer
        open={addOpen}
        onClose={() => setAddOpen(false)}
        onSuccess={() => setAddOpen(false)}
      />
    </div>
  )
}
