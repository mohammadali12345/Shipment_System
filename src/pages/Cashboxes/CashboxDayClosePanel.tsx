import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { CalendarCheck2, Lock, LockOpen } from 'lucide-react'
import { useState } from 'react'
import { apiErrorMessage } from '../../api/client'
import { cashControlApi, type CashSummaryRow } from '../../api/cashControl'
import { useApp } from '../../app/providers/AppProvider'
import { useAuth } from '../../app/providers/AuthProvider'
import { Button } from '../../components/ui/Button'
import { Card, CardHeader } from '../../components/ui/Card'
import { textareaClassName } from '../../components/ui/FormField'
import { Modal } from '../../components/ui/Modal'
import { TableSkeleton } from '../../components/ui/Skeleton'
import { StatusBadge } from '../../components/ui/StatusBadge'
import { cn } from '../../lib/cn'
import { formatDate, formatDateTime, formatMoney } from '../../lib/formatters'

/**
 * Daily cashbox closing (owner decisions C1–C6): a day closes on a matched or approved count of that day that equals
 * the closing balance, in order; once closed, no cash can be dated in it (late cash is posted on the current day).
 * Only the Admin reopens, with a reason. Unclosed days with cash are flagged.
 */
export function CashboxDayClosePanel({ boxes }: { boxes: CashSummaryRow[] }) {
  const { can, role } = useAuth()
  const { showToast } = useApp()
  const qc = useQueryClient()
  const [boxId, setBoxId] = useState(boxes[0]?.id ?? '')
  const [reopenDay, setReopenDay] = useState<string | null>(null)
  const [reason, setReason] = useState('')
  const box = boxes.find((b) => b.id === boxId) ?? boxes[0]
  const status = useQuery({ queryKey: ['cash-days', box?.id], queryFn: ({ signal }) => cashControlApi.days(box!.id, signal), enabled: Boolean(box) })
  const refresh = () => { void qc.invalidateQueries({ queryKey: ['cash-days'] }); void qc.invalidateQueries({ queryKey: ['cash'] }) }
  const close = useMutation({
    mutationFn: (day: string) => cashControlApi.closeDay(box!.id, day),
    onSuccess: (_r, day) => { showToast(`${formatDate(day)} is closed for ${box?.name}.`, 'success'); refresh() },
    onError: (e) => showToast(apiErrorMessage(e, 'The day could not be closed.'), 'error'),
  })
  const reopen = useMutation({
    mutationFn: () => cashControlApi.reopenDay(box!.id, reopenDay!, reason),
    onSuccess: (r) => { showToast(`Reopened: ${r.reopened.map((d) => formatDate(d)).join(', ')}.`, 'success'); setReopenDay(null); setReason(''); refresh() },
    onError: (e) => showToast(apiErrorMessage(e, 'The day could not be reopened.'), 'error'),
  })
  if (!box) return null
  const data = status.data
  const firstOpenToClose = data?.days.slice().reverse().find((d) => d.state === 'OPEN' && (d.movements > 0 || d.day === data.today) && (!data.lastClosed || d.day > data.lastClosed))

  return (
    <Card accent="finance" className="overflow-hidden">
      <CardHeader
        bordered
        title="Daily closing"
        subtitle={data?.lastClosed ? `Closed up to ${formatDate(data.lastClosed)}` : 'No day closed yet'}
        icon={CalendarCheck2}
        accent="finance"
        action={boxes.length > 1 ? (
          <select aria-label="Cashbox" value={box.id} onChange={(e) => setBoxId(e.target.value)} className="h-9 rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-surface)] px-3 text-[13px]">
            {boxes.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
          </select>
        ) : undefined}
      />
      <div className="p-4">
        {data && data.openDaysWithActivity > 0 ? (
          <p className="mb-3 rounded-[var(--radius-md)] bg-[var(--color-warning-bg)] px-3 py-2 text-[12.5px] text-[var(--color-warning-text)]">
            {data.openDaysWithActivity} earlier day{data.openDaysWithActivity === 1 ? '' : 's'} with cash {data.openDaysWithActivity === 1 ? 'is' : 'are'} not closed yet. Days close in order.
          </p>
        ) : null}
        {status.isLoading ? <TableSkeleton rows={5} cols={4} /> : status.isError ? (
          <p role="alert" className="text-[13px] text-[var(--color-danger-text)]">{apiErrorMessage(status.error, 'The days could not be loaded.')}</p>
        ) : (
          <ul className="flex flex-col divide-y divide-[var(--color-border-soft)]">
            {data!.days.filter((d) => d.state === 'CLOSED' || d.movements > 0 || d.day === data!.today).map((d) => (
              <li key={d.day} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-[13px] transition-colors duration-150 hover:bg-[var(--color-surface-hover,transparent)]">
                <div className="flex min-w-0 items-center gap-2.5">
                  <span className={cn('grid size-7 place-items-center rounded-full', d.state === 'CLOSED' ? 'bg-[var(--color-success-bg)] text-[var(--color-success-text)]' : 'bg-[var(--color-surface-muted)] text-[var(--color-text-muted)]')}>
                    {d.state === 'CLOSED' ? <Lock className="size-3.5" /> : <LockOpen className="size-3.5" />}
                  </span>
                  <div className="min-w-0">
                    <p className="font-semibold">{formatDate(d.day)}{d.day === data!.today ? ' · today' : ''}</p>
                    <p className="text-[12px] text-[var(--color-text-muted)]">
                      {d.state === 'CLOSED' ? `Closed at ${formatMoney(d.closingBalance!, box.currency.code)} · ${formatDateTime(d.close!.closedAt)}` : `${d.movements} cash movement${d.movements === 1 ? '' : 's'}`}
                      {d.history.some((h) => h.reopenedAt) ? ` · reopened ${d.history.filter((h) => h.reopenedAt).length}×` : ''}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <StatusBadge label={d.state === 'CLOSED' ? 'Closed' : 'Open'} variant={d.state === 'CLOSED' ? 'success' : 'neutral'} />
                  {d.state === 'OPEN' && can('cash:count') && firstOpenToClose?.day === d.day ? (
                    <Button size="sm" disabled={close.isPending} onClick={() => close.mutate(d.day)}>Close day</Button>
                  ) : null}
                  {d.state === 'CLOSED' && role === 'ADMIN' ? (
                    <Button size="sm" variant="secondary" onClick={() => setReopenDay(d.day)}>Reopen</Button>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        )}
        <p className="mt-3 text-[12px] text-[var(--color-text-muted)]">
          A day closes on a matched or approved count of that day. Cash recorded later for a closed day is posted on the current day as a late entry.
        </p>
      </div>
      <Modal
        open={reopenDay !== null}
        onClose={() => setReopenDay(null)}
        title={`Reopen ${reopenDay ? formatDate(reopenDay) : ''}`}
        description="Reopens this day and every later closed day of this cashbox. The closes stay in the history."
        footer={(
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setReopenDay(null)} disabled={reopen.isPending}>Cancel</Button>
            <Button onClick={() => reopen.mutate()} disabled={reopen.isPending}>Reopen</Button>
          </div>
        )}
      >
        <label className="flex flex-col gap-1 text-[13px]">
          <span className="font-semibold">Reason</span>
          <textarea name="reason" rows={2} value={reason} onChange={(e) => setReason(e.target.value)} className={textareaClassName} />
        </label>
      </Modal>
    </Card>
  )
}
