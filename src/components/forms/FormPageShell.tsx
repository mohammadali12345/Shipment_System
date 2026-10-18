import type { ReactNode } from 'react'
import { cn } from '../../lib/cn'

export function FormPageShell({
  title,
  subtitle,
  children,
  footer,
  className,
}: {
  title: string
  subtitle?: string
  children: ReactNode
  footer?: ReactNode
  className?: string
}) {
  return (
    <div className={cn('page-container flex justify-center pb-10', className)}>
      <div className="flex w-full max-w-[720px] flex-col gap-5">
        <header>
          <h1 className="text-[22px] font-bold tracking-[var(--type-tracking-tight)] text-[var(--color-text-primary)]">
            {title}
          </h1>
          {subtitle ? (
            <p className="mt-1 text-[14px] leading-relaxed text-[var(--color-text-secondary)]">{subtitle}</p>
          ) : null}
        </header>
        <div className="rounded-[var(--radius-lg)] border border-[var(--color-border)] bg-[var(--color-surface)] p-5 shadow-[var(--shadow-card)] sm:p-6">
          {children}
        </div>
        {footer ? <div className="sticky bottom-0 z-10 -mx-1 px-1 pt-1">{footer}</div> : null}
      </div>
    </div>
  )
}

export function FormSection({
  title,
  description,
  children,
}: {
  title: string
  description?: string
  children: ReactNode
}) {
  return (
    <section className="flex min-w-0 w-full max-w-full flex-col gap-4 border-b border-[var(--color-border-soft)] pb-6 last:border-0 last:pb-0">
      <div>
        <h2 className="text-[14px] font-bold uppercase tracking-[0.06em] text-[var(--color-text-muted)]">{title}</h2>
        {description ? (
          <p className="mt-1 text-[12px] text-[var(--color-text-secondary)]">{description}</p>
        ) : null}
      </div>
      <div className="flex min-w-0 w-full max-w-full flex-col gap-4">{children}</div>
    </section>
  )
}
