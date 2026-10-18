import type { HTMLAttributes, ReactNode } from 'react'
import type { LucideIcon } from 'lucide-react'
import { cn } from '../../lib/cn'
import { cardAccentVars, type AccentFamily } from '../../lib/accents'
import { IconChip } from './IconChip'

export type CardVariant =
  | 'standard'
  | 'metric'
  | 'interactive'
  | 'highlighted'
  | 'financial'
  | 'operational'
  | 'warning'
  | 'inset'

interface CardProps extends HTMLAttributes<HTMLDivElement> {
  variant?: CardVariant
  accent?: AccentFamily
  /** Draws the leading accent rail. */
  accentEdge?: boolean
  selected?: boolean
  children: ReactNode
}

const variantClass: Record<CardVariant, string> = {
  standard: 'ui-card min-w-0',
  metric: 'ui-card ui-card-metric',
  interactive: 'ui-card ui-card-interactive',
  highlighted: 'ui-card-dark',
  financial: 'ui-card ui-card-metric',
  operational: 'ui-card ui-card-metric',
  warning: 'ui-card ui-card-metric',
  inset: 'ui-inset',
}

const variantAccent: Partial<Record<CardVariant, AccentFamily>> = {
  financial: 'finance',
  operational: 'ops',
  warning: 'warning',
}

export function Card({
  variant = 'standard',
  accent,
  accentEdge = false,
  selected = false,
  className,
  children,
  style,
  ...rest
}: CardProps) {
  const family = accent ?? variantAccent[variant] ?? 'ops'
  return (
    <div
      className={cn(
        variantClass[variant],
        accentEdge && 'ui-card-accent',
        selected && 'ui-card-selected',
        className,
      )}
      style={{ ...cardAccentVars(family), ...style }}
      {...rest}
    >
      {children}
    </div>
  )
}

interface CardHeaderProps {
  title: ReactNode
  subtitle?: ReactNode
  icon?: LucideIcon
  accent?: AccentFamily
  action?: ReactNode
  className?: string
  /** Renders the header on a tinted strip separated from the body. */
  bordered?: boolean
}

export function CardHeader({
  title,
  subtitle,
  icon,
  accent = 'ops',
  action,
  className,
  bordered = false,
}: CardHeaderProps) {
  return (
    <div
      className={cn(
        bordered
          ? 'panel-head'
          : 'mb-4 flex flex-wrap items-start justify-between gap-3',
        className,
      )}
    >
      <div className="flex min-w-0 items-center gap-3">
        {icon && <IconChip icon={icon} family={accent} size="md" motion="none" />}
        <div className="min-w-0">
          <h2 className="section-title truncate">{title}</h2>
          {subtitle && (
            <p className="mt-0.5 text-[12px] leading-[var(--leading-snug)] text-[var(--color-text-muted)]">
              {subtitle}
            </p>
          )}
        </div>
      </div>
      {action && <div className="flex shrink-0 items-center gap-2">{action}</div>}
    </div>
  )
}

/** Eyebrow label that groups several cards under a domain heading. */
export function SectionHeading({
  label,
  accent = 'ops',
  action,
  className,
}: {
  label: string
  accent?: AccentFamily
  action?: ReactNode
  className?: string
}) {
  return (
    <div className={cn('mb-3 flex items-center justify-between gap-3', className)}>
      <span className="section-eyebrow" style={cardAccentVars(accent)}>
        {label}
      </span>
      {action}
    </div>
  )
}
