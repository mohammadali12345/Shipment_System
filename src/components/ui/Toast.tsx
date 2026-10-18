import { Check, Info, TriangleAlert, X } from 'lucide-react'
import type { CSSProperties } from 'react'
import type { LucideIcon } from 'lucide-react'
import { useApp, type ToastVariant } from '../../app/providers/AppProvider'
import { cn } from '../../lib/cn'

const variantStyles: Record<ToastVariant, string> = {
  success: 'border-[var(--color-success-border)] bg-[var(--color-success-bg)] text-[var(--color-success-text)]',
  error: 'border-[var(--color-danger-border)] bg-[var(--color-danger-bg)] text-[var(--color-danger-text)]',
  info: 'border-[var(--color-info-border)] bg-[var(--color-info-bg)] text-[var(--color-info-text)]',
}

const variantIcon: Record<ToastVariant, LucideIcon> = {
  success: Check,
  error: TriangleAlert,
  info: Info,
}

const variantIconStyles: Record<ToastVariant, string> = {
  success: 'bg-[var(--color-success-bg-strong)] text-[var(--color-success-text)]',
  error: 'bg-[var(--color-danger-bg-strong)] text-[var(--color-danger-text)]',
  info: 'bg-[var(--color-info-bg-strong)] text-[var(--color-info-text)]',
}

export function ToastContainer() {
  const { toasts, dismissToast } = useApp()

  if (toasts.length === 0) return null

  return (
    <div
      className={cn(
        'pointer-events-none fixed z-[100] flex w-full flex-col gap-2 p-4',
        'top-4 left-1/2 max-w-md -translate-x-1/2 sm:top-6 sm:right-6 sm:left-auto sm:translate-x-0',
      )}
      aria-live="polite"
    >
      {toasts.map((toast) => {
        const Icon = variantIcon[toast.variant]
        return (
        <div
          key={toast.id}
          role="status"
          className={cn(
            'toast-enter pointer-events-auto relative flex overflow-hidden items-start justify-between gap-3 rounded-[var(--radius-lg)] border px-3.5 py-3 text-[13px] font-medium shadow-[var(--shadow-lg)]',
            variantStyles[toast.variant],
          )}
        >
          <span
            className={cn(
              'feedback-success mt-px flex size-[22px] shrink-0 items-center justify-center rounded-[var(--radius-sm)]',
              variantIconStyles[toast.variant],
            )}
            aria-hidden
          >
            <Icon className="size-3.5" strokeWidth={3} />
          </span>
          <div className="flex min-w-0 flex-1 flex-col gap-2">
            <span>{toast.message}</span>
            {toast.actions && toast.actions.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {toast.actions.map((action) => (
                  <button
                    key={action.label}
                    type="button"
                    onClick={() => {
                      action.onClick()
                      dismissToast(toast.id)
                    }}
                    className="text-[12px] font-semibold underline underline-offset-2 transition-opacity hover:opacity-80"
                  >
                    {action.label}
                  </button>
                ))}
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={() => dismissToast(toast.id)}
            className="shrink-0 rounded-[var(--radius-sm)] p-0.5 opacity-70 transition-opacity hover:opacity-100"
            aria-label="Dismiss notification"
          >
            <X className="size-4" />
          </button>
          <span
            className="toast-timer absolute inset-x-0 bottom-0 h-0.5 bg-current opacity-30"
            style={{ '--toast-life': toast.actions?.length ? '8000ms' : '4000ms' } as CSSProperties}
            aria-hidden
          />
        </div>
        )
      })}
    </div>
  )
}
