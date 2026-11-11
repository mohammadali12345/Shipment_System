import { LayoutGrid } from 'lucide-react'
import { NavLink, useLocation } from 'react-router-dom'
import { GROUP_SHORT_LABEL, isGroupActive, type BuiltSidebarGroup } from '../../config/navigation'

/**
 * Phone navigation: the first four modules this person may open, plus "Menu"
 * for everything else. Hidden from tablet width up.
 */
export function MobileBottomNav({ groups, onMenu }: { groups: BuiltSidebarGroup[]; onMenu: () => void }) {
  const { pathname } = useLocation()
  const shown = groups.slice(0, 4)
  return (
    <nav aria-label="Quick navigation" className="sc-bottombar fixed inset-x-0 bottom-0 z-30 flex md:hidden">
      {shown.map((g) => {
        const to = g.directPath ?? g.items[0]?.path ?? '/'
        const active = isGroupActive(g, pathname)
        const Icon = g.icon
        return (
          <NavLink key={g.id} to={to} end={to === '/'} className={`sc-bottom-item${active ? ' is-active' : ''}`}>
            <span className="sc-bottom-icon">
              <Icon className="size-[19px]" strokeWidth={active ? 2.4 : 2} aria-hidden />
            </span>
            <span className="max-w-full truncate px-1">{GROUP_SHORT_LABEL[g.id] ?? g.label}</span>
          </NavLink>
        )
      })}
      <button type="button" onClick={onMenu} className="sc-bottom-item">
        <span className="sc-bottom-icon">
          <LayoutGrid className="size-[19px]" aria-hidden />
        </span>
        <span>Menu</span>
      </button>
    </nav>
  )
}
