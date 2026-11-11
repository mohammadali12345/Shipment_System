import { cloneElement, isValidElement, useId, type ReactElement, type ReactNode } from 'react'
import { CircleAlert } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { cn } from '../../lib/cn'
import { chipVars, type AccentFamily } from '../../lib/accents'

interface FormFieldProps {
  label: string
  required?: boolean
  error?: string
  hint?: string
  children: ReactNode
  className?: string
}

export function FormField({ label, required, error, hint, children, className }: FormFieldProps) {
  const autoId = useId()
  const controlId = isValidElement(children)
    ? ((children as ReactElement<{ id?: string }>).props.id ?? autoId)
    : autoId
  const control = isValidElement(children)
    ? cloneElement(children as ReactElement<{ id?: string }>, { id: controlId })
    : children

  return (
    <div className={cn('flex min-w-0 w-full max-w-full flex-col gap-1.5', className)}>
      <label
        htmlFor={isValidElement(children) ? controlId : undefined}
        className="text-[length:var(--type-label)] font-semibold tracking-[0.01em] text-[var(--color-text-secondary)]"
      >
        {label}
        {required && <span className="text-[var(--color-danger)]"> *</span>}
      </label>
      {control}
      {error ? (
        <p className="field-error-in flex items-center gap-1 text-[11px] font-medium text-[var(--color-danger)]">
          <CircleAlert className="size-3 shrink-0" strokeWidth={2.5} aria-hidden />
          {error}
        </p>
      ) : (
        hint && <p className="text-[11px] text-[var(--color-text-faint)]">{hint}</p>
      )}
    </div>
  )
}

/**
 * Groups related fields onto their own surface so long forms read as sections
 * instead of an endless vertical stack of inputs.
 */
export function FormSection({
  title,
  description,
  icon: Icon,
  accent = 'ops',
  children,
  className,
}: {
  title: string
  description?: string
  icon?: LucideIcon
  accent?: AccentFamily
  children: ReactNode
  className?: string
}) {
  return (
    <section className={cn('ui-inset p-4', className)}>
      <div className="mb-3.5 flex items-center gap-2.5">
        {Icon && (
          <span className="icon-chip icon-chip-sm" style={chipVars(accent)} aria-hidden>
            <Icon className="size-3.5" strokeWidth={2.25} />
          </span>
        )}
        <div className="min-w-0">
          <h3 className="text-[12.5px] font-bold tracking-[-0.005em] text-[var(--color-text-primary)]">
            {title}
          </h3>
          {description && (
            <p className="text-[11px] text-[var(--color-text-muted)]">{description}</p>
          )}
        </div>
      </div>
      <div className="flex flex-col gap-3.5">{children}</div>
    </section>
  )
}

/* Shared control styling — recessed surface, hover border, animated focus ring */
const controlBase = cn(
  'box-border w-full min-w-0 max-w-full rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-surface)]',
  'text-[13px] text-[var(--color-text-primary)] placeholder:text-[var(--color-text-faint)]',
  'shadow-[var(--shadow-inset)]',
  'transition-[border-color,box-shadow,background-color] duration-[var(--motion-base)] ease-[var(--ease-out)]',
  'hover:border-[var(--color-border-strong)] hover:bg-[var(--color-surface-hover)]',
  'focus:border-[var(--color-brand-primary)] focus:bg-[var(--color-surface)] focus:outline-none',
  'focus:shadow-[var(--shadow-focus)]',
  'disabled:cursor-not-allowed disabled:bg-[var(--color-surface-muted)] disabled:opacity-70',
)

export const inputClassName = cn(controlBase, 'h-[var(--control-height)] px-3')

export const textareaClassName = cn(controlBase, 'px-3 py-2.5')

export const selectClassName = cn(controlBase, 'h-[var(--control-height)] px-3 pr-8')
