import { useId, useRef, useState, type ReactNode } from 'react'
import { cn } from '../../lib/cn'

type TooltipSide = 'top' | 'bottom' | 'left' | 'right'

const sideClass: Record<TooltipSide, string> = {
  top: 'bottom-full left-1/2 -translate-x-1/2 mb-1.5',
  bottom: 'top-full left-1/2 -translate-x-1/2 mt-1.5',
  left: 'right-full top-1/2 -translate-y-1/2 mr-1.5',
  right: 'left-full top-1/2 -translate-y-1/2 ml-1.5',
}

interface TooltipProps {
  label: ReactNode
  children: ReactNode
  side?: TooltipSide
  className?: string
  /** Disable when the trigger already carries a visible label. */
  disabled?: boolean
}

/**
 * Lightweight tooltip for icon-only or ambiguous controls.
 * Opens on hover and on keyboard focus, closes on Escape, and is wired to the
 * trigger with `aria-describedby`.
 */
export function Tooltip({ label, children, side = 'top', className, disabled }: TooltipProps) {
  const [open, setOpen] = useState(false)
  const id = useId()
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)

  if (disabled) return <>{children}</>

  const show = () => {
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(() => setOpen(true), 120)
  }
  const hide = () => {
    if (timer.current) clearTimeout(timer.current)
    setOpen(false)
  }

  return (
    <span
      className={cn('relative inline-flex', className)}
      onMouseEnter={show}
      onMouseLeave={hide}
      onFocus={() => setOpen(true)}
      onBlur={hide}
      onKeyDown={(e) => {
        if (e.key === 'Escape') hide()
      }}
      aria-describedby={open ? id : undefined}
    >
      {children}
      {open && (
        <span role="tooltip" id={id} className={cn('tooltip-surface', sideClass[side])}>
          {label}
        </span>
      )}
    </span>
  )
}
