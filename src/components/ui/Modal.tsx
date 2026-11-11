import { useEffect, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { X } from 'lucide-react'
import { cn } from '../../lib/cn'
import { useFocusTrap } from '../../lib/useFocusTrap'
import { useOverlayDismissGuard } from '../../lib/useOverlayDismissGuard'

interface ModalProps {
  open: boolean
  onClose: () => void
  title: string
  description?: string
  children: ReactNode
  footer?: ReactNode
  className?: string
  mobileSheet?: boolean
}

export function Modal({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  className,
  mobileSheet = false,
}: ModalProps) {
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
    <div className={cn('ui-modal-root', mobileSheet && 'is-sheet')}>
      <button
        type="button"
        className="ui-modal-backdrop backdrop-enter bg-[rgba(7,13,31,0.45)] backdrop-blur-[3px]"
        aria-label="Close modal"
        onPointerDown={onBackdropPointerDown}
        onClick={onBackdropClick(onClose)}
      />
      <div
        ref={trapRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="modal-title"
        className={cn(
          'ui-modal-panel modal-enter border border-[var(--color-border)] bg-[var(--color-surface)] shadow-[var(--shadow-modal)]',
          mobileSheet
            ? 'rounded-t-[var(--radius-2xl)] sm:rounded-[var(--radius-xl)]'
            : 'rounded-[var(--radius-xl)]',
          className,
        )}
      >
        <div className="sc-overlay-head flex shrink-0 items-start justify-between border-b border-[var(--color-border)] px-5 pt-5 pb-4">
          <div className="min-w-0 pr-4">
            <h2 id="modal-title" className="font-display text-[1.1rem] font-extrabold tracking-[-0.02em] text-[var(--color-text-primary)]">
              {title}
            </h2>
            {description && (
              <p className="mt-1 break-words text-[13px] leading-[var(--leading-normal)] text-[var(--color-text-secondary)]">
                {description}
              </p>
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
        <div className="dialog-stagger min-h-0 min-w-0 flex-1 overflow-y-auto px-5 py-4">{children}</div>
        {footer && (
          <div className="flex min-w-0 shrink-0 flex-wrap justify-end gap-2 sc-overlay-foot border-t border-[var(--color-border)] px-5 py-3.5">
            {footer}
          </div>
        )}
      </div>
    </div>,
    document.body,
  )
}
