import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ChevronDown, ChevronRight, Store, TrendingDown } from 'lucide-react'
import { Link } from 'react-router-dom'
import { financeApi } from '../../api/finance'
import { useAuth } from '../../app/providers/AuthProvider'
import { DataTable } from '../../components/ui/DataTable'
import { EmptyState } from '../../components/ui/EmptyState'
import { FilterToolbar } from '../../components/ui/FilterToolbar'
import { TableSkeleton } from '../../components/ui/Skeleton'
import { StatCard } from '../../components/ui/StatCard'
import { StatusBadge } from '../../components/ui/StatusBadge'
import { useDebouncedValue } from '../../hooks/useDebouncedValue'
import { formatMoney } from '../../lib/formatters'
import { cn } from '../../lib/cn'

function useMerchantPayables() {
  return useQuery({
    queryKey: ['finance', 'merchant-payables'],
    queryFn: ({ signal }) => financeApi.merchantPayables(signal),
    staleTime: 30_000,
  })
}

type PayableItem = NonNullable<ReturnType<typeof useMerchantPayables>['data']>[number]

function paymentStatusBadge(status: string) {
  const map: Record<string, { label: string; variant: 'warning' | 'success' | 'info' | 'neutral' }> = {
    PENDING: { label: 'Pending', variant: 'warning' },
    PAID: { label: 'Paid', variant: 'success' },
    PARTIAL: { label: 'Partial', variant: 'info' },
  }
  const v = map[status] ?? { label: status, variant: 'neutral' as const }
  return <StatusBadge label={v.label} variant={v.variant} />
}

function MerchantRow({ row }: { row: PayableItem }) {
  const [expanded, setExpanded] = useState(false)
  const bal = parseFloat(row.balance)
  const isOwed = bal < 0

  return (
    <>
      <tr
        className={cn('border-b border-[var(--color-border-subtle)] cursor-pointer hover:bg-[var(--color-surface-muted)]', expanded && 'bg-[var(--color-surface-muted)]')}
        onClick={() => row.customers.length > 0 && setExpanded((v) => !v)}
      >
        <td className="py-3 pr-4 pl-3">
          <div className="flex items-center gap-2">
            {row.customers.length > 0 ? (
              expanded ? <ChevronDown className="size-3.5 shrink-0 text-[var(--color-text-muted)]" /> : <ChevronRight className="size-3.5 shrink-0 text-[var(--color-text-muted)]" />
            ) : <span className="size-3.5" />}
            <Link to={`/merchants/${row.merchantId}`} className="font-semibold hover:underline" onClick={(e) => e.stopPropagation()}>
              {row.merchantCode}
            </Link>
            <span className="text-[var(--color-text-muted)]">{row.merchantName}</span>
          </div>
        </td>
        <td className="py-3 pr-4 text-right tabular-nums">
          {isOwed ? (
            <span className="font-semibold text-[var(--color-danger-text)]">
              − {row.currency} {formatMoney(Math.abs(bal).toFixed(2))}
            </span>
          ) : bal > 0 ? (
            <span className="text-[var(--color-success-text)] font-semibold">
              {row.currency} {formatMoney(bal.toFixed(2))}
            </span>
          ) : (
            <span className="text-[var(--color-text-faint)]">Settled</span>
          )}
        </td>
        <td className="py-3 text-right tabular-nums pr-4">
          <span className="text-[var(--color-text-muted)] text-[12px]">{row.customers.length}</span>
        </td>
        <td className="py-3 pr-3">
          <div className="flex flex-wrap gap-1.5">
            {row.customers.slice(0, 3).map((c) => (
              <Link
                key={c.customerId}
                to={`/customers/${c.customerId}`}
                className="inline-flex items-center rounded-full bg-[var(--accent-sky-bg)] px-2 py-0.5 text-[11.5px] font-semibold text-[var(--accent-sky-fg)] hover:underline"
                onClick={(e) => e.stopPropagation()}
              >
                {c.customerCode}
              </Link>
            ))}
            {row.customers.length > 3 && (
              <span className="text-[11.5px] text-[var(--color-text-muted)]">+{row.customers.length - 3} more</span>
            )}
          </div>
        </td>
      </tr>
      {expanded && row.customers.length > 0 && (
        <tr className="border-b border-[var(--color-border-subtle)]">
          <td colSpan={4} className="px-8 pb-3 pt-0">
            <div className="rounded-[var(--radius-md)] border border-[var(--color-border)] overflow-hidden">
              <table className="w-full text-[12px]">
                <thead className="bg-[var(--color-surface-inset)]">
                  <tr>
                    <th className="px-3 py-2 text-left font-semibold text-[var(--color-text-muted)] uppercase tracking-wide text-[11px]">Customer</th>
                    <th className="px-3 py-2 text-left font-semibold text-[var(--color-text-muted)] uppercase tracking-wide text-[11px]">Receiving</th>
                    <th className="px-3 py-2 text-right font-semibold text-[var(--color-text-muted)] uppercase tracking-wide text-[11px]">Goods value</th>
                    <th className="px-3 py-2 text-right font-semibold text-[var(--color-text-muted)] uppercase tracking-wide text-[11px]">We funded</th>
                    <th className="px-3 py-2 text-center font-semibold text-[var(--color-text-muted)] uppercase tracking-wide text-[11px]">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {row.customers.map((c) => (
                    <tr key={c.receivingId} className="border-t border-[var(--color-border-subtle)]">
                      <td className="px-3 py-2">
                        <Link to={`/customers/${c.customerId}`} className="font-semibold hover:underline">
                          {c.customerCode}
                        </Link>
                        <span className="ml-1.5 text-[var(--color-text-muted)]">{c.customerName}</span>
                      </td>
                      <td className="px-3 py-2 text-[var(--color-text-secondary)]">{c.receivingNumber}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{row.currency} {formatMoney(c.goodsValue)}</td>
                      <td className="px-3 py-2 text-right tabular-nums font-semibold">{row.currency} {formatMoney(c.fundedAmount)}</td>
                      <td className="px-3 py-2 text-center">{paymentStatusBadge(c.paymentStatus)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </td>
        </tr>
      )}
    </>
  )
}

export function MerchantPayablesPage() {
  const { can } = useAuth()
  const { data = [], isLoading } = useMerchantPayables()
  const [search, setSearch] = useState('')
  const debouncedSearch = useDebouncedValue(search, 200)

  if (!can('finance:read')) {
    return (
      <div className="page-container text-[var(--color-text-muted)]">
        You do not have permission to view merchant payables.
      </div>
    )
  }

  const filtered = debouncedSearch
    ? data.filter(
        (r) =>
          r.merchantName.toLowerCase().includes(debouncedSearch.toLowerCase()) ||
          r.merchantCode.toLowerCase().includes(debouncedSearch.toLowerCase()),
      )
    : data

  const totalByCurrency = data.reduce<Record<string, number>>((acc, row) => {
    const bal = parseFloat(row.balance)
    if (bal < 0) {
      acc[row.currency] = (acc[row.currency] ?? 0) + Math.abs(bal)
    }
    return acc
  }, {})

  return (
    <div className="page-container flex flex-col gap-5">
      <div className="flex flex-wrap gap-3">
        {Object.entries(totalByCurrency).map(([cur, total]) => (
          <StatCard
            key={cur}
            label={`Total owed (${cur})`}
            value={`${cur} ${formatMoney(total.toFixed(2))}`}
            icon={TrendingDown}
            accent="warning"
          />
        ))}
        {Object.keys(totalByCurrency).length === 0 && !isLoading && (
          <p className="text-sm text-[var(--color-text-muted)]">No outstanding payables.</p>
        )}
      </div>

      {isLoading ? (
        <TableSkeleton rows={6} cols={4} />
      ) : (
        <>
          <FilterToolbar
            search={search}
            onSearchChange={setSearch}
            searchPlaceholder="Search merchant name or code…"
          />
          <DataTable>
            <table className="ui-table w-full text-sm">
              <thead>
                <tr className="border-b border-[var(--color-border)]">
                  <th className="pl-3 pr-4 py-2.5 text-left">Merchant</th>
                  <th className="pr-4 py-2.5 text-right">Balance</th>
                  <th className="pr-4 py-2.5 text-right">Receivings</th>
                  <th className="pr-3 py-2.5 text-left">Customers</th>
                </tr>
              </thead>
              <tbody>
                {filtered.length === 0 && (
                  <tr>
                    <td colSpan={4} className="py-8 text-center">
                      <EmptyState
                        icon={Store}
                        title="No merchant payables"
                        message={search ? 'No merchants match your search.' : 'No outstanding payables found.'}
                      />
                    </td>
                  </tr>
                )}
                {filtered.map((row) => (
                  <MerchantRow key={row.merchantId} row={row} />
                ))}
              </tbody>
            </table>
          </DataTable>
        </>
      )}
    </div>
  )
}
