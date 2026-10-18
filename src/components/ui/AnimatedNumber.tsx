import { useCountUp } from '../../hooks/useCountUp'

/**
 * Shows a whole number that counts up when it changes.
 * Money is never animated through floating point: use <AnimatedMoney /> which ends on the exact text.
 */
export function AnimatedNumber({ value, className }: { value: number; className?: string }) {
  const shown = useCountUp(value)
  return <span className={className}>{Math.round(shown).toLocaleString('en-US')}</span>
}

/**
 * Counts up to a money amount. While moving it shows rounded steps; when it stops it shows the
 * exact formatted text it was given, so the figure on screen is never a rounding of a rounding.
 */
export function AnimatedMoney({
  amount,
  format,
  className,
}: {
  amount: string
  /** Turns an exact amount string into the text to show, for example `formatMoney(amount, 'USD')`. */
  format: (exact: string) => string
  className?: string
}) {
  const target = Number.parseFloat(amount) || 0
  const shown = useCountUp(target)
  const settled = Math.abs(shown - target) < 0.005
  return <span className={className}>{settled ? format(amount) : format(shown.toFixed(2))}</span>
}
