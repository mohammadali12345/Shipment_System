import { cn } from '../../lib/cn'

type MoneySize = 'sm' | 'md' | 'lg' | 'xl'

const sizeClass: Record<MoneySize, string> = {
  sm: 'text-[12px]',
  md: 'text-[13px]',
  lg: 'text-[18px] tracking-[-0.02em]',
  xl: 'text-[length:var(--type-kpi)] leading-none tracking-[-0.03em]',
}

interface MoneyProps {
  /** Pre-formatted amount string (never re-computed here). */
  value: string
  currency?: string
  size?: MoneySize
  /** Colour by polarity. `auto` reads a leading minus sign. */
  polarity?: 'auto' | 'positive' | 'negative' | 'none'
  className?: string
}

/**
 * Renders an amount with a separate currency chip so value and currency are
 * unambiguous. Currencies are never merged or converted — the caller supplies
 * an already-formatted string.
 */
export function Money({
  value,
  currency,
  size = 'md',
  polarity = 'none',
  className,
}: MoneyProps) {
  const resolved =
    polarity === 'auto' ? (value.trim().startsWith('-') ? 'negative' : 'positive') : polarity

  return (
    <span className={cn('inline-flex items-baseline gap-1.5 whitespace-nowrap', className)}>
      <span
        className={cn(
          'font-bold tabular-nums',
          sizeClass[size],
          resolved === 'positive' && 'amount-positive',
          resolved === 'negative' && 'amount-negative',
          resolved === 'none' && 'text-[var(--color-text-primary)]',
        )}
      >
        {value}
      </span>
      {currency && <span className="currency-chip">{currency}</span>}
    </span>
  )
}
