import { ClipboardList, Plus, Search } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router-dom'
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

  const debouncedSearch = useDebouncedValue(search, 300)

  const ordersQuery = useCustomerOrdersList({
    page,
    pageSize: PAGE_SIZE,
    search: debouncedSearch || undefined,
    status: statusFilter !== 'all' ? statusFilter : undefined,
  })

  const orders = ordersQuery.data?.data ?? []
  const pagination = ordersQuery.data?.pagination

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-center justify-between gap-3">
        <div className="relative">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--color-text-muted)] w-4 h-4" />
          <input
            className="pl-9 pr-3 py-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] text-sm w-64 focus:outline-none focus:ring-2 focus:ring-[var(--color-brand)] focus:border-transparent"
            placeholder="Search orders…"
            value={search}
            onChange={(e) => { setSearch(e.target.value); setPage(1) }}
          />
        </div>
        {canWrite && (
          <Button onClick={() => setAddOpen(true)} size="sm" icon={Plus}>
            New Order
          </Button>
        )}
      </div>

      <FilterToolbar>
        <FilterSelect
          label="Status"
          value={statusFilter}
          onChange={(v) => { setStatusFilter(v); setPage(1) }}
          options={STATUS_OPTIONS}
        />
      </FilterToolbar>

      {ordersQuery.isLoading ? (
        <TableSkeleton cols={5} rows={8} />
      ) : (
        <DataTable
          columns={[
            { key: 'number', label: 'Order #', width: '10%' },
            { key: 'customer', label: 'Customer', width: '22%' },
            { key: 'description', label: 'Description', width: '28%' },
            { key: 'merchants', label: 'Merchants', width: '15%' },
            { key: 'deadline', label: 'Deadline', width: '12%' },
            { key: 'status', label: 'Status', width: '13%' },
          ]}
          rows={orders.map((order) => ({
            id: order.id,
            cells: {
              number: (
                <Link
                  to={`/customer-orders/${order.id}`}
                  className="font-mono text-xs font-semibold text-[var(--color-brand)] hover:underline"
                >
                  {order.orderNumber}
                </Link>
              ),
              customer: (
                <Link
                  to={`/customers/${order.customerId}`}
                  className="text-sm font-medium text-[var(--color-text)] hover:underline"
                >
                  {order.customer.name}
                </Link>
              ),
              description: (
                <span className="text-sm text-[var(--color-text-muted)] line-clamp-2">{order.description}</span>
              ),
              merchants: (
                <span className="text-sm text-[var(--color-text-muted)]">
                  {order.merchantOrders.length === 0
                    ? '—'
                    : order.merchantOrders.length === 1
                    ? order.merchantOrders[0].merchant.name
                    : `${order.merchantOrders.length} merchants`}
                </span>
              ),
              deadline: (() => {
                if (!order.expectedCompletionDate) return <span className="text-sm text-[var(--color-text-muted)]">—</span>
                const today = new Date(); today.setHours(0, 0, 0, 0)
                const due = new Date(order.expectedCompletionDate); due.setHours(0, 0, 0, 0)
                const daysLeft = Math.ceil((due.getTime() - today.getTime()) / 86400000)
                const active = !['COMPLETED', 'CANCELLED', 'SHIPPED'].includes(order.status)
                const isOverdue = active && daysLeft < 0
                const isSoon = active && daysLeft >= 0 && daysLeft <= 3
                return (
                  <span className={`text-sm font-medium ${isOverdue ? 'text-[var(--color-danger)]' : isSoon ? 'text-[var(--color-warning,#d97706)]' : 'text-[var(--color-text-muted)]'}`}>
                    {formatDate(order.expectedCompletionDate)}
                    {isOverdue && <span className="ml-1 text-[10px] font-bold uppercase tracking-wide">overdue</span>}
                    {isSoon && !isOverdue && <span className="ml-1 text-[10px] font-semibold">{daysLeft === 0 ? 'today' : `${daysLeft}d`}</span>}
                  </span>
                )
              })(),
              status: <CustomerOrderStatusBadge status={order.status} />,
            },
          }))}
          emptyState={
            <div className="flex flex-col items-center gap-2 py-12 text-[var(--color-text-muted)]">
              <ClipboardList className="w-8 h-8 opacity-40" />
              <p className="text-sm">No orders found.</p>
              {canWrite && (
                <Button size="sm" variant="ghost" onClick={() => setAddOpen(true)} icon={Plus}>
                  Create the first order
                </Button>
              )}
            </div>
          }
        />
      )}

      {pagination && pagination.totalPages > 1 && (
        <Pagination
          page={page}
          totalPages={pagination.totalPages}
          onPageChange={setPage}
        />
      )}

      <NewCustomerOrderDrawer
        open={addOpen}
        onClose={() => setAddOpen(false)}
        onSuccess={() => setAddOpen(false)}
      />
    </div>
  )
}
