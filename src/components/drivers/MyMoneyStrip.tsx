import { HandCoins, TriangleAlert, Wallet } from 'lucide-react'
import { useMyDriverMoney } from '../../hooks/queries/useDriverMoney'
import { formatMoney, isPositiveDecimal } from '../../lib/formatters'

/** The driver's own money, in plain words. Shown at the top of the driver's delivery screen. */
export function MyMoneyStrip() {
  const { data, isLoading, isError } = useMyDriverMoney()
  if (isLoading || isError || !data) return null
  const code = data.currency?.code ?? 'USD'
  const holding = isPositiveDecimal(data.cashHeld)

  return (
    <section aria-label="My money" className="flex flex-col gap-3">
      <div
        className={`rounded-[var(--radius-lg)] border p-4 ${
          holding
            ? 'border-[var(--color-warning-border)] bg-[var(--color-warning-bg)]'
            : 'border-[var(--color-border)] bg-[var(--color-surface)]'
        }`}
      >
        <p className="flex items-center gap-2 text-[12px] font-semibold uppercase tracking-wide text-[var(--color-text-muted)]">
          <Wallet className="size-4" aria-hidden /> Cash I am holding
        </p>
        <p className="mt-1 text-[1.75rem] leading-none font-bold tabular-nums text-[var(--color-text-primary)]">
          {formatMoney(data.cashHeld, code)}
        </p>
        <p className="mt-1 text-[13px] text-[var(--color-text-secondary)]">
          {holding ? 'Hand this money to the office.' : 'You are not holding any company cash.'}
        </p>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div className="rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-surface)] p-3">
          <p className="flex items-center gap-1.5 text-[12px] text-[var(--color-text-muted)]">
            <HandCoins className="size-3.5" aria-hidden /> My earnings (not paid yet)
          </p>
          <p className="mt-0.5 text-[15px] font-bold tabular-nums text-[var(--color-success-text)]">
            {formatMoney(data.earningsOwed, code)}
          </p>
        </div>
        <div className="rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-surface)] p-3">
          <p className="text-[12px] text-[var(--color-text-muted)]">Advances I owe</p>
          <p className="mt-0.5 text-[15px] font-bold tabular-nums text-[var(--color-text-primary)]">
            {formatMoney(data.advanceOutstanding, code)}
          </p>
        </div>
      </div>

      {isPositiveDecimal(data.shortage) ? (
        <p className="flex items-start gap-2 rounded-[var(--radius-md)] border border-[var(--color-danger-border)] bg-[var(--color-danger-bg)] px-3 py-2 text-[13px] text-[var(--color-danger-text)]">
          <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
          Money recorded as missing: {formatMoney(data.shortage, code)}. Please speak to the office.
        </p>
      ) : null}

      <p className="text-[12px] text-[var(--color-text-muted)]">
        Your cash, earnings and advances are kept apart. The office will tell you if anything is kept back from a hand over.
      </p>
    </section>
  )
}
