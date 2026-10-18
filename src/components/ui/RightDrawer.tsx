import { useEffect, useRef, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { X } from 'lucide-react'
import { cn } from '../../lib/cn'
import { useFocusTrap } from '../../lib/useFocusTrap'
import { useOverlayDismissGuard } from '../../lib/useOverlayDismissGuard'

interface RightDrawerProps {
  open: boolean
  onClose: () => void
  title: string
  subtitle?: string
  children: ReactNode
  footer?: ReactNode
  width?: 'default' | 'wide'
}

export function DrawerFooterActions({
  onCancel,
  submitFormId,
  submitLabel,
  pendingLabel = 'Saving…',
  pending,
  cancelLabel = 'Cancel',
}: {
  onCancel: () => void
  submitFormId: string
  submitLabel: string
  pendingLabel?: string
  pending?: boolean
  cancelLabel?: string
}) {
  return (
    <div className="flex w-full min-w-0 items-center gap-2">
      <button
        type="button"
        onClick={onCancel}
        disabled={pending}
        className="min-w-0 flex-1 rounded-[var(--radius-md)] border border-[var(--color-border)] px-4 py-2.5 text-[13px] font-semibold transition-colors duration-200 hover:bg-[var(--color-surface-muted)] disabled:opacity-50 sm:flex-none"
      >
        {cancelLabel}
      </button>
      <button
        type="submit"
        form={submitFormId}
        disabled={pending}
        className="min-w-0 flex-1 rounded-[var(--radius-md)] bg-[var(--color-action)] px-4 py-2.5 text-[13px] font-semibold text-[var(--color-text-inverse)] shadow-[var(--shadow-xs)] transition-[opacity,box-shadow] duration-200 hover:shadow-[var(--shadow-sm)] disabled:opacity-60 sm:flex-none sm:min-w-[7.5rem]"
      >
        {pending ? pendingLabel : submitLabel}
      </button>
    </div>
  )
}

export function RightDrawer({ open, onClose, title, subtitle, children, footer, width = 'default' }: RightDrawerProps) {
  const trapRef = useFocusTrap(open)
  const { onBackdropPointerDown, onBackdropClick } = useOverlayDismissGuard(open)

  useEffect(() => {
    if (!open) return
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => {
      document.body.style.overflow = prev
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [open, onClose])

  if (!open || typeof document === 'undefined') return null

  return createPortal(
    <div className="ui-drawer-root">
      <button
        type="button"
        className="ui-drawer-backdrop backdrop-enter bg-[rgba(7,13,31,0.45)] backdrop-blur-[3px]"
        aria-label="Close drawer"
        onPointerDown={onBackdropPointerDown}
        onClick={onBackdropClick(onClose)}
      />
      <div
        ref={trapRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="drawer-title"
        className={cn(
          'ui-drawer-panel drawer-panel-enter border-l border-[var(--color-border)] bg-[var(--color-surface)] shadow-[var(--shadow-drawer)]',
          width === 'wide' && 'is-wide',
        )}
      >
        <div className="flex shrink-0 items-start justify-between border-b border-[var(--color-border)] bg-[var(--color-surface-muted)]/40 px-4 py-3 sm:px-5 sm:py-4">
          <div className="min-w-0 pr-3">
            <h2 id="drawer-title" className="truncate text-[var(--type-section-title)] font-bold tracking-[-0.01em] text-[var(--color-text-primary)]">
              {title}
            </h2>
            {subtitle && (
              <p className="mt-1 truncate text-[13px] leading-[var(--leading-snug)] text-[var(--color-text-secondary)]">{subtitle}</p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="shrink-0 rounded-[var(--radius-md)] p-1.5 text-[var(--color-text-muted)] transition-[background-color,color] duration-[var(--motion-fast)] hover:bg-[var(--color-surface-muted)] hover:text-[var(--color-text-primary)]"
            aria-label="Close"
          >
            <X className="size-4" />
          </button>
        </div>
        <div className="ui-drawer-body scrollbar-thin px-4 py-4 sm:px-5">{children}</div>
        {footer && (
          <div className="shrink-0 border-t border-[var(--color-border)] bg-[var(--color-surface)] px-4 py-3 sm:px-5 sm:py-3.5">
            {footer}
          </div>
        )}
      </div>
    </div>,
    document.body,
  )
}

export function useClickOutside(onClose: () => void) {
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const handleClick = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        onClose()
      }
    }
    document.addEventListener('mousedown', handleClick)
    return () => document.removeEventListener('mousedown', handleClick)
  }, [onClose])

  return ref
}
