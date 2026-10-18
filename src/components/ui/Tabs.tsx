import type { ReactNode } from 'react'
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

export function Tabs<T extends string>({ items, value, onChange, className }: TabsProps<T>) {
  return (
    <div
      className={cn(
        'scrollbar-thin relative flex gap-0.5 overflow-x-auto border-b border-[var(--color-border)]',
        className,
      )}
      role="tablist"
    >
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
              'group relative shrink-0 px-3.5 py-2.5 text-[13px] font-semibold whitespace-nowrap',
              'transition-[color,background-color] duration-[var(--motion-fast)] ease-[var(--ease-out)]',
              'rounded-t-[var(--radius-sm)]',
              'focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--color-brand-primary)]',
              active
                ? 'text-[var(--accent-ops-fg)]'
                : 'text-[var(--color-text-muted)] hover:bg-[var(--color-surface-muted)] hover:text-[var(--color-text-primary)]',
            )}
          >
            {item.label}
            {item.count !== undefined && (
              <span
                className={cn(
                  'ml-1.5 inline-flex min-w-[18px] justify-center rounded-[var(--radius-xs)] px-1 py-px text-[10px] font-bold tabular-nums',
                  'transition-colors duration-[var(--motion-fast)]',
                  active
                    ? 'bg-[var(--accent-ops-bg)] text-[var(--accent-ops-fg)]'
                    : 'bg-[var(--color-neutral-bg)] text-[var(--color-text-muted)]',
                )}
              >
                {item.count}
              </span>
            )}
            <span
              className={cn(
                'absolute inset-x-2 -bottom-px h-[2px] rounded-full',
                'bg-[linear-gradient(90deg,var(--accent-ops-solid),var(--accent-transport-solid))]',
                'transition-[transform,opacity] duration-[var(--motion-base)] ease-[var(--ease-spring)]',
                active ? 'scale-x-100 opacity-100' : 'scale-x-[0.4] opacity-0',
              )}
              aria-hidden
            />
          </button>
        )
      })}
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
