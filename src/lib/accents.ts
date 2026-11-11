import type { CSSProperties } from 'react'

/**
 * Accent families. Colour communicates domain meaning, not decoration.
 *
 * ops        → customers, receiving, shipments
 * transport  → air / sea loads, arrival
 * delivery   → drivers, deliveries, collections handoff
 * finance    → accounts, ledger, expenses, settlements, profit
 * system     → sync, settings, meta
 */
export type AccentFamily =
  | 'ops'
  | 'transport'
  | 'delivery'
  | 'finance'
  | 'system'
  | 'success'
  | 'warning'
  | 'danger'
  | 'neutral'

interface AccentTokens {
  fg: string
  bg: string
  bgStrong: string
  border: string
  solid: string
  glow: string
}

const families: Record<AccentFamily, AccentTokens> = {
  ops: {
    fg: 'var(--accent-ops-fg)',
    bg: 'var(--accent-ops-bg)',
    bgStrong: 'var(--accent-ops-bg-strong)',
    border: 'var(--accent-ops-border)',
    solid: 'var(--accent-ops-solid)',
    glow: 'var(--accent-ops-glow)',
  },
  transport: {
    fg: 'var(--accent-transport-fg)',
    bg: 'var(--accent-transport-bg)',
    bgStrong: 'var(--accent-transport-bg-strong)',
    border: 'var(--accent-transport-border)',
    solid: 'var(--accent-transport-solid)',
    glow: 'var(--accent-transport-glow)',
  },
  delivery: {
    fg: 'var(--accent-delivery-fg)',
    bg: 'var(--accent-delivery-bg)',
    bgStrong: 'var(--accent-delivery-bg-strong)',
    border: 'var(--accent-delivery-border)',
    solid: 'var(--accent-delivery-solid)',
    glow: 'var(--accent-delivery-glow)',
  },
  finance: {
    fg: 'var(--accent-finance-fg)',
    bg: 'var(--accent-finance-bg)',
    bgStrong: 'var(--accent-finance-bg-strong)',
    border: 'var(--accent-finance-border)',
    solid: 'var(--accent-finance-solid)',
    glow: 'var(--accent-finance-glow)',
  },
  system: {
    fg: 'var(--accent-system-fg)',
    bg: 'var(--accent-system-bg)',
    bgStrong: 'var(--accent-system-bg-strong)',
    border: 'var(--accent-system-border)',
    solid: 'var(--accent-system-solid)',
    glow: 'var(--accent-system-glow)',
  },
  success: {
    fg: 'var(--color-success-text)',
    bg: 'var(--color-success-bg)',
    bgStrong: 'var(--color-success-bg-strong)',
    border: 'var(--color-success-border)',
    solid: 'var(--color-success)',
    glow: 'rgba(5, 150, 105, 0.18)',
  },
  warning: {
    fg: 'var(--color-warning-text)',
    bg: 'var(--color-warning-bg)',
    bgStrong: 'var(--color-warning-bg-strong)',
    border: 'var(--color-warning-border)',
    solid: 'var(--color-warning-dot)',
    glow: 'rgba(245, 158, 11, 0.2)',
  },
  danger: {
    fg: 'var(--color-danger-text)',
    bg: 'var(--color-danger-bg)',
    bgStrong: 'var(--color-danger-bg-strong)',
    border: 'var(--color-danger-border)',
    solid: 'var(--color-danger)',
    glow: 'rgba(217, 45, 32, 0.2)',
  },
  neutral: {
    fg: 'var(--color-neutral-text)',
    bg: 'var(--color-neutral-bg)',
    bgStrong: 'var(--color-surface-sunken)',
    border: 'var(--color-neutral-border)',
    solid: 'var(--color-neutral-dot)',
    glow: 'rgba(100, 116, 139, 0.16)',
  },
}

export function accentTokens(family: AccentFamily): AccentTokens {
  return families[family] ?? families.neutral
}

/** CSS custom properties consumed by `.icon-chip`. */
export function chipVars(family: AccentFamily, strong = false): CSSProperties {
  const a = accentTokens(family)
  return {
    '--chip-fg': a.fg,
    '--chip-bg': strong ? a.bgStrong : a.bg,
    '--chip-border': a.border,
    '--chip-solid': a.solid,
    '--chip-glow': a.glow,
    '--chip-grad': accentGradient(family),
  } as CSSProperties
}

/** Two-tone gradient for solid icon tiles and highlight fills. */
export function accentGradient(family: AccentFamily): string {
  if (family === 'ops' || family === 'transport' || family === 'delivery' || family === 'finance' || family === 'system') {
    return `var(--accent-${family}-grad)`
  }
  if (family === 'warning') return 'var(--accent-warning-grad)'
  if (family === 'success') return 'var(--accent-finance-grad)'
  return `linear-gradient(135deg, ${accentTokens(family).solid}, ${accentTokens(family).solid})`
}

/** CSS custom properties consumed by `.ui-card-accent` / `.ui-card-metric`. */
export function cardAccentVars(family: AccentFamily): CSSProperties {
  const a = accentTokens(family)
  return {
    '--card-accent': a.solid,
    '--metric-accent-glow': a.glow,
    '--row-accent': a.solid,
    '--section-accent': a.solid,
    '--lifecycle-accent': a.solid,
  } as CSSProperties
}

/** Accent family for a given route, so page visuals stay domain-consistent. */
export function accentForPath(pathname: string): AccentFamily {
  if (pathname.startsWith('/customers')) return 'ops'
  if (pathname.startsWith('/turkey-receiving')) return 'ops'
  if (pathname.startsWith('/shipments')) return 'ops'
  if (pathname.startsWith('/merchants')) return 'ops'
  if (pathname.startsWith('/loads')) return 'transport'
  if (pathname.startsWith('/lebanon-arrival')) return 'transport'
  if (pathname.startsWith('/drivers')) return 'delivery'
  if (pathname.startsWith('/deliveries')) return 'delivery'
  if (pathname.startsWith('/hand-over')) return 'delivery'
  if (pathname.startsWith('/money')) return 'finance'
  if (pathname.startsWith('/debts')) return 'finance'
  if (pathname.startsWith('/cashboxes')) return 'finance'
  if (pathname.startsWith('/accounts')) return 'finance'
  if (pathname.startsWith('/expenses')) return 'finance'
  if (pathname.startsWith('/settlements')) return 'finance'
  if (pathname.startsWith('/employees')) return 'finance'
  if (pathname.startsWith('/reports')) return 'finance'
  if (pathname.startsWith('/settings')) return 'system'
  if (pathname.startsWith('/system-flow')) return 'transport'
  return 'ops'
}
