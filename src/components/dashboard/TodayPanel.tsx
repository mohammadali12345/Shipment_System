import { useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight } from 'lucide-react'
import { useQuery } from '@tanstack/react-query'
import { todayApi, type CurrencyLine } from '../../api/today'
import { useAuth } from '../../app/providers/AuthProvider'
import { cn } from '../../lib/cn'
import { formatMoney } from '../../lib/formatters'
import { Segmented } from '../ui/Segmented'
import { AnimatedNumber } from '../ui/AnimatedNumber'
import { MoneyTrendChart } from './MoneyTrendChart'
import { cardAccentVars, type AccentFamily } from '../../lib/accents'

type Focus = 'both' | 'turkey' | 'lebanon'

function lines(values: CurrencyLine[]): string {
  return values.length === 0 ? 'None' : values.map((v) => formatMoney(v.amount, v.code)).join(' · ')
}

function Tile({
  label,
  value,
  to,
  attention,
  hint,
}: {
  label: string
  value: string | number
  to?: string
  /** Highlights the tile when there is something to do. */
  attention?: boolean
  hint?: string
}) {
  const body = (
    <>
      {attention ? <span className="absolute top-3 right-3 size-2 rounded-full bg-[var(--color-warning-dot)] shadow-[0_0_0_4px_var(--color-warning-bg)]" aria-hidden /> : null}
      <p className="pr-4 text-[12px] font-semibold text-[var(--color-text-muted)]">{label}</p>
      <p
        className={cn(
          'font-display mt-1.5 text-[1.6rem] leading-none font-extrabold tracking-[-0.02em] tabular-nums',
          attention ? 'text-[var(--color-text-primary)]' : 'text-[var(--color-text-muted)]',
          typeof value === 'string' && value.length > 14 && 'text-[1.05rem] leading-snug',
        )}
      >
        {typeof value === 'number' ? <AnimatedNumber value={value} /> : value}
      </p>
      {hint ? <p className="mt-1 text-[11.5px] text-[var(--color-text-muted)]">{hint}</p> : null}
      {to && attention ? (
        <span className="mt-2 inline-flex items-center gap-1 text-[12px] font-bold text-[var(--color-brand-link)]">
          Open <ArrowRight className="size-3.5 transition-transform group-hover:translate-x-0.5 motion-reduce:transform-none" aria-hidden />
        </span>
      ) : null}
    </>
  )
  const className = cn(
    'group relative block min-w-0 overflow-hidden rounded-[var(--radius-md)] border p-3.5',
    'transition-[box-shadow,transform,border-color,background-color] duration-[var(--motion-base)] ease-[var(--ease-hover)]',
    attention
      ? 'border-[var(--color-warning-border)] bg-[linear-gradient(135deg,var(--color-warning-bg),var(--color-surface)_75%)]'
      : 'border-[var(--color-border-soft)] bg-[var(--color-surface-inset)]',
    to && 'hover:-translate-y-0.5 hover:border-[var(--color-border-accent)] hover:shadow-[var(--shadow-card-hover)] motion-reduce:transform-none',
  )
  return to ? (
    <Link to={to} className={className}>{body}</Link>
  ) : (
    <div className={className}>{body}</div>
  )
}

function Section({ title, done, children, accent = 'ops' }: { title: string; done?: string; children: React.ReactNode; accent?: AccentFamily }) {
  return (
    <section className="ui-card flex flex-col gap-3 p-4 sm:p-5" style={cardAccentVars(accent)}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 className="section-eyebrow">{title}</h2>
        {done ? <p className="text-[12px] text-[var(--color-text-muted)]">{done}</p> : null}
      </div>
      <div className="grid grid-cols-1 gap-3 min-[480px]:grid-cols-2 xl:grid-cols-4">{children}</div>
    </section>
  )
}

/** The first thing each employee sees: what is waiting for them today, with a link to do it. */
export function TodayPanel({ children, hideTrend = false }: { children?: React.ReactNode; hideTrend?: boolean }) {
  const { user } = useAuth()
  const [focus, setFocus] = useState<Focus>('both')
  const query = useQuery({
    queryKey: ['dashboard', 'today'],
    queryFn: ({ signal }) => todayApi.get(signal),
    refetchInterval: 60_000,
  })
  const data = query.data
  if (query.isLoading) {
    return <div className="ui-card h-28 animate-pulse" aria-busy aria-label="Loading today's work" />
  }
  if (!data) return null

  const hasBothOffices = Boolean(data.turkey && data.lebanon)
  const showTurkey = data.turkey && (focus === 'both' || focus === 'turkey')
  const showLebanon = data.lebanon && (focus === 'both' || focus === 'lebanon')
  const firstName = user?.name?.split(' ')[0] ?? ''

  return (
    <div className="flex flex-col gap-5" data-testid="today-panel">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="font-display text-[20px] font-extrabold tracking-[-0.02em] text-[var(--color-text-primary)]">
            {firstName ? `Today, ${firstName}` : 'Today'}
          </h2>
          <p className="text-[13px] text-[var(--color-text-secondary)]">What is waiting for you. Each box opens the page where you do it.</p>
        </div>
        {hasBothOffices ? (
          <Segmented<Focus>
            label="Which office"
            value={focus}
            onChange={setFocus}
            options={[
              { value: 'both', label: 'Both offices' },
              { value: 'turkey', label: 'Turkey' },
              { value: 'lebanon', label: 'Lebanon' },
            ]}
          />
        ) : null}
      </div>

      {children}

      {showTurkey && data.turkey ? (
        <Section accent="transport" title="Turkey office" done={`Done today: ${data.turkey.doneToday.goodsReceived} goods received · ${data.turkey.doneToday.shipmentsCreated} shipments created`}>
          <Tile label="Goods waiting for a shipment" value={data.turkey.receivingsWaiting} to="/turkey-receiving" attention={data.turkey.receivingsWaiting > 0} />
          <Tile label="Shipments waiting for a load" value={data.turkey.shipmentsWaitingForLoad} to="/shipments" attention={data.turkey.shipmentsWaitingForLoad > 0} />
          <Tile label="Loads being prepared" value={data.turkey.loadsBeingPrepared} to="/loads" attention={data.turkey.loadsBeingPrepared > 0} />
          <Tile label="Loads on the way" value={data.turkey.loadsOnTheWay} to="/loads" attention={false} />
          {data.costsThisMonth ? <Tile label="Turkey costs this month" value={lines(data.costsThisMonth.turkey)} to="/expenses" attention={data.costsThisMonth.turkey.length > 0} /> : null}
        </Section>
      ) : null}

      {showLebanon && data.lebanon ? (
        <Section
          accent="delivery"
          title="Lebanon office"
          done={`Done today: ${data.lebanon.doneToday.deliveriesDelivered} delivered · ${data.lebanon.doneToday.paymentsReceived.length ? data.lebanon.doneToday.paymentsReceived.map((v) => formatMoney(v.amount, v.code)).join(' + ') : 'no payments'} received · ${data.lebanon.doneToday.handOvers} hand over${data.lebanon.doneToday.handOvers === 1 ? '' : 's'}`}
        >
          <Tile label="Loads arrived, not processed" value={data.lebanon.loadsToProcess} to="/lebanon-arrival" attention={data.lebanon.loadsToProcess > 0} />
          <Tile label="Deliveries without a driver" value={data.lebanon.deliveriesWithoutDriver} to="/deliveries" attention={data.lebanon.deliveriesWithoutDriver > 0} />
          <Tile label="Out for delivery now" value={data.lebanon.deliveriesOut} to="/deliveries" attention={false} />
          <Tile label="Failed deliveries" value={data.lebanon.deliveriesFailed} to="/deliveries" attention={data.lebanon.deliveriesFailed > 0} />
          <Tile label="Customers still to pay (shipping)" value={lines(data.lebanon.customersStillToPay)} to="/deliveries" attention={data.lebanon.customersStillToPay.length > 0} />
          {data.drivers ? (
            <Tile
              label="Drivers are holding"
              value={lines(data.drivers.cashHeld)}
              hint={data.drivers.driversHolding > 0 ? `${data.drivers.driversHolding} driver${data.drivers.driversHolding === 1 ? '' : 's'} to hand over` : 'No cash to collect'}
              to="/hand-over"
              attention={data.drivers.driversHolding > 0}
            />
          ) : null}
          {data.costsThisMonth ? <Tile label="Lebanon costs this month" value={lines(data.costsThisMonth.lebanon)} to="/expenses" attention={data.costsThisMonth.lebanon.length > 0} /> : null}
        </Section>
      ) : null}

      {data.money && focus === 'both' ? (
        <Section accent="finance" title="Money">
          {hideTrend ? null : <div className="col-span-full"><MoneyTrendChart trend={data.money.trend} /></div>}
          <Tile label="Customers owe us" value={lines(data.money.customersOweUs)} to="/debts" attention={data.money.customersOweUs.length > 0} />
          <Tile label="We owe merchants" value={lines(data.money.weOweMerchants)} to="/debts" attention={data.money.weOweMerchants.length > 0} />
          {data.drivers ? <Tile label="We owe drivers (earnings)" value={lines(data.drivers.weOweDrivers)} to="/hand-over" attention={data.drivers.weOweDrivers.length > 0} /> : null}
          {!data.lebanon && data.drivers ? (
            <Tile label="Drivers are holding" value={lines(data.drivers.cashHeld)} to="/hand-over" attention={data.drivers.driversHolding > 0} />
          ) : null}
        </Section>
      ) : null}

      {data.todayFinance && focus === 'both' ? (
        <Section accent="finance" title="Today's finances">
          <Tile label="Income today (collected)" value={lines(data.todayFinance.income)} to="/accounts" attention={data.todayFinance.income.length > 0} />
          <Tile label="Expenses today" value={lines(data.todayFinance.expenses)} to="/expenses" attention={data.todayFinance.expenses.length > 0} />
          {data.todayFinance.net.map((n) => (
            <Tile
              key={n.code}
              label={`Net today (${n.code})`}
              value={formatMoney(n.amount, n.code)}
              attention={Number(n.amount) !== 0}
            />
          ))}
        </Section>
      ) : null}
    </div>
  )
}
