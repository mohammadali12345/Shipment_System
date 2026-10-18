import type { LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { cn } from '../../lib/cn'

export interface ActionMenuItem {
  label: string
  onClick: () => void
  destructive?: boolean
  disabled?: boolean
  icon?: LucideIcon
  separatorBefore?: boolean
}

const GAP = 8
const VIEWPORT_PADDING = 12
const MENU_Z = 1200

const itemClass = (destructive?: boolean, disabled?: boolean) =>
  cn(
    'flex w-full items-center gap-2 rounded-[var(--radius-sm)] px-2.5 py-[7px] text-left text-[12.5px] font-medium',
    'pointer-events-auto',
    'transition-[background-color,color] duration-[var(--motion-fast)] ease-[var(--ease-out)]',
    'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-brand-primary)]/35',
    disabled
      ? 'cursor-not-allowed opacity-45'
      : destructive
        ? 'text-[var(--color-danger-text)] hover:bg-[var(--color-danger-bg)]'
        : 'text-[var(--color-text-secondary)] hover:bg-[var(--color-surface-muted)] hover:text-[var(--color-text-primary)]',
  )

const surfaceClass = cn(
  'pointer-events-auto min-w-[172px] w-max max-w-[calc(100vw-24px)] overflow-hidden',
  'rounded-[var(--radius-lg)] border border-[var(--color-border)] bg-[var(--color-surface)]',
  'p-1 shadow-[var(--shadow-dropdown)]',
)

function positionMenu(trigger: DOMRect, menuWidth: number, menuHeight: number) {
  let x = trigger.right - menuWidth
  x = Math.max(
    VIEWPORT_PADDING,
    Math.min(x, window.innerWidth - menuWidth - VIEWPORT_PADDING),
  )

  let y = trigger.bottom + GAP
  if (y + menuHeight > window.innerHeight - VIEWPORT_PADDING) {
    y = trigger.top - menuHeight - GAP
  }
  y = Math.max(
    VIEWPORT_PADDING,
    Math.min(y, window.innerHeight - menuHeight - VIEWPORT_PADDING),
  )

  return { x, y }
}

function MenuPanel({
  open,
  onClose,
  items,
  anchorRef,
  menuId,
}: {
  open: boolean
  onClose: () => void
  items: ActionMenuItem[]
  align?: 'left' | 'right'
  anchorRef: React.RefObject<HTMLElement | null>
  menuId: string
}) {
  const panelRef = useRef<HTMLDivElement>(null)
  const [coords, setCoords] = useState<{ x: number; y: number } | null>(null)

  useLayoutEffect(() => {
    if (!open) {
      setCoords(null)
      return
    }

    const place = () => {
      const anchor = anchorRef.current
      const panel = panelRef.current
      if (!anchor || !panel) return
      const trigger = anchor.getBoundingClientRect()
      const menu = panel.getBoundingClientRect()
      setCoords(positionMenu(trigger, menu.width, menu.height))
    }

    place()
    window.addEventListener('resize', place)
    window.addEventListener('scroll', place, true)
    return () => {
      window.removeEventListener('resize', place)
      window.removeEventListener('scroll', place, true)
    }
  }, [open, items.length, anchorRef])

  useEffect(() => {
    if (!open) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [open, onClose])

  useEffect(() => {
    if (!open) return
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null
      if (!target) return
      if (panelRef.current?.contains(target)) return
      if (anchorRef.current?.contains(target)) return
      onClose()
    }
    document.addEventListener('pointerdown', onPointerDown)
    return () => document.removeEventListener('pointerdown', onPointerDown)
  }, [open, onClose, anchorRef])

  if (!open) return null

  return createPortal(
    <div
      ref={panelRef}
      id={menuId}
      role="menu"
      aria-orientation="vertical"
      style={{
        position: 'fixed',
        top: coords?.y ?? 0,
        left: coords?.x ?? 0,
        zIndex: MENU_Z,
        visibility: coords ? 'visible' : 'hidden',
        pointerEvents: coords ? 'auto' : 'none',
      }}
      className={surfaceClass}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
    >
      {items.map((item) => (
        <div key={item.label}>
          {item.separatorBefore ? (
            <div className="my-1 border-t border-[var(--color-border-soft)]" role="separator" />
          ) : null}
          <button
            type="button"
            role="menuitem"
            disabled={item.disabled}
            onClick={(e) => {
              e.stopPropagation()
              e.preventDefault()
              if (item.disabled) return
              const run = item.onClick
              onClose()
              // Open overlays after this click finishes so it cannot hit a
              // newly mounted drawer backdrop or Cancel button.
              window.setTimeout(run, 0)
            }}
            className={itemClass(item.destructive, item.disabled)}
          >
            {item.icon ? <item.icon className="size-3.5 shrink-0 opacity-70" strokeWidth={2.25} /> : null}
            <span className="min-w-0 truncate">{item.label}</span>
          </button>
        </div>
      ))}
    </div>,
    document.body,
  )
}

interface ActionMenuProps {
  open: boolean
  onClose: () => void
  items: ActionMenuItem[]
  align?: 'left' | 'right'
  className?: string
  trigger?: ReactNode
}

export function ActionMenu({
  open,
  onClose,
  items,
  className,
  trigger,
}: ActionMenuProps) {
  const anchorRef = useRef<HTMLDivElement>(null)
  const menuId = useId()

  return (
    <div ref={anchorRef} className={cn('inline-flex', className)} onClick={(e) => e.stopPropagation()}>
      {trigger}
      <MenuPanel
        open={open}
        onClose={onClose}
        items={items}
        anchorRef={anchorRef}
        menuId={menuId}
      />
    </div>
  )
}

interface DropdownMenuProps {
  open: boolean
  onClose: () => void
  items: ActionMenuItem[]
  align?: 'left' | 'right'
  className?: string
  children: ReactNode
}

export function DropdownMenu({
  open,
  onClose,
  items,
  className,
  children,
}: DropdownMenuProps) {
  const anchorRef = useRef<HTMLDivElement>(null)
  const menuId = useId()

  return (
    <div ref={anchorRef} className={cn('inline-flex', className)} onClick={(e) => e.stopPropagation()}>
      {children}
      <MenuPanel
        open={open}
        onClose={onClose}
        items={items}
        anchorRef={anchorRef}
        menuId={menuId}
      />
    </div>
  )
}
