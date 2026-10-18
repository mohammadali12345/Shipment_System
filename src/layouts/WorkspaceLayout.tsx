import { NavLink, Outlet, useLocation } from 'react-router-dom'
import { useAuth } from '../app/providers/AuthProvider'
import { workspaceForPath } from '../config/navigation'
import { useCanOpen } from '../config/useCanOpen'
import { cn } from '../lib/cn'
import { ShippingFlowStrip } from '../components/shipping/ShippingFlowStrip'

/**
 * One row of tabs for each section of the app (Shipping, Money, People...).
 * Pages keep their own addresses. The bar shows only on a section's main pages, not on forms
 * or detail pages, and it is hidden when the user can open just one tab.
 */
export function WorkspaceLayout() {
  const { pathname } = useLocation()
  const { role } = useAuth()
  const canOpen = useCanOpen()
  const ws = workspaceForPath(pathname)
  const tabs = ws ? ws.tabs.filter((t) => canOpen(t.path)) : []
  const current = tabs.find((t) => t.path === pathname || t.also?.some((a) => a.path === pathname))
  const subTabs = current?.also?.filter((a) => canOpen(a.path)) ?? []
  const show = role !== 'DRIVER' && ws && current && (tabs.length > 1 || subTabs.length > 1)

  return (
    <>
      {show ? (
        <div className="page-container pb-0">
          <nav
            aria-label={`${ws.label} sections`}
            className="scrollbar-thin -mx-1 flex gap-1 overflow-x-auto border-b border-[var(--color-border)] px-1"
          >
            {tabs.map((tab) => (
              <NavLink
                key={tab.path}
                to={tab.path}
                className={() =>
                  cn(
                    'workspace-tab relative shrink-0 px-3.5 py-2.5 text-[13px] font-semibold whitespace-nowrap transition-colors',
                    tab === current
                      ? 'is-active text-[var(--color-text-primary)]'
                      : 'text-[var(--color-text-muted)] hover:text-[var(--color-text-primary)]',
                  )
                }
              >
                {tab.label}
              </NavLink>
            ))}
          </nav>
          {ws.id === 'shipping' ? <ShippingFlowStrip pathname={pathname} /> : null}
          {subTabs.length > 1 ? (
            <div role="group" aria-label={`${current.label} views`} className="mt-3 flex flex-wrap gap-1.5">
              {subTabs.map((s) => (
                <NavLink
                  key={s.path}
                  to={s.path}
                  className={({ isActive }) =>
                    cn(
                      'rounded-full border px-3 py-1 text-[12.5px] font-semibold transition-colors',
                      isActive
                        ? 'border-[var(--color-brand-link)] bg-[var(--color-info-bg)] text-[var(--color-info-text)]'
                        : 'border-[var(--color-border)] bg-[var(--color-surface)] text-[var(--color-text-secondary)] hover:bg-[var(--color-surface-muted)]',
                    )
                  }
                >
                  {s.label}
                </NavLink>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}
      <Outlet />
    </>
  )
}
