import type { ButtonHTMLAttributes, ReactNode } from 'react'
import { Loader2 } from 'lucide-react'
import { cn } from '../../lib/cn'
import { Tooltip } from './Tooltip'

type ButtonVariant = 'primary' | 'secondary' | 'tertiary' | 'danger' | 'ghost'
type ButtonSize = 'sm' | 'md' | 'lg'

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant
  size?: ButtonSize
  loading?: boolean
  icon?: ReactNode
}

const variantClasses: Record<ButtonVariant, string> = {
  /* Navy gradient surface with an inner top highlight for physical depth */
  primary: cn(
    'border-[var(--action-border)] text-[var(--color-on-action)]',
    'bg-[linear-gradient(180deg,var(--action-from)_0%,var(--action-to)_100%)]',
    'shadow-[inset_0_1px_0_rgba(255,255,255,0.1),var(--shadow-sm)]',
    'hover:bg-[linear-gradient(180deg,var(--action-hover-from)_0%,var(--action-hover-to)_100%)]',
    'hover:shadow-[inset_0_1px_0_rgba(255,255,255,0.14),0_8px_18px_-8px_rgba(13,22,40,0.5)]',
    'hover:-translate-y-px active:translate-y-0 active:scale-[0.985]',
  ),
  secondary: cn(
    'bg-[var(--color-surface)] text-[var(--color-text-secondary)] border-[var(--color-border)]',
    'shadow-[var(--shadow-xs)]',
    'hover:bg-[var(--color-surface-hover)] hover:border-[var(--color-border-strong)]',
    'hover:text-[var(--color-text-primary)] hover:shadow-[var(--shadow-sm)] hover:-translate-y-px',
    'active:translate-y-0 active:scale-[0.99]',
  ),
  tertiary: cn(
    'bg-transparent text-[var(--color-brand-link)] border-transparent',
    'hover:bg-[var(--color-info-bg)] hover:border-[var(--color-info-border)] active:scale-[0.99]',
  ),
  danger: cn(
    'text-[var(--color-on-danger)] border-[var(--color-danger-hover)]',
    'bg-[linear-gradient(180deg,var(--color-danger)_0%,var(--color-danger-hover)_100%)]',
    'shadow-[inset_0_1px_0_rgba(255,255,255,0.16),var(--shadow-sm)]',
    'hover:shadow-[inset_0_1px_0_rgba(255,255,255,0.2),0_8px_18px_-8px_rgba(217,45,32,0.5)]',
    'hover:-translate-y-px active:translate-y-0 active:scale-[0.985]',
  ),
  ghost: cn(
    'bg-transparent text-[var(--color-text-secondary)] border-transparent',
    'hover:bg-[var(--color-surface-muted)] hover:text-[var(--color-text-primary)] active:scale-[0.99]',
  ),
}

const sizeClasses: Record<ButtonSize, string> = {
  sm: 'h-[var(--control-height-sm)] px-3 text-[12px] gap-1.5 rounded-[var(--radius-sm)]',
  md: 'h-[var(--control-height)] px-4 text-[13px] gap-2 rounded-[var(--radius-md)]',
  lg: 'h-[var(--control-height-lg)] px-5 text-[14px] gap-2 rounded-[var(--radius-md)]',
}

export function Button({
  variant = 'primary',
  size = 'md',
  loading = false,
  icon,
  className,
  children,
  disabled,
  type = 'button',
  ...props
}: ButtonProps) {
  return (
    <button
      type={type}
      disabled={disabled || loading}
      className={cn(
        'group/btn inline-flex items-center justify-center border font-semibold whitespace-nowrap',
        'transition-[background,border-color,color,transform,opacity,box-shadow] duration-[var(--motion-fast)] ease-[var(--ease-hover)]',
        'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-brand-primary)]',
        'disabled:cursor-not-allowed disabled:opacity-50 disabled:shadow-none',
        'disabled:hover:translate-y-0 disabled:active:scale-100',
        variantClasses[variant],
        sizeClasses[size],
        className,
      )}
      {...props}
    >
      {loading ? (
        <Loader2 className="size-4 shrink-0 animate-spin" aria-hidden />
      ) : (
        icon && (
          <span className="inline-flex shrink-0 transition-transform duration-[var(--motion-fast)] ease-[var(--ease-spring)] group-hover/btn:-translate-y-px motion-reduce:transform-none">
            {icon}
          </span>
        )
      )}
      {children}
    </button>
  )
}

interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  label: string
  children: ReactNode
  /** Visual container treatment. */
  tone?: 'plain' | 'bordered' | 'danger'
  /** Icon microinteraction on hover. */
  motion?: 'scale' | 'rotate' | 'none'
  /** Show the accessible label as a tooltip (default true). */
  tooltip?: boolean
}

const toneClasses: Record<NonNullable<IconButtonProps['tone']>, string> = {
  plain: cn(
    'text-[var(--color-text-muted)] border-transparent',
    'hover:bg-[var(--color-surface-muted)] hover:text-[var(--color-text-primary)]',
  ),
  bordered: cn(
    'text-[var(--color-text-secondary)] border-[var(--color-border)] bg-[var(--color-surface)]',
    'shadow-[var(--shadow-xs)] hover:border-[var(--color-border-strong)]',
    'hover:bg-[var(--color-surface-hover)] hover:text-[var(--color-text-primary)] hover:shadow-[var(--shadow-sm)]',
  ),
  danger: cn(
    'text-[var(--color-text-muted)] border-transparent',
    'hover:bg-[var(--color-danger-bg)] hover:text-[var(--color-danger-text)]',
  ),
}

export function IconButton({
  className,
  children,
  label,
  tone = 'plain',
  motion = 'scale',
  tooltip = true,
  ...props
}: IconButtonProps) {
  const button = (
    <button
      type="button"
      aria-label={label}
      className={cn(
        'group/icon inline-flex size-[var(--control-height-sm)] items-center justify-center rounded-[var(--radius-md)] border',
        'transition-[background-color,border-color,color,transform,box-shadow] duration-[var(--motion-fast)] ease-[var(--ease-hover)]',
        'active:scale-[0.94]',
        'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-brand-primary)]',
        'disabled:cursor-not-allowed disabled:opacity-50',
        toneClasses[tone],
        className,
      )}
      {...props}
    >
      <span
        className={cn(
          'inline-flex transition-transform duration-[var(--motion-base)] ease-[var(--ease-spring)] motion-reduce:transform-none',
          motion === 'scale' && 'group-hover/icon:scale-110',
          motion === 'rotate' && 'group-hover/icon:rotate-[18deg]',
        )}
      >
        {children}
      </span>
    </button>
  )

  if (!tooltip || props.disabled) return button
  // The wrapper mirrors layout/visibility classes so callers can still control
  // where (and whether) the control appears.
  return (
    <Tooltip label={label} className={className}>
      {button}
    </Tooltip>
  )
}
