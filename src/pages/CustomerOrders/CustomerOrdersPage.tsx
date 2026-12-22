import { CustomerText } from '../../components/shared/CustomerText'
import { ClipboardList, Plus } from 'lucide-react'
import { useState } from 'react'
import { useUrlState } from '../../hooks/useUrlState'
import { Link, useNavigate } from 'react-router-dom'
import { Button } from '../../components/ui/Button'
import { DataTable } from '../../components/ui/DataTable'
import { FilterSelect } from '../../components/ui/FilterSelect'
import { FilterToolbar } from '../../components/ui/FilterToolbar'
import { Pagination } from '../../components/ui/Pagination'
import { TableSkeleton } from '../../components/ui/Skeleton'
import { useDebouncedValue } from '../../hooks/useDebouncedValue'
import { useCustomerOrdersList } from '../../hooks/queries/useCustomerOrders'
import { formatDeadlineHours, hoursUntilDeadline } from '../../lib/deadlineHours'
import { formatDate } from '../../lib/formatters'
import { CustomerOrderStatusBadge } from './CustomerOrderStatusBadge'
import { NewCustomerOrderDrawer } from './NewCustomerOrderDrawer'
import { OrderFactsCells, OrderFactsHead } from '../../components/customers/MoneyCells'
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
  const [url, setUrl] = useUrlState({ q: '', status: 'all', page: '1' })
  const search = url.q
  const setSearch = (v: string) => setUrl({ q: v })
  const statusFilter = url.status
  const setStatusFilter = (v: string) => setUrl({ status: v })
  const page = Math.max(1, Number(url.page) || 1)
  const setPage = (p: number) => setUrl({ page: String(p) })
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
    <div className="page-container flex flex-col gap-6">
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
              <table className="ui-table w-full min-w-[1250px] text-left text-[13px]">
                <thead>
                  <tr>
                    <th>Order #</th>
                    <th>Customer</th>
                    <th>Description</th>
                    <th>Merchants</th>
                    <OrderFactsHead />
                    <th>Deadline</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {orders.map((order) => {
                    const hasDeadline = !!order.expectedCompletionDate
                    // Time left is shown in hours (requirement 17); the deadline itself is unchanged.
                    const hoursLeft = hasDeadline ? hoursUntilDeadline(order.expectedCompletionDate!) : null
                    const active = !['COMPLETED', 'CANCELLED', 'SHIPPED'].includes(order.status)
                    const isOverdue = active && hoursLeft !== null && hoursLeft < 0
                    const isSoon = active && hoursLeft !== null && hoursLeft >= 0 && hoursLeft <= 72
                    return (
                      <tr key={order.id} className="is-clickable" onClick={() => navigate(`/customer-orders/${order.id}/workspace`)}>
                        <td>
                          <Link
                            to={`/customer-orders/${order.id}/workspace`}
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
                            <CustomerText customer={order.customer} />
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
                        <OrderFactsCells order={order} />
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
                              {active && hoursLeft !== null && (
                                <span className={`ml-1 text-[10px] ${isOverdue ? 'font-bold uppercase tracking-wide' : 'font-semibold'}`}>
                                  {formatDeadlineHours(hoursLeft)}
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
        // B1-2: go straight to the new order (its workspace) to add merchants, instead of searching for it again.
        onSuccess={(id) => { setAddOpen(false); navigate(`/customer-orders/${id}/workspace`) }}
      />
    </div>
  )
}
