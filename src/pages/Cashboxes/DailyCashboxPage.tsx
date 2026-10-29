import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { CalendarDays, Landmark } from 'lucide-react'
import { financeApi } from '../../api/finance'
import { useAuth } from '../../app/providers/AuthProvider'
import { DataTable } from '../../components/ui/DataTable'
import { TableSkeleton } from '../../components/ui/Skeleton'
import { StatCard } from '../../components/ui/StatCard'
import { FormField, inputClassName } from '../../components/ui/FormField'
import { useCashSummary } from '../../hooks/queries/useCashControl'
import { formatMoney, formatDate } from '../../lib/formatters'

function useDailyCashbox(accountId: string, from: string, to: string) {
  return useQuery({
    queryKey: ['finance', 'daily-cashbox', accountId, from, to],
    queryFn: ({ signal }) => financeApi.dailyCashbox(accountId, { from, to, signal }),
    enabled: !!accountId,
    staleTime: 30_000,
  })
}

export function DailyCashboxPage() {
  const { can } = useAuth()
  const summary = useCashSummary()
  const boxes = summary.data?.data ?? []

  const [accountId, setAccountId] = useState('')
  const [from, setFrom] = useState(() => {
    const d = new Date()
    d.setDate(1)
    return d.toISOString().slice(0, 10)
  })
  const [to, setTo] = useState(() => new Date().toISOString().slice(0, 10))

  const { data = [], isLoading } = useDailyCashbox(accountId, from, to)

  if (!can('finance:read')) {
    return (
      <div className="p-6 text-[var(--color-text-muted)]">
        You do not have permission to view cashbox activity.
      </div>
    )
  }

  const selectedBox = boxes.find((b) => b.id === accountId)

  return (
    <div className="flex flex-col gap-6 p-6">
      <div>
        <h1 className="text-xl font-bold">Daily Cashbox</h1>
        <p className="mt-0.5 text-sm text-[var(--color-text-muted)]">
          Day-by-day opening and closing balances, inflows, and outflows for a cashbox.
        </p>
      </div>

      <div className="flex flex-wrap gap-3">
        <FormField label="Cashbox" className="min-w-[200px]">
          <select
            className={inputClassName}
            value={accountId}
            onChange={(e) => setAccountId(e.target.value)}
          >
            <option value="">Select cashbox…</option>
            {boxes.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name} ({b.currency.code})
              </option>
            ))}
          </select>
        </FormField>
        <FormField label="From">
          <input type="date" className={inputClassName} value={from} onChange={(e) => setFrom(e.target.value)} />
        </FormField>
        <FormField label="To">
          <input type="date" className={inputClassName} value={to} onChange={(e) => setTo(e.target.value)} />
        </FormField>
      </div>

      {selectedBox && data.length > 0 && (
        <div className="flex flex-wrap gap-3">
          <StatCard
            label="Current balance"
            value={formatMoney(selectedBox.balance, selectedBox.currency.code)}
            icon={Landmark}
            accent="finance"
          />
          <StatCard
            label="Total inflow"
            value={formatMoney(data.reduce((s, d) => s + parseFloat(d.inflow), 0).toFixed(2))}
            icon={CalendarDays}
            accent="ops"
          />
        </div>
      )}

      {!accountId ? (
        <p className="text-sm text-[var(--color-text-faint)]">Select a cashbox above to see daily activity.</p>
      ) : isLoading ? (
        <TableSkeleton rows={7} cols={5} />
      ) : data.length === 0 ? (
        <p className="text-sm text-[var(--color-text-faint)]">No activity in this period.</p>
      ) : (
        <DataTable>
          <table className="ui-table w-full min-w-[640px]">
            <thead>
              <tr>
                <th>Date</th>
                <th className="col-numeric">Opening</th>
                <th className="col-numeric">Inflow</th>
                <th className="col-numeric">Outflow</th>
                <th className="col-numeric">Closing</th>
              </tr>
            </thead>
            <tbody>
              {data.map((day) => (
                <tr key={day.date}>
                  <td>{formatDate(day.date)}</td>
                  <td className="col-numeric tabular-nums">{formatMoney(day.openingBalance)}</td>
                  <td className="col-numeric tabular-nums text-[var(--color-success-text)]">
                    {parseFloat(day.inflow) > 0 ? `+${formatMoney(day.inflow)}` : '—'}
                  </td>
                  <td className="col-numeric tabular-nums text-[var(--color-danger-text)]">
                    {parseFloat(day.outflow) > 0 ? `−${formatMoney(day.outflow)}` : '—'}
                  </td>
                  <td className="col-numeric tabular-nums font-semibold">{formatMoney(day.closingBalance)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </DataTable>
      )}
    </div>
  )
}
