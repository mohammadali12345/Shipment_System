import { useLayoutEffect, useRef, useState } from 'react'
import { NavLink } from 'react-router-dom'
import type { SidebarItem } from '../../config/navigation'

/**
 * The pages of the current module as tabs, so people can move between
 * Receivings → Shipments → Loads → Arrival without opening the sidebar.
 * A lit indicator slides under the active tab.
 */
export function ModuleTabs({ items, activePath }: { items: SidebarItem[]; activePath: string | null }) {
  const listRef = useRef<HTMLDivElement>(null)
  const [indicator, setIndicator] = useState<{ x: number; w: number } | null>(null)

  useLayoutEffect(() => {
    const list = listRef.current
    if (!list) return
    const measure = () => {
      const el = list.querySelector<HTMLElement>('[data-active="true"]')
      if (!el) {
        setIndicator(null)
        return
      }
      setIndicator({ x: el.offsetLeft, w: el.offsetWidth })
      if (el.offsetLeft < list.scrollLeft || el.offsetLeft + el.offsetWidth > list.scrollLeft + list.clientWidth) {
        list.scrollTo({ left: el.offsetLeft - 16, behavior: 'smooth' })
      }
    }
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(list)
    return () => ro.disconnect()
  }, [activePath, items])

  if (items.length < 2) return null

  return (
    <nav aria-label="Pages in this section" className="min-w-0">
      <div ref={listRef} className="sc-tabs">
        {indicator ? (
          <span
            aria-hidden
            className="sc-tab-indicator"
            style={{ width: indicator.w, transform: `translateX(${indicator.x - 4}px)`, left: 4 }}
          />
        ) : null}
        {items.map((item) => {
          const active = item.path === activePath
          return (
            <NavLink
              key={item.path}
              to={item.path}
              end
              data-active={active ? 'true' : undefined}
              aria-current={active ? 'page' : undefined}
              className={`sc-tab${active ? ' is-active' : ''}`}
            >
              {item.label}
            </NavLink>
          )
        })}
      </div>
    </nav>
  )
}
