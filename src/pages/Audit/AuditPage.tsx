import { useQuery } from '@tanstack/react-query'
import { Fragment, useState } from 'react'
import { apiErrorMessage } from '../../api/client'
import { auditApi, type ApiAuditRow } from '../../api/audit'
import { useAuth } from '../../app/providers/AuthProvider'
import { Button } from '../../components/ui/Button'
import { BusinessDateInput } from '../../components/forms/BusinessDateInput'
import { DataTable, DataTableShell } from '../../components/ui/DataTable'
import { EmptyState } from '../../components/ui/EmptyState'
import { FilterSelect } from '../../components/ui/FilterSelect'
import { FilterToolbar, useActiveFilterCount } from '../../components/ui/FilterToolbar'
import { Pagination } from '../../components/ui/Pagination'
import { TableSkeleton } from '../../components/ui/Skeleton'
import { useDebouncedValue } from '../../hooks/useDebouncedValue'
import { auditActionLabel, humanKey, summarizeAudit } from '../../lib/auditSummary'
import { formatDateTime } from '../../lib/formatters'

const PAGE_SIZE = 50

function Details({ row }: { row: ApiAuditRow }) {
  const lines = summarizeAudit(row.before, row.after)
  return (
    <div className="flex flex-col gap-2 bg-[var(--color-surface-muted)] px-4 py-3 text-[12.5px]">
      {lines.length === 0 ? (
        <p className="text-[var(--color-text-muted)]">No details were recorded for this event.</p>
      ) : (
        <dl className="grid grid-cols-1 gap-x-6 gap-y-1 sm:grid-cols-2">
          {lines.map((l) => (
            <div key={l.field} className="flex flex-wrap gap-x-2">
              <dt className="font-semibold text-[var(--color-text-secondary)]">{l.field}:</dt>
              <dd className="min-w-0 break-words">
                {l.before !== undefined ? <span className="text-[var(--color-text-muted)] line-through">{l.before}</span> : null}
                {l.before !== undefined ? ' → ' : ''}
                <span className="font-medium">{l.after ?? '—'}</span>
              </dd>
            </div>
          ))}
        </dl>
      )}
      <p className="text-[11.5px] text-[var(--color-text-muted)]">
        Record {humanKey(row.entityType)} · {row.entityId}
        {row.ipAddress ? ` · from ${row.ipAddress}` : ''}
      </p>
    </div>
  )
}

/** Who did what and when. The Admin sees everything; others with the audit right see business events only. */
export function AuditPage() {
  const { role } = useAuth()
  const [search, setSearch] = useState('')
  const [entityType, setEntityType] = useState('all')
  const [action, setAction] = useState('all')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [page, setPage] = useState(1)
  const [openId, setOpenId] = useState<string | null>(null)
  const debounced = useDebouncedValue(search, 300)

  const filters = useQuery({ queryKey: ['audit', 'filters'], queryFn: ({ signal }) => auditApi.filters(signal), staleTime: 60_000 })
  const query = useQuery({
    queryKey: ['audit', 'list', { page, entityType, action, from, to, debounced }],
    queryFn: ({ signal }) =>
      auditApi.list({
        page,
        pageSize: PAGE_SIZE,
        entityType: entityType === 'all' ? undefined : entityType,
        action: action === 'all' ? undefined : action,
        from: from || undefined,
        to: to || undefined,
        search: debounced || undefined,
        signal,
      }),
    placeholderData: (prev) => prev,
  })

  const rows = query.data?.data ?? []
  const pagination = query.data?.pagination
  const activeFilterCount = useActiveFilterCount({ kind: entityType, action }) + (search ? 1 : 0) + (from ? 1 : 0) + (to ? 1 : 0)

  const clear = () => {
    setSearch('')
    setEntityType('all')
    setAction('all')
    setFrom('')
    setTo('')
    setPage(1)
  }

  const controls = (
    <>
      <FilterSelect
        label="Kind of record"
        value={entityType}
        onChange={(v) => { setEntityType(v); setPage(1) }}
        options={[{ value: 'all', label: 'All' }, ...(filters.data?.entityTypes ?? []).map((t) => ({ value: t, label: humanKey(t) }))]}
      />
      <FilterSelect
        label="What happened"
        value={action}
        onChange={(v) => { setAction(v); setPage(1) }}
        options={[{ value: 'all', label: 'All' }, ...(filters.data?.actions ?? []).map((a) => ({ value: a, label: auditActionLabel(a) }))]}
      />
      <div className="w-[150px]"><BusinessDateInput label="From" valueIso={from} hint="DD/MM/YYYY" onChangeIso={(iso) => { setFrom(iso); setPage(1) }} /></div>
      <div className="w-[150px]"><BusinessDateInput label="To" valueIso={to} hint="DD/MM/YYYY" onChangeIso={(iso) => { setTo(iso); setPage(1) }} /></div>
    </>
  )

  return (
    <div className="page-container flex flex-col gap-4">
      <h1 className="sr-only">Audit log</h1>
      <p className="text-[13px] text-[var(--color-text-secondary)]">
        Every change to money and records is written here: who, when and what. {role === 'ADMIN' ? 'You also see sign-ins and security events.' : 'Sign-ins and security events are shown to the Admin only.'}
      </p>
      <DataTableShell>
        <div className="border-b border-[var(--color-border)] bg-[var(--color-surface-header)] p-4">
          <FilterToolbar
            embedded
            search={search}
            onSearchChange={(v) => { setSearch(v); setPage(1) }}
            searchPlaceholder="Search a person or a kind of record…"
            filters={controls}
            activeFilterCount={activeFilterCount}
            onClear={clear}
          />
        </div>
        {query.isError ? (
          <p className="p-6 text-[13px] text-[var(--color-danger-text)]">{apiErrorMessage(query.error, 'Could not load the audit log.')}</p>
        ) : query.isLoading && !query.data ? (
          <TableSkeleton rows={8} cols={5} />
        ) : rows.length === 0 ? (
          <EmptyState title="Nothing found" message="Try other filters or a wider date range." />
        ) : (
          <>
            <DataTable>
              <table className="ui-table w-full min-w-[760px] text-left text-[13px]">
                <thead>
                  <tr>
                    <th>When</th>
                    <th>Who</th>
                    <th>What happened</th>
                    <th>Record</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <Fragment key={r.id}>
                      <tr>
                        <td className="whitespace-nowrap">{formatDateTime(r.at)}</td>
                        <td>{r.user?.name ?? '—'}</td>
                        <td className="font-semibold">{auditActionLabel(r.action)}</td>
                        <td>{humanKey(r.entityType)}</td>
                        <td>
                          <Button size="sm" variant="secondary" onClick={() => setOpenId(openId === r.id ? null : r.id)}>
                            {openId === r.id ? 'Hide' : 'Details'}
                          </Button>
                        </td>
                      </tr>
                      {openId === r.id ? (
                        <tr>
                          <td colSpan={5} className="p-0">
                            <Details row={r} />
                          </td>
                        </tr>
                      ) : null}
                    </Fragment>
                  ))}
                </tbody>
              </table>
            </DataTable>
            <Pagination page={page} totalPages={pagination?.totalPages ?? 1} onPageChange={setPage} totalItems={pagination?.total ?? rows.length} pageSize={PAGE_SIZE} />
          </>
        )}
      </DataTableShell>
    </div>
  )
}
