import { ScanBox } from '../../components/shared/ScanBox'
import { Banknote, Warehouse } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { apiErrorMessage } from '../../api/client'
import type { ApiLoadListItem } from '../../api/types'
import { useApp } from '../../app/providers/AppProvider'
import { useAuth } from '../../app/providers/AuthProvider'
import { DeliveryWorkTable } from '../../components/workspace/DeliveryWorkTable'
import { QueueRail } from '../../components/workspace/QueueRail'
import { Button } from '../../components/ui/Button'
import { EmptyState } from '../../components/ui/EmptyState'
import { Pagination } from '../../components/ui/Pagination'
import { SearchInput } from '../../components/ui/SearchInput'
import { TableSkeleton } from '../../components/ui/Skeleton'
import { StatusBadge } from '../../components/ui/StatusBadge'
import { useLoads, useProcessLoadArrival, useUpdateLoadStatus } from '../../hooks/queries/useLoads'
import { useWorkSummary } from '../../hooks/queries/useWork'
import { useDebouncedValue } from '../../hooks/useDebouncedValue'
import { useUrlState } from '../../hooks/useUrlState'
import { apiLoadStatusMap, mapApiStatus, mapMethodLabel } from '../../lib/apiStatusMaps'
import { formatDate } from '../../lib/formatters'

const PAGE_SIZE = 20

/**
 * Lebanon Operations Workspace: incoming loads → check in → unload → ready → give deliveries to drivers → follow and
 * collect, plus the exceptions. Every action is the existing one (same permission, same rule: e.g. a driver is given a
 * delivery only when its load is Ready for Delivery; check-in is one server call).
 */
export function LebanonWorkspacePage() {
  const { can } = useAuth()
  const navigate = useNavigate()
  const summary = useWorkSummary('lebanon')
  const queues = summary.data?.queues ?? []
  const [url, setUrl] = useUrlState({ queue: '', q: '', page: '1' })
  const selected = url.queue || queues.find((q) => q.count > 0 && q.tone !== 'waiting')?.key || queues[0]?.key || ''
  const current = queues.find((q) => q.key === selected)
  const [kind, queueKey] = (current?.to ?? ':').split(':')
  const total = queues.reduce((n, q) => n + (q.tone === 'waiting' ? 0 : q.count), 0)

  return (
    <div className="page-container flex flex-col gap-4">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          {/* The top bar already shows the workspace name; this heading is for screen readers. */}
          <h1 className="sr-only">Lebanon operations</h1>
          <p className="text-[13.5px] font-medium text-[var(--color-text-secondary)]">
            {summary.isLoading ? 'Loading your queues…' : total > 0 ? `${total} item${total === 1 ? '' : 's'} waiting for action.` : 'Nothing waiting for action right now.'}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <ScanBox className="w-full sm:w-80" />
          {can('deliveries:read') ? <Button size="sm" variant="secondary" icon={<Warehouse className="size-4" />} onClick={() => navigate('/warehouse-distribution')}>Depot view</Button> : null}
          {can('handovers:read') ? <Button size="sm" variant="secondary" icon={<Banknote className="size-4" />} onClick={() => navigate('/hand-over')}>Driver cash hand over</Button> : null}
        </div>
      </header>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[280px_minmax(0,1fr)]">
        <QueueRail queues={queues} selected={selected} onSelect={(key) => setUrl({ queue: key, q: '' })} loading={summary.isLoading} />
        <section className="ui-card min-w-0 overflow-hidden" aria-label={current?.label ?? 'Queue'}>
          {!current ? (
            <div className="p-6"><EmptyState title="No queues available" message="Your role has no Lebanon work queues." /></div>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--color-border)] px-4 py-3">
                <div className="min-w-0">
                  <h2 className="text-[15px] font-semibold text-[var(--color-text-primary)]">{current.label}</h2>
                  <p className="text-[12px] text-[var(--color-text-muted)]">{current.hint}</p>
                </div>
                <SearchInput className="w-full sm:w-64" value={url.q} onChange={(v) => setUrl({ q: v })} placeholder="Search in this queue…" />
              </div>
              {kind === 'loads' ? (
                <LoadQueue queue={queueKey} search={url.q} page={Number(url.page) || 1} setPage={(p) => setUrl({ page: String(p) })} onChanged={() => void summary.refetch()} />
              ) : kind === 'deliveries' ? (
                <DeliveryWorkTable queue={queueKey} search={url.q} onChanged={() => void summary.refetch()} />
              ) : null}
            </>
          )}
        </section>
      </div>
    </div>
  )
}

function LoadQueue({ queue, search, page, setPage, onChanged }: { queue: string; search: string; page: number; setPage: (p: number) => void; onChanged: () => void }) {
  const navigate = useNavigate()
  const debounced = useDebouncedValue(search, 250)
  const query = useLoads({ queue, search: debounced || undefined, page, pageSize: PAGE_SIZE })
  const rows = query.data?.data ?? []
  if (query.isLoading) return <div className="p-4"><TableSkeleton rows={5} cols={5} /></div>
  if (rows.length === 0) return <div className="p-6"><EmptyState title={search ? 'No matches' : 'All done here'} message="No loads in this queue." /></div>
  return (
    <div>
      <div className="overflow-x-auto">
        <table className="ui-table min-w-[640px]">
          <thead><tr><th>Load</th><th>Method</th><th>Status</th><th className="text-right">Shipments</th><th>Arrived</th><th className="text-right">Next</th></tr></thead>
          <tbody>
            {rows.map((l) => {
              const st = mapApiStatus(apiLoadStatusMap, l.status)
              return (
                <tr key={l.id} className="is-clickable" onClick={() => navigate(`/loads/${l.id}`)}>
                  <td className="cell-primary whitespace-nowrap font-semibold text-[var(--color-brand-link)]">{l.loadNumber}</td>
                  <td>{mapMethodLabel(l.method)}</td>
                  <td><StatusBadge label={st.label} variant={st.variant} /></td>
                  <td className="text-right tabular-nums">{l._count?.shipments ?? '—'}</td>
                  <td>{formatDate((l as { actualArrivalDate?: string | null }).actualArrivalDate ?? null)}</td>
                  <td className="text-right" onClick={(e) => e.stopPropagation()}><LoadStepButton load={l} onDone={() => { void query.refetch(); onChanged() }} /></td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      <div className="px-4 py-3"><Pagination page={page} totalPages={query.data?.pagination.totalPages ?? 1} totalItems={query.data?.pagination.total ?? 0} pageSize={PAGE_SIZE} onPageChange={setPage} /></div>
    </div>
  )
}

/** The next arrival step for one load, done in place: check in (one call), start unloading, mark ready. */
function LoadStepButton({ load, onDone }: { load: ApiLoadListItem; onDone: () => void }) {
  const { can } = useAuth()
  const { showToast } = useApp()
  const navigate = useNavigate()
  const status = useUpdateLoadStatus(load.id)
  const arrival = useProcessLoadArrival(load.id)
  const checkedIn = Boolean((load as { arrivalProcessedAt?: string | null }).arrivalProcessedAt)
  const busy = status.isPending || arrival.isPending
  const run = async (fn: () => Promise<unknown>, ok: string) => {
    try { await fn(); showToast(ok, 'success'); onDone() } catch (error) { showToast(apiErrorMessage(error, 'That step was refused.'), 'error') }
  }
  if (can('arrival:write')) {
    if ((load.status === 'ARRIVED' || load.status === 'ON_THE_WAY') && !checkedIn) {
      return <Button size="sm" disabled={busy} onClick={() => run(() => arrival.mutateAsync(), `${load.loadNumber} checked in: deliveries made.`)}>{load.status === 'ON_THE_WAY' ? 'Arrived: check in' : 'Check in'}</Button>
    }
    if (load.status === 'ARRIVED' && checkedIn) {
      return <Button size="sm" disabled={busy} onClick={() => run(() => status.mutateAsync('UNLOADING'), `${load.loadNumber}: unloading started.`)}>Start unloading</Button>
    }
    if (load.status === 'UNLOADING') {
      return <Button size="sm" disabled={busy} onClick={() => run(() => status.mutateAsync('READY_FOR_DELIVERY'), `${load.loadNumber} is Ready for Delivery.`)}>Mark ready</Button>
    }
  }
  return <Button size="sm" variant="secondary" onClick={() => navigate(`/loads/${load.id}`)}>Open load</Button>
}
