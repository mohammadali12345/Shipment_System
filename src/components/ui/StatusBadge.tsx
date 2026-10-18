import type { LucideIcon } from 'lucide-react'
import {
  BookCheck,
  CircleAlert,
  CircleCheck,
  CircleDot,
  CircleSlash,
  CircleX,
  ClipboardList,
  Clock,
  CloudUpload,
  FileText,
  Lock,
  MapPin,
  PackageCheck,
  PackageOpen,
  Truck,
  TriangleAlert,
  UserCheck,
  Wallet,
} from 'lucide-react'
import { cn } from '../../lib/cn'

export type StatusBadgeVariant =
  | 'neutral'
  | 'info'
  | 'success'
  | 'warning'
  | 'partial'
  | 'danger'

const variantStyles: Record<
  StatusBadgeVariant,
  { bg: string; text: string; border: string; dot: string }
> = {
  neutral: {
    bg: 'bg-[var(--color-neutral-bg)]',
    text: 'text-[var(--color-neutral-text)]',
    border: 'border-[var(--color-neutral-border)]',
    dot: 'bg-[var(--color-neutral-dot)]',
  },
  info: {
    bg: 'bg-[var(--color-info-bg)]',
    text: 'text-[var(--color-info-text)]',
    border: 'border-[var(--color-info-border)]',
    dot: 'bg-[var(--color-info-dot)]',
  },
  success: {
    bg: 'bg-[var(--color-success-bg)]',
    text: 'text-[var(--color-success-text)]',
    border: 'border-[var(--color-success-border)]',
    dot: 'bg-[var(--color-success-dot)]',
  },
  warning: {
    bg: 'bg-[var(--color-warning-bg)]',
    text: 'text-[var(--color-warning-text)]',
    border: 'border-[var(--color-warning-border)]',
    dot: 'bg-[var(--color-warning-dot)]',
  },
  partial: {
    bg: 'bg-[var(--color-partial-bg)]',
    text: 'text-[var(--color-partial-text)]',
    border: 'border-[var(--color-partial-border)]',
    dot: 'bg-[var(--color-partial-dot)]',
  },
  danger: {
    bg: 'bg-[var(--color-danger-bg)]',
    text: 'text-[var(--color-danger-text)]',
    border: 'border-[var(--color-danger-border)]',
    dot: 'bg-[var(--color-danger-dot)]',
  },
}

/**
 * State icons keyed by the human label already produced by the status maps, so
 * every existing call site gains an icon without changing its data.
 */
const labelIcons: Record<string, LucideIcon> = {
  Active: CircleCheck,
  Inactive: CircleSlash,
  Unavailable: CircleSlash,
  'Off Duty': Clock,
  Outstanding: CircleAlert,

  Draft: FileText,
  Archived: CircleSlash,
  Received: PackageCheck,
  'Waiting for Shipment': Clock,
  'Waiting for Load': Clock,
  'Waiting for Delivery': Clock,
  'Shipment Created': PackageOpen,
  'Assigned to Load': PackageOpen,

  Preparing: ClipboardList,
  Loading: PackageOpen,
  'On the Way': Truck,
  Arrived: MapPin,
  Closed: Lock,

  Ready: CircleDot,
  Assigned: UserCheck,
  'Out for Delivery': Truck,
  Delivered: CircleCheck,
  Failed: CircleX,

  Paid: Wallet,
  Partial: Wallet,
  Unpaid: CircleAlert,

  Posted: BookCheck,

  'Pending Sync': CloudUpload,
  Conflict: TriangleAlert,
}

interface StatusBadgeProps {
  label: string
  variant: StatusBadgeVariant
  className?: string
  /** Fallback indicator dot when no state icon is available (default true). */
  showDot?: boolean
  /** Override the inferred state icon. Pass `null` to force the dot. */
  icon?: LucideIcon | null
  /** Plays a short morph when the status value changes. */
  animateChange?: boolean
}

export function StatusBadge({
  label,
  variant,
  className,
  showDot = true,
  icon,
  animateChange = false,
}: StatusBadgeProps) {
  const styles = variantStyles[variant]
  const Icon = icon === null ? null : (icon ?? labelIcons[label] ?? null)

  return (
    <span
      key={animateChange ? label : undefined}
      className={cn(
        'status-capsule',
        styles.bg,
        styles.text,
        styles.border,
        animateChange && 'status-morph',
        className,
      )}
    >
      {Icon ? (
        <Icon className="size-3 shrink-0 opacity-90" strokeWidth={2.5} aria-hidden />
      ) : (
        showDot && <span className={cn('status-dot', styles.dot)} aria-hidden />
      )}
      {label}
    </span>
  )
}
