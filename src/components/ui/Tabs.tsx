import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { cn } from '../../lib/cn'

export interface TabItem<T extends string = string> {
  value: T
  label: string
  count?: number
}

interface TabsProps<T extends string> {
  items: TabItem<T>[]
  value: T
  onChange: (value: T) => void
  className?: string
}

/**
 * Status rail: a recessed track with a lit tile that slides to the active tab.
 * Counts sit in small badges; the active badge takes the brand gradient.
 */
export function Tabs<T extends string>({ items, value, onChange, className }: TabsProps<T>) {
  const ref = useRef<HTMLDivElement>(null)
  const [ind, setInd] = useState<{ x: number; w: number } | null>(null)

  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const measure = () => {
      const active = el.querySelector<HTMLElement>('[aria-selected="true"]')
      setInd(active ? { x: active.offsetLeft, w: active.offsetWidth } : null)
    }
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [value, items])

  return (
    <div className={cn('min-w-0', className)}>
      <div ref={ref} className="sc-tabs sc-status-tabs" role="tablist">
        {ind ? (
          <span aria-hidden className="sc-tab-indicator" style={{ width: ind.w, transform: `translateX(${ind.x - 4}px)`, left: 4 }} />
        ) : null}
        {items.map((item) => {
          const active = item.value === value
          return (
            <button
              key={item.value}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => onChange(item.value)}
              className={cn(
                'sc-tab focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--color-brand-primary)]',
                active && 'is-active',
              )}
            >
              {item.label}
              {item.count !== undefined && (
                <span
                  className={cn(
                    'inline-flex min-w-[20px] justify-center rounded-full px-1.5 py-px text-[10.5px] font-bold tabular-nums transition-colors duration-[var(--motion-fast)]',
                    active ? 'bg-[image:var(--brand-gradient)] text-white' : 'bg-[var(--color-surface)] text-[var(--color-text-muted)] ring-1 ring-[var(--color-border)]',
                  )}
                >
                  {item.count}
                </span>
              )}
            </button>
          )
        })}
      </div>
    </div>
  )
}

interface TabPanelProps {
  children: ReactNode
  tabKey: string | number
  className?: string
}

export function TabPanel({ children, tabKey, className }: TabPanelProps) {
  return (
    <div key={tabKey} className={cn('panel-enter', className)} role="tabpanel">
      {children}
    </div>
  )
}
