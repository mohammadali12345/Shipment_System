import { cn } from '../../lib/cn'

export function DocumentCode({
  code,
  className,
  size = 'md',
}: {
  code: string
  className?: string
  size?: 'sm' | 'md' | 'lg'
}) {
  const sizes = {
    sm: 'text-[12px] px-1.5 py-0.5',
    md: 'text-[13px] px-2 py-0.5',
    lg: 'text-[15px] px-2.5 py-1',
  }
  return (
    <span
      className={cn(
        'inline-flex items-center rounded-[var(--radius-xs)] bg-[var(--color-surface-muted)] font-bold tabular-nums tracking-[0.04em] text-[var(--color-text-primary)] ring-1 ring-[var(--color-border)] ring-inset',
        sizes[size],
        className,
      )}
    >
      {code}
    </span>
  )
}
