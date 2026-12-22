import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { BarChart3, ShieldCheck } from 'lucide-react'
import { accountsApi } from '../../api/accounts'
import { apiErrorMessage } from '../../api/client'
import { cashControlApi, type CashCountRow } from '../../api/cashControl'
import { documentsApi } from '../../api/documents'
import { driverMoneyApi } from '../../api/driverMoney'
import type { ApiAccountListItem } from '../../api/types'
import { useApp } from '../../app/providers/AppProvider'
import { useAuth } from '../../app/providers/AuthProvider'
import { DeliveryWorkTable } from '../../components/workspace/DeliveryWorkTable'
import { QueueRail } from '../../components/workspace/QueueRail'
import { Button } from '../../components/ui/Button'
import { EmptyState } from '../../components/ui/EmptyState'
import { Pagination } from '../../components/ui/Pagination'
import { SearchInput } from '../../components/ui/SearchInput'
import { TableSkeleton } from '../../components/ui/Skeleton'
import { useRecordPayment } from '../../hooks/queries/useFinance'
import { useWorkSummary } from '../../hooks/queries/useWork'
import { useDebouncedValue } from '../../hooks/useDebouncedValue'
import { useUrlState } from '../../hooks/useUrlState'
import { formatDateTime, formatMoney } from '../../lib/formatters'
import { RecordPaymentModal } from '../Accounts/RecordPaymentModal'
import { DecisionModal } from '../Cashboxes/CashboxesPage'
import { goodsReturnsApi } from '../../api/goodsReturns'
import { AllDeliveriesQueue } from './AllDeliveriesQueue'
import { GoodsReturnsPanel } from '../TurkeyReceiving/GoodsReturnsPanel'
import { EntityLink } from '../../components/shared/EntityLink'

/** A queue that could not be loaded says so (never "All done" next to a non-zero count). */
function QueueError({ error }: { error: unknown }) {
  return <p role="alert" className="p-6 text-[13px] text-[var(--color-danger-text)]">{apiErrorMessage(error, 'This list could not be loaded.')}</p>
}

const PAGE_SIZE = 20

/** Where the kind of record a reversal undid is listed (each list shows reversed rows marked). */
const REVERSAL_PAGE: Record<string, string> = {
  EXPENSE: '/expenses', CASH_MOVEMENT: '/cashboxes', HANDOVER: '/hand-over', HANDOVER_SHORTAGE: '/hand-over', TRANSFER: '/accounts',
  COLLECTION: '/deliveries?tab=payments', LEDGER_ENTRY: '/accounts', DRIVER_SHORTAGE_ACTION: '/hand-over',
}

/**
 * Finance & Accounting Workspace: money waiting for a decision, a payment or a check, worked in place with the existing
 * modals. Separation of duties is unchanged: approving a count needs finance:approve, recording a payment needs
 * accounts:write, reversals stay on their own screens (Admin-held right; deposits Admin/Owner).
 */
export function FinanceWorkspacePage() {
  const navigate = useNavigate()
  const { can } = useAuth()
  const summary = useWorkSummary('finance')
  const queues = summary.data?.queues ?? []
  const [url, setUrl] = useUrlState({ queue: '', q: '', page: '1' })
  const selected = url.queue || queues.find((q) => q.count > 0 && q.tone === 'todo')?.key || queues[0]?.key || ''
  const current = queues.find((q) => q.key === selected)
  const [kind, key] = (current?.to ?? ':').split(':')
  const page = Number(url.page) || 1
  const setPage = (p: number) => setUrl({ page: String(p) })
  const refresh = () => void summary.refetch()

  return (
    <div className="page-container flex flex-col gap-4">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          {/* The top bar already shows the workspace name; this heading is for screen readers. */}
          <h1 className="sr-only">Finance & accounting</h1>
          <p className="text-[13.5px] font-medium text-[var(--color-text-secondary)]">Decisions, payments and checks waiting for the finance office.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {can('finance:sensitive') ? <Button size="sm" variant="secondary" icon={<BarChart3 className="size-4" />} onClick={() => navigate('/money')}>Financial overview</Button> : null}
          {can('finance:sensitive') ? <Button size="sm" variant="secondary" icon={<ShieldCheck className="size-4" />} onClick={() => navigate('/data-checks')}>Data checks</Button> : null}
        </div>
      </header>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[280px_minmax(0,1fr)]">
        <QueueRail queues={queues} selected={selected} onSelect={(k) => setUrl({ queue: k, q: '' })} loading={summary.isLoading} />
        <section className="ui-card min-w-0 overflow-hidden" aria-label={current?.label ?? 'Queue'}>
          {!current ? (
            <div className="p-6"><EmptyState title="No queues available" message="Your role has no finance work queues." /></div>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--color-border)] px-4 py-3">
                <div className="min-w-0">
                  <h2 className="text-[15px] font-semibold text-[var(--color-text-primary)]">{current.label}</h2>
                  <p className="text-[12px] text-[var(--color-text-muted)]">{current.hint}</p>
                </div>
                {kind === 'accounts' || kind === 'deliveries' ? <SearchInput className="w-full sm:w-64" value={url.q} onChange={(v) => setUrl({ q: v })} placeholder="Search in this queue…" /> : null}
              </div>
              {kind === 'counts' ? <CountsQueue status={key} page={page} setPage={setPage} onChanged={refresh} />
                : kind === 'accounts' ? <AccountsQueue type={key} search={url.q} page={page} setPage={setPage} onChanged={refresh} />
                : kind === 'drivers' ? <DriversQueue />
                : kind === 'deliveries' && key === 'all' ? <AllDeliveriesQueue search={url.q} page={page} setPage={setPage} />
                : kind === 'deliveries' ? <DeliveryWorkTable queue={key} search={url.q} onChanged={refresh} />
                : kind === 'reversals' ? <ReversalsQueue page={page} setPage={setPage} />
                : kind === 'refunds' ? <RefundsQueue which={key === 'pending' ? 'pending' : 'open'} onChanged={refresh} />
                : null}
            </>
          )}
        </section>
      </div>
    </div>
  )
}

function CountsQueue({ status, page, setPage, onChanged }: { status: string; page: number; setPage: (p: number) => void; onChanged: () => void }) {
  const { can } = useAuth()
  const query = useQuery({ queryKey: ['cash-counts', status, page], queryFn: ({ signal }) => cashControlApi.counts({ status, page, pageSize: PAGE_SIZE }, signal) })
  const [deciding, setDeciding] = useState<CashCountRow | null>(null)
  const rows = query.data?.data ?? []
  if (query.isLoading) return <div className="p-4"><TableSkeleton rows={4} cols={6} /></div>
  if (query.isError) return <QueueError error={query.error} />
  if (rows.length === 0) return <div className="p-6"><EmptyState title="All done here" message="No cash count is waiting for a decision." /></div>
  return (
    <div>
      <div className="overflow-x-auto">
        <table className="ui-table min-w-[720px]">
          <thead><tr><th>Count</th><th>Cashbox</th><th className="text-right">Counted</th><th className="text-right">System</th><th className="text-right">Difference</th><th>By</th><th className="text-right">Decision</th></tr></thead>
          <tbody>
            {rows.map((c) => (
              <tr key={c.id}>
                <td className="cell-primary whitespace-nowrap">{c.countNumber}<span className="block text-[11.5px] text-[var(--color-text-muted)]">{formatDateTime(c.countedAt)}</span></td>
                <td>{can('finance:read') ? <Link to={`/cashboxes/daily?cashboxId=${c.account.id}`} className="text-[var(--color-brand-link)] hover:underline">{c.account.label ?? 'Cashbox'}</Link> : (c.account.label ?? 'Cashbox')}</td>
                <td className="text-right tabular-nums">{formatMoney(c.countedAmount, c.currency.code)}</td>
                <td className="text-right tabular-nums">{formatMoney(c.systemBalance, c.currency.code)}</td>
                <td className="text-right font-semibold tabular-nums text-[var(--color-warning-text)]">{formatMoney(c.difference, c.currency.code)}</td>
                <td>{c.createdBy.name}{c.explanation ? <span className="block max-w-[200px] truncate text-[11.5px] text-[var(--color-text-muted)]" title={c.explanation}>{c.explanation}</span> : null}</td>
                <td className="text-right">
                  {can('finance:approve') ? <Button size="sm" variant="secondary" onClick={() => setDeciding(c)}>Decide</Button> : <span className="text-[12px] text-[var(--color-text-muted)]">Waiting on an approver</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="px-4 py-3"><Pagination page={page} totalPages={query.data?.pagination.totalPages ?? 1} totalItems={query.data?.pagination.total ?? 0} pageSize={PAGE_SIZE} onPageChange={setPage} /></div>
      {deciding ? <DecisionModal count={deciding} onClose={() => { setDeciding(null); void query.refetch(); onChanged() }} /> : null}
    </div>
  )
}

function AccountsQueue({ type, search, page, setPage, onChanged }: { type: string; search: string; page: number; setPage: (p: number) => void; onChanged: () => void }) {
  const { can } = useAuth()
  const { showToast } = useApp()
  const debounced = useDebouncedValue(search, 250)
  const query = useQuery({
    queryKey: ['accounts', 'work', type, debounced, page],
    queryFn: ({ signal }) => accountsApi.list({ type, outstanding: true, search: debounced || undefined, page, pageSize: PAGE_SIZE, signal }),
  })
  const recordPayment = useRecordPayment()
  const [paying, setPaying] = useState<ApiAccountListItem | null>(null)
  const rows = query.data?.data ?? []
  const merchants = type === 'MERCHANT'
  if (query.isLoading) return <div className="p-4"><TableSkeleton rows={6} cols={5} /></div>
  if (query.isError) return <QueueError error={query.error} />
  if (rows.length === 0) return <div className="p-6"><EmptyState title={search ? 'No matches' : 'All settled'} message={merchants ? 'We owe no merchant anything.' : 'No customer owes money.'} /></div>
  return (
    <div>
      <div className="overflow-x-auto">
        <table className="ui-table min-w-[640px]">
          <thead><tr><th>{merchants ? 'Merchant' : 'Customer'}</th><th>Code</th><th className="text-right">{merchants ? 'We owe' : 'Owes us'}</th><th className="text-right">Action</th></tr></thead>
          <tbody>
            {rows.map((a) => {
              const partyId = a.partyId
              return (
                <tr key={a.id}>
                  <td className="cell-primary whitespace-nowrap">
                    {partyId ? <Link to={merchants ? `/merchants/${partyId}` : `/customers/${partyId}?tab=ledger`} className="font-semibold text-[var(--color-brand-link)] hover:underline">{a.name}</Link> : a.name}
                  </td>
                  <td>{a.code}</td>
                  <td className="text-right font-semibold tabular-nums">{formatMoney(Math.abs(Number(a.balance)).toFixed(2), a.currency.code)}</td>
                  <td className="text-right">
                    <div className="flex justify-end gap-1.5">
                      {can('accounts:write') ? <Button size="sm" variant="secondary" onClick={() => setPaying(a)}>{merchants ? 'Pay merchant' : 'Record payment'}</Button> : null}
                      {!merchants && partyId ? <Button size="sm" variant="ghost" onClick={() => documentsApi.customerStatementPdf(partyId, {}, true)}>Statement</Button> : null}
                    </div>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      <div className="px-4 py-3"><Pagination page={page} totalPages={query.data?.pagination.totalPages ?? 1} totalItems={query.data?.pagination.total ?? 0} pageSize={PAGE_SIZE} onPageChange={setPage} /></div>
      <RecordPaymentModal
        open={paying !== null}
        onClose={() => setPaying(null)}
        account={paying}
        submitting={recordPayment.isPending}
        onSubmit={async (data) => {
          if (!paying) return
          try {
            await recordPayment.mutateAsync({ accountId: paying.id, amount: data.amount, paymentMethod: data.method, notes: data.notes || undefined, cashboxAccountId: data.cashboxAccountId, appliesTo: data.appliesTo, allowCredit: data.allowCredit, transferFee: data.transferFee, feeBorneBy: data.feeBorneBy })
            showToast(`Payment of ${formatMoney(data.amount, paying.currency.code)} recorded.`, 'success')
            setPaying(null)
            void query.refetch()
            onChanged()
          } catch (error) {
            showToast(apiErrorMessage(error, 'Could not record the payment.'), 'error')
            throw error
          }
        }}
      />
    </div>
  )
}

function DriversQueue() {
  const { can } = useAuth()
  const navigate = useNavigate()
  const query = useQuery({ queryKey: ['handovers', 'overview', 'work'], queryFn: ({ signal }) => driverMoneyApi.overview(signal) })
  const rows = (query.data?.data ?? []).filter((r) => Number(r.money.cashHeld) > 0)
  if (query.isLoading) return <div className="p-4"><TableSkeleton rows={5} cols={4} /></div>
  if (query.isError) return <QueueError error={query.error} />
  if (rows.length === 0) return <div className="p-6"><EmptyState title="All handed over" message="No driver is holding company cash." /></div>
  return (
    <div className="overflow-x-auto">
      <table className="ui-table min-w-[620px]">
        <thead><tr><th>Driver</th><th className="text-right">Cash held</th><th className="text-right">Shortage</th><th>Last hand over</th><th className="text-right">Action</th></tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.driver.id}>
              <td className="cell-primary whitespace-nowrap"><EntityLink kind="driver" id={r.driver.id} className="font-semibold">{r.driver.name}</EntityLink></td>
              <td className="text-right font-semibold tabular-nums">{formatMoney(r.money.cashHeld)}</td>
              <td className="text-right tabular-nums">{Number(r.money.shortage) > 0 ? formatMoney(r.money.shortage) : '—'}</td>
              <td>{r.lastHandover ? formatDateTime(r.lastHandover.handedOverAt) : 'Never'}</td>
              <td className="text-right">{can('handovers:write') ? <Button size="sm" variant="secondary" onClick={() => navigate(`/hand-over?driverId=${r.driver.id}`)}>Hand over</Button> : null}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function ReversalsQueue({ page, setPage }: { page: number; setPage: (p: number) => void }) {
  const query = useQuery({ queryKey: ['reversals', 'work', page], queryFn: ({ signal }) => cashControlApi.reversals({ page, pageSize: PAGE_SIZE }, signal) })
  const rows = query.data?.data ?? []
  if (query.isLoading) return <div className="p-4"><TableSkeleton rows={5} cols={4} /></div>
  if (query.isError) return <QueueError error={query.error} />
  if (rows.length === 0) return <div className="p-6"><EmptyState title="No reversals" message="Nothing was reversed recently." /></div>
  return (
    <div>
      <div className="overflow-x-auto">
        <table className="ui-table min-w-[640px]">
          <thead><tr><th>Reversal</th><th>What</th><th>Reason</th><th>By</th><th>When</th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                <td className="cell-primary whitespace-nowrap">{r.reversalNumber}</td>
                <td>{REVERSAL_PAGE[r.originalType] ? <Link to={REVERSAL_PAGE[r.originalType]} className="text-[var(--color-brand-link)] hover:underline">{r.originalType.toLowerCase().replace(/_/g, ' ')}</Link> : r.originalType.toLowerCase().replace(/_/g, ' ')}</td>
                <td className="max-w-[280px] truncate" title={r.reason}>{r.reason}</td>
                <td>{r.createdBy?.name ?? '—'}</td>
                <td>{formatDateTime(r.createdAt)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="px-4 py-3"><Pagination page={page} totalPages={query.data?.pagination.totalPages ?? 1} totalItems={query.data?.pagination.total ?? 0} pageSize={PAGE_SIZE} onPageChange={setPage} /></div>
    </div>
  )
}

/**
 * Goods-return refunds (owner decisions 26 Nov 2026), worked in place with the same panel and rules as the receiving
 * drawer: Finance records what the merchant actually refunded on an approved refund; Admin/Owner also approve, decide
 * who bears what was never repaid, and record exceptions.
 */
function RefundsQueue({ which, onChanged }: { which: 'open' | 'pending'; onChanged: () => void }) {
  const query = useQuery({ queryKey: ['goods-returns', 'queue', which], queryFn: () => goodsReturnsApi.queue(which) })
  if (query.isLoading) return <div className="p-4"><TableSkeleton rows={4} cols={4} /></div>
  if (query.isError) return <QueueError error={query.error} />
  return (
    <div className="px-4 pb-4">
      <GoodsReturnsPanel
        list={{ rows: query.data?.data ?? [], reload: async () => { await query.refetch(); onChanged() } }}
        title={which === 'pending' ? 'Refunds waiting for your decision' : 'Approved refunds the merchant still has to settle'}
        emptyText={which === 'pending' ? 'No refund is waiting for a decision.' : 'No merchant refund is outstanding.'}
      />
    </div>
  )
}
