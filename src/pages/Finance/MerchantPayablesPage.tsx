import { useQuery } from '@tanstack/react-query'
import { Store, TrendingDown } from 'lucide-react'
import { Link } from 'react-router-dom'
import { financeApi } from '../../api/finance'
import { useAuth } from '../../app/providers/AuthProvider'
import { DataTable } from '../../components/ui/DataTable'
import { TableSkeleton } from '../../components/ui/Skeleton'
import { StatCard } from '../../components/ui/StatCard'
import { formatMoney } from '../../lib/formatters'

function useMerchantPayables() {
  return useQuery({
    queryKey: ['finance', 'merchant-payables'],
    queryFn: ({ signal }) => financeApi.merchantPayables(signal),
    staleTime: 30_000,
  })
}

export function MerchantPayablesPage() {
  const { can } = useAuth()
  const { data = [], isLoading } = useMerchantPayables()

  if (!can('finance:read')) {
    return (
      <div className="p-6 text-[var(--color-text-muted)]">
        You do not have permission to view merchant payables.
      </div>
    )
  }

  const totalByCurrency = data.reduce<Record<string, number>>((acc, row) => {
    const bal = parseFloat(row.balance)
    if (bal < 0) {
      acc[row.currency] = (acc[row.currency] ?? 0) + Math.abs(bal)
    }
    return acc
  }, {})

  return (
    <div className="flex flex-col gap-6 p-6">
      <div>
        <h1 className="text-xl font-bold">Merchant Payables</h1>
        <p className="mt-0.5 text-sm text-[var(--color-text-muted)]">
          Amounts the company owes each merchant, with the customers whose goods created the obligation.
        </p>
      </div>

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
        <DataTable>
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-[var(--color-border)]">
                <th className="py-2.5 pr-4 text-left text-[12px] font-semibold uppercase tracking-wide text-[var(--color-text-muted)]">
                  Merchant
                </th>
                <th className="py-2.5 pr-4 text-right text-[12px] font-semibold uppercase tracking-wide text-[var(--color-text-muted)]">
                  Balance Owed
                </th>
                <th className="py-2.5 text-left text-[12px] font-semibold uppercase tracking-wide text-[var(--color-text-muted)]">
                  Linked Customers
                </th>
              </tr>
            </thead>
            <tbody>
              {data.length === 0 && (
                <tr>
                  <td colSpan={3} className="py-8 text-center text-sm text-[var(--color-text-faint)]">
                    <Store className="mx-auto mb-2 size-8 opacity-30" />
                    No merchant payables found.
                  </td>
                </tr>
              )}
              {data.map((row) => {
                const bal = parseFloat(row.balance)
                const isOwed = bal < 0
                return (
                  <tr key={row.merchantId} className="border-b border-[var(--color-border-subtle)] last:border-0">
                    <td className="py-3 pr-4">
                      <Link
                        to={`/merchants/${row.merchantId}`}
                        className="font-semibold hover:underline"
                      >
                        {row.merchantCode}
                      </Link>
                      <span className="ml-2 text-[var(--color-text-muted)]">{row.merchantName}</span>
                    </td>
                    <td className="py-3 pr-4 text-right tabular-nums">
                      {isOwed ? (
                        <span className="font-semibold text-[var(--color-danger-text)]">
                          − {row.currency} {formatMoney(Math.abs(bal).toFixed(2))}
                        </span>
                      ) : (
                        <span className="text-[var(--color-text-muted)]">
                          {row.currency} {formatMoney(bal.toFixed(2))}
                        </span>
                      )}
                    </td>
                    <td className="py-3">
                      {row.customers.length === 0 ? (
                        <span className="text-[var(--color-text-faint)]">—</span>
                      ) : (
                        <div className="flex flex-wrap gap-1.5">
                          {row.customers.map((c) => (
                            <Link
                              key={c.customerId}
                              to={`/customers/${c.customerId}`}
                              className="inline-flex items-center rounded-full bg-[var(--accent-sky-bg)] px-2 py-0.5 text-[11.5px] font-semibold text-[var(--accent-sky-fg)] hover:underline"
                            >
                              {c.customerCode} · {c.customerName}
                            </Link>
                          ))}
                        </div>
                      )}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </DataTable>
      )}
    </div>
  )
}
