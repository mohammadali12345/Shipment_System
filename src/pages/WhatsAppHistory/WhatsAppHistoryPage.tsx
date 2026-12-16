import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Fragment, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useApp } from '../../app/providers/AppProvider'
import { useAuth } from '../../app/providers/AuthProvider'
import { whatsappNotificationsApi, type ApiWhatsappNotification } from '../../api/whatsappNotifications'
import { DataTable, DataTableShell } from '../../components/ui/DataTable'
import { EmptyState } from '../../components/ui/EmptyState'
import { FilterSelect } from '../../components/ui/FilterSelect'
import { FilterToolbar, useActiveFilterCount } from '../../components/ui/FilterToolbar'
import { Pagination } from '../../components/ui/Pagination'
import { TableSkeleton } from '../../components/ui/Skeleton'
import { formatDateTime } from '../../lib/formatters'

const PAGE_SIZE = 50

const STATUS_OPTIONS = [
  { value: 'all', label: 'All statuses' },
  { value: 'PENDING', label: 'Pending' },
  { value: 'ATTEMPTED', label: 'Attempted' },
  { value: 'ACCEPTED', label: 'Accepted' },
  { value: 'DELIVERED', label: 'Delivered' },
  { value: 'READ', label: 'Read' },
  { value: 'FAILED', label: 'Failed' },
  { value: 'SKIPPED', label: 'Skipped' },
]

const ENTITY_OPTIONS = [
  { value: 'all', label: 'All types' },
  { value: 'Receiving', label: 'Receiving' },
  { value: 'CustomerOrder', label: 'Customer Order' },
  { value: 'MerchantOrder', label: 'Merchant Order' },
  { value: 'Shipment', label: 'Shipment' },
]

const TEMPLATE_OPTIONS = [
  { value: 'all', label: 'All templates' },
  { value: 'goods_received_notification', label: 'Goods Received' },
  { value: 'order_created_confirmation', label: 'Order Created' },
  { value: 'merchant_order_update', label: 'Merchant Order Update' },
  { value: 'shipment_dispatched', label: 'Shipment Dispatched' },
]

function statusBadge(status: ApiWhatsappNotification['status']) {
  const map: Record<string, string> = {
    PENDING:   'bg-yellow-100 text-yellow-800 dark:bg-yellow-900/30 dark:text-yellow-300',
    ATTEMPTED: 'bg-blue-100 text-blue-800 dark:bg-blue-900/30 dark:text-blue-300',
    ACCEPTED:  'bg-sky-100 text-sky-800 dark:bg-sky-900/30 dark:text-sky-300',
    DELIVERED: 'bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-300',
    READ:      'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-300',
    FAILED:    'bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-300',
    SKIPPED:   'bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-400',
  }
  return map[status] ?? 'bg-gray-100 text-gray-600'
}

const STATUS_VALUES = new Set(STATUS_OPTIONS.map((o) => o.value))

export function WhatsAppHistoryPage() {
  // The bell links here with ?status=FAILED: open on those.
  const [params] = useSearchParams()
  const initialStatus = params.get('status') ?? 'all'
  const [status, setStatus] = useState(STATUS_VALUES.has(initialStatus) ? initialStatus : 'all')
  const { can } = useAuth()
  const { showToast } = useApp()
  const queryClient = useQueryClient()
  const retry = useMutation({
    mutationFn: (id: string) => whatsappNotificationsApi.retry(id),
    onSuccess: (row) => {
      void queryClient.invalidateQueries({ queryKey: ['whatsapp-notifications'] })
      showToast(row.status === 'ACCEPTED' ? 'Sent to WhatsApp.' : `Not sent: ${row.errorMessage ?? row.status}`, row.status === 'ACCEPTED' ? 'success' : 'error')
    },
    onError: (e) => showToast(e instanceof Error ? e.message : 'Could not send again.', 'error'),
  })
  const [entityType, setEntityType] = useState('all')
  const [templateName, setTemplateName] = useState('all')
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const [openId, setOpenId] = useState<string | null>(null)

  const activeFilters = useActiveFilterCount({ status, entityType, templateName })

  const query = useQuery({
    queryKey: ['whatsapp-notifications', page, status, entityType, templateName],
    queryFn: ({ signal }) =>
      whatsappNotificationsApi.list({
        page,
        pageSize: PAGE_SIZE,
        status: status !== 'all' ? status : undefined,
        entityType: entityType !== 'all' ? entityType : undefined,
        templateName: templateName !== 'all' ? templateName : undefined,
        signal,
      }),
    staleTime: 15_000,
  })

  const rows = query.data?.data ?? []
  const pagination = query.data?.pagination

  function clearFilters() {
    setStatus('all')
    setEntityType('all')
    setTemplateName('all')
    setSearch('')
    setPage(1)
  }

  return (
    <div className="p-4 md:p-6 max-w-7xl mx-auto space-y-4">
      <div>
        <h1 className="text-xl font-semibold">WhatsApp Notifications</h1>
        <p className="text-sm text-[var(--color-text-muted)] mt-0.5">
          History of automated WhatsApp messages sent to customers
        </p>
      </div>

      <FilterToolbar
        search={search}
        onSearchChange={(v) => { setSearch(v); setPage(1) }}
        searchPlaceholder="Search phone, template…"
        activeFilterCount={activeFilters}
        onClear={clearFilters}
        filters={
          <>
            <FilterSelect label="Status" value={status} onChange={(v) => { setStatus(v); setPage(1) }} options={STATUS_OPTIONS} />
            <FilterSelect label="Type" value={entityType} onChange={(v) => { setEntityType(v); setPage(1) }} options={ENTITY_OPTIONS} />
            <FilterSelect label="Template" value={templateName} onChange={(v) => { setTemplateName(v); setPage(1) }} options={TEMPLATE_OPTIONS} />
          </>
        }
      />

      <DataTableShell>
        {query.isLoading ? (
          <TableSkeleton cols={6} rows={8} />
        ) : rows.length === 0 ? (
          <EmptyState message={query.isError ? 'Failed to load notifications.' : 'No notifications found.'} />
        ) : (
          <DataTable>
            <thead>
              <tr>
                <th>Created</th>
                <th>Type</th>
                <th>Template</th>
                <th>Recipient</th>
                <th>Status</th>
                <th>Delivered</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <Fragment key={row.id}>
                  <tr
                    className="cursor-pointer hover:bg-[var(--color-surface-hover)]"
                    onClick={() => setOpenId(openId === row.id ? null : row.id)}
                  >
                    <td className="tabular-nums text-[var(--color-text-muted)] text-xs">
                      {formatDateTime(row.createdAt)}
                    </td>
                    <td className="text-sm">{row.entityType}</td>
                    <td className="text-sm font-mono text-xs">{row.templateName}</td>
                    <td className="text-sm tabular-nums">{row.recipientPhone}</td>
                    <td>
                      <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium ${statusBadge(row.status)}`}>
                        {row.status}
                      </span>
                    </td>
                    <td className="text-xs text-[var(--color-text-muted)] tabular-nums">
                      {row.deliveredAt ? formatDateTime(row.deliveredAt) : '—'}
                    </td>
                  </tr>
                  {openId === row.id && (
                    <tr key={`${row.id}-detail`}>
                      <td colSpan={6} className="p-0">
                        <div className="bg-[var(--color-surface-muted)] px-4 py-3 text-xs space-y-1">
                          <div className="grid grid-cols-2 gap-2">
                            <div>
                              <span className="text-[var(--color-text-muted)]">Entity ID: </span>
                              <span className="font-mono">{row.entityId}</span>
                            </div>
                            {row.wabaMessageId && (
                              <div>
                                <span className="text-[var(--color-text-muted)]">WABA ID: </span>
                                <span className="font-mono">{row.wabaMessageId}</span>
                              </div>
                            )}
                            {row.attemptedAt && (
                              <div>
                                <span className="text-[var(--color-text-muted)]">Attempted: </span>
                                {formatDateTime(row.attemptedAt)}
                              </div>
                            )}
                            {row.acceptedAt && (
                              <div>
                                <span className="text-[var(--color-text-muted)]">Accepted: </span>
                                {formatDateTime(row.acceptedAt)}
                              </div>
                            )}
                            {row.readAt && (
                              <div>
                                <span className="text-[var(--color-text-muted)]">Read at: </span>
                                {formatDateTime(row.readAt)}
                              </div>
                            )}
                            <div>
                              <span className="text-[var(--color-text-muted)]">Retry count: </span>
                              {row.retryCount}
                            </div>
                          </div>
                          {(row.errorCode || row.errorMessage) && (
                            <div className="mt-2 p-2 rounded bg-red-50 dark:bg-red-900/20 text-red-700 dark:text-red-300">
                              <span className="font-semibold">Error {row.errorCode}: </span>
                              {row.errorMessage}
                              {row.nextRetryAt && (
                                <div className="mt-1 text-red-500">Next retry: {formatDateTime(row.nextRetryAt)}</div>
                              )}
                            </div>
                          )}
                          {can('orders:write') && (row.status === 'FAILED' || row.status === 'SKIPPED') && (
                            <button
                              type="button"
                              disabled={retry.isPending}
                              onClick={() => retry.mutate(row.id)}
                              className="mt-2 rounded-md border border-[var(--color-border)] bg-[var(--color-surface)] px-2.5 py-1 text-xs font-semibold hover:bg-[var(--color-surface-hover)] disabled:opacity-60"
                            >
                              {retry.isPending && retry.variables === row.id ? 'Sending…' : 'Try again'}
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  )}
                </Fragment>
              ))}
            </tbody>
          </DataTable>
        )}
      </DataTableShell>

      {pagination && pagination.totalPages > 1 && (
        <Pagination
          page={page}
          totalPages={pagination.totalPages}
          totalItems={pagination.total}
          pageSize={PAGE_SIZE}
          onPageChange={setPage}
        />
      )}
    </div>
  )
}
