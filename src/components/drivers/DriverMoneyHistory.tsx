import { useState } from 'react'
import type { DriverMoneyEvent, DriverMoneyHistory as History } from '../../api/driverMoney'
import { apiErrorMessage } from '../../api/client'
import { useDriverMoneyHistory } from '../../hooks/queries/useDriverMoney'
import { cn } from '../../lib/cn'
import { formatDateTime, formatMoney } from '../../lib/formatters'
import { CustomerText } from '../shared/CustomerText'
import { Button } from '../ui/Button'

const STEP = 50

const LABEL: Record<DriverMoneyEvent['kind'], string> = {
  COLLECTION: 'Collected from customer', HANDOVER: 'Handed to the office', EARNING: 'Earned', EARNING_PAID: 'Earnings paid',
  ADVANCE_GIVEN: 'Advance given', ADVANCE_REPAID: 'Advance paid back', SHORTAGE: 'Recorded as missing', SHORTAGE_CLEARED: 'Missing money settled', CASH_CHANGE: 'Cash correction',
}

export const totalsText = (list: Array<{ code: string; amount: string }> | undefined) => (list?.length ? list.map((t) => formatMoney(t.amount, t.code)).join(' + ') : formatMoney('0'))

export function DriverMoneyTotals({ totals }: { totals: History['totals'] }) {
  const rows: Array<[string, string]> = [
    ['Still to collect', totalsText(totals.toCollect)],
    ['Collected today', totalsText(totals.collectedToday)],
    [`Collected in total (${totals.collections})`, totalsText(totals.collected)],
    ['Handed to the office', totalsText(totals.handedOver)],
    ['Earned in total', totalsText(totals.earned)],
    ...(totals.leftAfterDelivery.length ? [['Delivered, not fully paid', totalsText(totals.leftAfterDelivery)] as [string, string]] : []),
  ]
  return (
    <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3">
      {rows.map(([label, value]) => (
        <div key={label} className="rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-surface)] p-3">
          <dt className="text-[12px] text-[var(--color-text-muted)]">{label}</dt>
          <dd className="mt-0.5 text-[15px] font-bold tabular-nums text-[var(--color-text-primary)]">{value}</dd>
        </div>
      ))}
    </dl>
  )
}

/** Everything that happened to a driver's money, newest first. Without `driverId`: the signed-in driver's own. */
export function DriverMoneyHistory({ driverId }: { driverId?: string }) {
  const [limit, setLimit] = useState(STEP)
  const { data, error, isFetching } = useDriverMoneyHistory(driverId, limit)
  if (!data) return <p role={error ? 'alert' : undefined} className="p-4 text-[13px] text-[var(--color-text-muted)]">{error ? apiErrorMessage(error, 'The money history could not be loaded.') : isFetching ? 'Loading…' : 'No connection. The money history was not saved on this device yet.'}</p>
  if (!data.data.length) return <p className="p-4 text-center text-[13px] text-[var(--color-text-muted)]">Nothing recorded yet.</p>
  return (
    <div>
      <ul className="flex flex-col divide-y divide-[var(--color-border)]" aria-label="Money history">
        {data.data.map((e) => (
          <li key={`${e.kind}-${e.id}`} className={cn('flex items-start justify-between gap-3 px-1 py-2.5 text-[13px]', e.reversed && 'opacity-60')}>
            <div className="min-w-0">
              <p className="font-semibold">{LABEL[e.kind]}{e.reversed ? ' · reversed, not counted' : ''}</p>
              {e.customer ? <p><CustomerText customer={e.customer} /></p> : null}
              {e.kind === 'COLLECTION' && e.forShipping != null ? <p className="text-[12px]">{[['Shipping', e.forShipping], ['Goods', e.forGoods], ['Advance', e.advance]].filter(([, v]) => Number(v ?? 0) > 0).map(([k, v]) => `${k} ${formatMoney(v!, e.currency)}`).join(' · ')}</p> : null}
              <p className="text-[12px] text-[var(--color-text-muted)]">
                {[formatDateTime(e.at), e.number, e.shipmentNumber, e.method, e.stillHolding && Number(e.stillHolding) > 0 ? `still holding ${formatMoney(e.stillHolding, e.currency)}` : null, e.shortage && Number(e.shortage) > 0 ? `missing ${formatMoney(e.shortage, e.currency)}` : null].filter(Boolean).join(' · ')}
              </p>
            </div>
            <span className={cn('shrink-0 font-bold tabular-nums', e.reversed && 'line-through')}>{formatMoney(e.amount, e.currency)}</span>
          </li>
        ))}
      </ul>
      {data.hasMore ? <div className="pt-3 text-center"><Button size="sm" variant="secondary" loading={isFetching} onClick={() => setLimit((l) => l + STEP)}>Show older</Button></div> : null}
    </div>
  )
}
