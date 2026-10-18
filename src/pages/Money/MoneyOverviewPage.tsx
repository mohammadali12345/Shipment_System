import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { AlertTriangle, ArrowRight, Banknote, Coins, HandCoins, Info, Store, TrendingUp, Truck, Users, Wallet } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { moneyOverviewApi, type MoneyLine, type MoneyOverview } from '../../api/moneyOverview'
import { apiErrorMessage } from '../../api/client'
import { AnimatedMoney } from '../../components/ui/AnimatedNumber'
import { Button } from '../../components/ui/Button'
import { EmptyState } from '../../components/ui/EmptyState'
import { TableSkeleton } from '../../components/ui/Skeleton'
import { StatusBadge } from '../../components/ui/StatusBadge'
import { cn } from '../../lib/cn'
import { formatDate, formatMoney } from '../../lib/formatters'

type Tone = 'neutral' | 'good' | 'bad' | 'warn'

function Amounts({ lines, tone = 'neutral', size = 'lg' }: { lines: MoneyLine[]; tone?: Tone; size?: 'lg' | 'md' }) {
  const color =
    tone === 'good' ? 'text-[var(--color-success-text)]'
      : tone === 'bad' ? 'text-[var(--color-danger-text)]'
        : 'text-[var(--color-text-primary)]'
  if (lines.length === 0) {
    return <p className={cn('font-bold tabular-nums text-[var(--color-text-muted)]', size === 'lg' ? 'text-[1.5rem]' : 'text-[1.1rem]')}>Nothing</p>
  }
  return (
    <div className="flex flex-col gap-0.5">
      {lines.map((l) => (
        <AnimatedMoney
          key={l.code}
          amount={l.amount}
          format={(exact) => formatMoney(exact, l.code)}
          className={cn('font-bold tabular-nums leading-tight', color, size === 'lg' ? 'text-[1.4rem] sm:text-[1.5rem]' : 'text-[1.1rem]')}
        />
      ))}
    </div>
  )
}

function Tile({
  label, icon: Icon, lines, to, hint, tone, cta,
}: {
  label: string
  icon: LucideIcon
  lines: MoneyLine[]
  to: string
  hint?: string
  tone?: Tone
  cta: string
}) {
  return (
    <Link
      to={to}
      className="ui-card group flex min-w-0 flex-col gap-2 p-4 transition-shadow hover:shadow-[var(--shadow-card)] focus-visible:outline-2 focus-visible:outline-[var(--color-brand-link)]"
    >
      <p className="flex items-center gap-2 text-[12px] font-semibold text-[var(--color-text-muted)]">
        <Icon className="size-4" aria-hidden /> {label}
      </p>
      <Amounts lines={lines} tone={tone} />
      {hint ? <p className="text-[12px] text-[var(--color-text-muted)]">{hint}</p> : null}
      <span className="mt-auto inline-flex items-center gap-1 pt-1 text-[12px] font-bold text-[var(--color-brand-link)]">
        {cta} <ArrowRight className="size-3.5 transition-transform group-hover:translate-x-0.5 motion-reduce:transform-none" aria-hidden />
      </span>
    </Link>
  )
}

function Section({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-3">
      <div>
        <h2 className="text-[13px] font-bold tracking-wide text-[var(--color-text-secondary)] uppercase">{title}</h2>
        {hint ? <p className="text-[12.5px] text-[var(--color-text-muted)]">{hint}</p> : null}
      </div>
      {children}
    </section>
  )
}

function ListCard({ title, to, toLabel, empty, children }: { title: string; to: string; toLabel: string; empty: string; children: React.ReactNode[] }) {
  return (
    <div className="ui-card flex min-w-0 flex-col">
      <div className="flex items-center justify-between gap-2 border-b border-[var(--color-border-soft)] px-4 py-3">
        <h3 className="text-[14px] font-bold">{title}</h3>
        <Link to={to} className="text-[12px] font-bold text-[var(--color-brand-link)] hover:underline">{toLabel}</Link>
      </div>
      {children.length === 0 ? (
        <p className="px-4 py-6 text-center text-[13px] text-[var(--color-text-muted)]">{empty}</p>
      ) : (
        <ul className="divide-y divide-[var(--color-border-soft)]">{children}</ul>
      )}
    </div>
  )
}

const ALERT_STYLE = {
  danger: 'border-[var(--color-danger-border)] bg-[var(--color-danger-bg)] text-[var(--color-danger-text)]',
  warning: 'border-[var(--color-warning-border)] bg-[var(--color-warning-bg)] text-[var(--color-warning-text)]',
  info: 'border-[var(--color-info-border)] bg-[var(--color-info-bg)] text-[var(--color-info-text)]',
} as const

function profitTone(lines: MoneyLine[]): Tone {
  const total = lines.reduce((sum, l) => sum + Number.parseFloat(l.amount), 0)
  return total < 0 ? 'bad' : total > 0 ? 'good' : 'neutral'
}

export function MoneyOverviewPage() {
  const query = useQuery({
    queryKey: ['money-overview'],
    queryFn: ({ signal }) => moneyOverviewApi.get(signal),
    refetchInterval: 60_000,
  })

  if (query.isLoading && !query.data) {
    return (
      <div className="page-container">
        <TableSkeleton rows={6} />
      </div>
    )
  }
  if (query.isError || !query.data) {
    return (
      <div className="page-container">
        <EmptyState
          title="Could not load the money overview"
          message={apiErrorMessage(query.error, 'Please try again.')}
          action={<Button variant="secondary" onClick={() => query.refetch()}>Try again</Button>}
        />
      </div>
    )
  }
  const d: MoneyOverview = query.data

  return (
    <div className="page-container flex flex-col gap-6" data-testid="money-overview">
      <h1 className="sr-only">Money</h1>

      {d.alerts.length > 0 ? (
        <ul className="flex flex-col gap-2" aria-label="Needs attention">
          {d.alerts.map((a) => (
            <li key={a.id}>
              <Link to={a.to} className={cn('flex items-center gap-2 rounded-[var(--radius-md)] border px-3 py-2 text-[13px] font-semibold', ALERT_STYLE[a.level])}>
                {a.level === 'info' ? <Info className="size-4 shrink-0" aria-hidden /> : <AlertTriangle className="size-4 shrink-0" aria-hidden />}
                <span className="min-w-0 flex-1">{a.text}</span>
                <ArrowRight className="size-4 shrink-0" aria-hidden />
              </Link>
            </li>
          ))}
        </ul>
      ) : null}

      <Section title="Money coming in" hint="Money other people owe the company.">
        <div className="grid grid-cols-1 gap-3 min-[560px]:grid-cols-2 xl:grid-cols-3">
          <Tile
            label="Money Customers Owe" icon={Users} to="/debts" cta="See who owes"
            lines={d.customersOwe.totals}
            hint={d.customersOwe.count > 0 ? `${d.customersOwe.count} customer${d.customersOwe.count === 1 ? '' : 's'}` : 'No customer owes anything'}
          />
          <Tile
            label="Cash With Drivers" icon={Truck} to="/hand-over" cta="Hand over money"
            lines={d.drivers.holding}
            hint={d.drivers.missing.length > 0 ? 'Some money is recorded as missing' : 'Customer cash drivers have not handed in yet'}
          />
          <Tile
            label="Advances Not Paid Back" icon={HandCoins} to="/employees" cta="See advances"
            lines={d.advancesNotPaidBack}
          />
        </div>
      </Section>

      <Section title="Money going out" hint="Money the company owes other people.">
        <div className="grid grid-cols-1 gap-3 min-[560px]:grid-cols-2 xl:grid-cols-3">
          <Tile
            label="Money We Owe Merchants" icon={Store} to="/debts" cta="Pay a merchant"
            lines={d.merchantsOwed.totals}
            hint={d.merchantsOwed.count > 0 ? `${d.merchantsOwed.count} merchant${d.merchantsOwed.count === 1 ? '' : 's'}` : 'We owe no merchant'}
          />
          <Tile
            label="Money We Owe Drivers" icon={Coins} to="/hand-over" cta="Pay earnings"
            lines={d.drivers.weOwe} hint="Delivery earnings not paid yet"
          />
          <Tile
            label="Paid in Advance" icon={Wallet} to="/accounts" cta="See payment history"
            lines={d.customerCredit.totals}
            hint={d.customerCredit.count > 0 ? `${d.customerCredit.count} customer${d.customerCredit.count === 1 ? '' : 's'} paid more than they owed` : 'No customer has paid in advance'}
          />
        </div>
      </Section>

      <Section title="Cash available" hint="Cash in each cashbox right now.">
        {d.cash.length === 0 ? (
          <p className="text-[13px] text-[var(--color-text-muted)]">No cashbox set up yet.</p>
        ) : (
          <div className="grid grid-cols-1 gap-3 min-[560px]:grid-cols-2 xl:grid-cols-3">
            {d.cash.map((c) => (
              <Tile
                key={c.id} label={c.name.toUpperCase().includes(c.currency) ? c.name : `${c.name} (${c.currency})`} icon={Wallet} to="/cashboxes" cta="Open cash"
                lines={[{ code: c.currency, amount: c.balance }]}
              />
            ))}
          </div>
        )}
      </Section>

      <Section title="This month" hint="Shipping money received minus costs. Goods money belongs to merchants and is not income.">
        <div className="grid grid-cols-1 gap-3 min-[560px]:grid-cols-3">
          <Tile label="Money In (shipping)" icon={Banknote} to="/reports" cta="See report" lines={d.thisMonth.moneyIn} />
          <Tile label="Costs" icon={TrendingUp} to="/expenses" cta="See costs" lines={d.thisMonth.costs} />
          <Tile
            label="Profit" icon={TrendingUp} to="/reports" cta="See report" lines={d.thisMonth.profit}
            tone={profitTone(d.thisMonth.profit)}
            hint={d.thisMonth.profit.length === 0 ? 'No money in or costs yet this month' : undefined}
          />
        </div>
        {d.thisMonth.goodsMoneyReceived.length > 0 ? (
          <p className="text-[12.5px] text-[var(--color-text-muted)]">
            Goods money received this month (belongs to merchants, not income):{' '}
            {d.thisMonth.goodsMoneyReceived.map((l) => formatMoney(l.amount, l.code)).join(' · ')}
          </p>
        ) : null}
      </Section>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <ListCard title="Customers who owe the most" to="/debts" toLabel="See all" empty="No customer owes anything.">
          {d.customersOwe.top.map((c) => (
            <li key={c.id} className="flex items-center justify-between gap-3 px-4 py-2.5 text-[13px]">
              <div className="min-w-0">
                <Link to={`/customers/${c.id}`} className="block truncate font-semibold text-[var(--color-brand-link)] hover:underline">{c.name}</Link>
                <p className="flex flex-wrap items-center gap-1.5 text-[11.5px] text-[var(--color-text-muted)]">
                  {c.code}
                  {c.overLimit ? <StatusBadge label="Over limit" variant="danger" /> : null}
                  {c.status === 'ON_HOLD' ? <StatusBadge label="On Hold" variant="warning" /> : null}
                  {c.status === 'BLOCKED' ? <StatusBadge label="Blocked" variant="danger" /> : null}
                </p>
              </div>
              <p className="shrink-0 font-bold tabular-nums">{formatMoney(c.amount, c.currency)}</p>
            </li>
          ))}
        </ListCard>

        <ListCard title="Merchants we owe" to="/debts" toLabel="See all" empty="We owe no merchant.">
          {d.merchantsOwed.top.map((m) => (
            <li key={m.id} className="flex items-center justify-between gap-3 px-4 py-2.5 text-[13px]">
              <div className="min-w-0">
                <Link to={`/merchants/${m.id}`} className="block truncate font-semibold text-[var(--color-brand-link)] hover:underline">{m.name}</Link>
                <p className="text-[11.5px] text-[var(--color-text-muted)]">{m.code}</p>
              </div>
              <p className="shrink-0 font-bold tabular-nums">{formatMoney(m.amount, m.currency)}</p>
            </li>
          ))}
        </ListCard>

        <ListCard title="Drivers holding cash" to="/hand-over" toLabel="Hand over" empty="No driver is holding company cash.">
          {d.drivers.rows.map((r) => (
            <li key={r.id} className="flex items-center justify-between gap-3 px-4 py-2.5 text-[13px]">
              <div className="min-w-0">
                <p className="truncate font-semibold">{r.name}</p>
                <p className="text-[11.5px] text-[var(--color-text-muted)]">
                  {r.lastHandover ? `Last hand over ${formatDate(r.lastHandover)}` : 'Has not handed over yet'}
                  {Number.parseFloat(r.missing) > 0 ? ` · Missing ${formatMoney(r.missing, r.currency)}` : ''}
                </p>
              </div>
              <p className="shrink-0 font-bold tabular-nums">{formatMoney(r.holding, r.currency)}</p>
            </li>
          ))}
        </ListCard>
      </div>
    </div>
  )
}
