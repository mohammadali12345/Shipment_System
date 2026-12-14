import { useEffect, useMemo, useState } from 'react'
import { Outlet, useLocation } from 'react-router-dom'
import {
  BarChart3,
  BookOpen,
  ClipboardList,
  Handshake,
  HandCoins,
  IdCard,
  LayoutDashboard,
  MapPinned,
  Package,
  PackageCheck,
  PackageOpen,
  PlaneTakeoff,
  Receipt,
  Settings,
  Store,
  Truck,
  UserRound,
  Users,
  Waypoints,
  Banknote,
  Scale,
  Landmark,
  Upload,
  CalendarDays,
  MessageCircleMore,
  Warehouse,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { PageContent } from '../../components/ui/PageContent'
import { accentForPath, type AccentFamily } from '../../lib/accents'
import { Sidebar } from './Sidebar'
import { TopHeader } from './TopHeader'
import { ModuleTabs } from './ModuleTabs'
import { MobileBottomNav } from './MobileBottomNav'
import { buildSidebarGroups, findNavContext } from '../../config/navigation'
import { useCanOpen } from '../../config/useCanOpen'
import { useCardSpotlight } from '../../hooks/useCardSpotlight'
import { formatTodayLong } from '../../lib/formatters'
import { CommandPaletteProvider } from '../../components/search/CommandPalette'
import { DriverShell } from '../DriverShell'
import { useAuth } from '../../app/providers/AuthProvider'

interface PageMeta {
  title: string
  subtitle: string
  icon: LucideIcon
}

const pageMeta: Record<string, PageMeta> = {
  '/': {
    title: 'Dashboard',
    subtitle: 'Operational overview — active loads, cashboxes, and what needs attention today.',
    icon: LayoutDashboard,
  },
  '/system-flow': {
    title: 'How It Works',
    subtitle:
      "See how a parcel moves from Turkey to the customer's door, and where the money goes.",
    icon: Waypoints,
  },
  '/customers': {
    title: 'Customers',
    subtitle: 'Your customers, their shipments and what they owe.',
    icon: Users,
  },
  '/customers/new': {
    title: 'Add Customer',
    subtitle:
      "Save the customer's details. Shipments and payments are added later.",
    icon: Users,
  },
  '/shipments': {
    title: 'Shipments',
    subtitle: 'Every shipment, from Turkey to Lebanon.',
    icon: Package,
  },
  '/shipments/new': {
    title: 'Create Shipment',
    subtitle: 'Add a new shipment from Turkey to Lebanon.',
    icon: Package,
  },
  '/loads': {
    title: 'Loads',
    subtitle: 'Air and sea loads: what is on each one and what it cost.',
    icon: PlaneTakeoff,
  },
  '/lebanon-arrival': {
    title: 'Arrival',
    subtitle:
      'Check in loads that arrived in Lebanon and get parcels ready for delivery.',
    icon: MapPinned,
  },
  '/drivers': {
    title: 'Drivers',
    subtitle:
      'Your drivers, their jobs and the cash they hold.',
    icon: Truck,
  },
  '/turkey-receiving': {
    title: 'Receiving',
    subtitle: 'Record goods received in Turkey before they become a shipment.',
    icon: PackageOpen,
  },
  '/deliveries': {
    title: 'Deliveries',
    subtitle:
      'Give jobs to drivers, follow them, and take payments from customers.',
    icon: PackageCheck,
  },
  '/depot': {
    title: 'Depot',
    subtitle: 'Incoming loads, carton counts, customers, drivers, handovers and returned goods.',
    icon: Warehouse,
  },
  '/warehouse-distribution': {
    title: 'Distribution',
    subtitle: 'Parcels grouped by driver — hand over packages at the depot.',
    icon: PackageCheck,
  },
  '/hand-over': {
    title: 'Driver Cash Handover',
    subtitle: 'Cash drivers hold from deliveries, hand overs recorded, advances given, and earnings owed.',
    icon: HandCoins,
  },
  '/money': {
    title: 'Money',
    subtitle: "Money owed to us, money we owe, cash we hold, and this month's profit.",
    icon: Banknote,
  },
  '/debts': {
    title: 'Customer Balances',
    subtitle: 'Who owes us and who we owe. Open a name to take a payment or pay.',
    icon: Scale,
  },
  '/audit': {
    title: 'Audit log',
    subtitle: 'Who did what and when.',
    icon: BookOpen,
  },
  '/whatsapp-history': {
    title: 'WhatsApp History',
    subtitle: 'Automated notification log — delivery status for every message sent.',
    icon: MessageCircleMore,
  },
  '/data-checks': {
    title: 'Data checks',
    subtitle: 'Looks for money that does not add up. It never changes anything.',
    icon: Scale,
  },
  '/cashboxes': {
    title: 'Cash',
    subtitle: 'Cash in each cashbox. To move money between them, use Payment History.',
    icon: Landmark,
  },
  '/cashboxes/daily': {
    title: 'Daily Cashbox',
    subtitle: 'Money in and out of one cashbox, day by day.',
    icon: CalendarDays,
  },
  '/payment-notices': {
    title: 'Customer Payments',
    subtitle: 'Payments customers told us about on their page. Check each one; only then is it recorded.',
    icon: HandCoins,
  },
  '/merchant-payables': {
    title: 'Merchant Payables',
    subtitle: 'What we owe each merchant for goods, and what was paid.',
    icon: Store,
  },
  '/import-center': {
    title: 'Import Data',
    subtitle: 'Bring customers, merchants, goods, shipments and loads in from spreadsheets.',
    icon: Upload,
  },
  '/accounts': {
    title: 'Payment History',
    subtitle: 'Every payment, charge and cash movement, by person.',
    icon: BookOpen,
  },
  '/expenses': {
    title: 'Expenses',
    subtitle: 'Record and review what the business spends.',
    icon: Receipt,
  },
  '/settlements': {
    title: 'Check Balances',
    subtitle: 'Count the money and compare it with the system. This does not move any money.',
    icon: Handshake,
  },
  '/employees': {
    title: 'Employees',
    subtitle: 'Your team, their advances and pay.',
    icon: IdCard,
  },
  '/merchants': {
    title: 'Merchants',
    subtitle: 'Merchants and suppliers, their goods and what we owe them.',
    icon: Store,
  },
  '/reports': {
    title: 'Reports',
    subtitle: 'Download or print reports on shipping and money.',
    icon: BarChart3,
  },
  '/settings': {
    title: 'Settings',
    subtitle: 'Offices, currencies, prices, users and defaults.',
    icon: Settings,
  },
  '/customer-orders': {
    title: 'Customer Orders',
    subtitle: 'Pre-arrival orders: track goods before they reach Turkey.',
    icon: ClipboardList,
  },
  '/work/turkey': {
    title: 'Turkey Workspace',
    subtitle: 'Orders, goods, shipments and loads waiting for the Turkey office.',
    icon: PackageCheck,
  },
  '/work/lebanon': {
    title: 'Lebanon Workspace',
    subtitle: 'Arrivals, unloading, drivers, deliveries and collections.',
    icon: Truck,
  },
  '/work/finance': {
    title: 'Finance Workspace',
    subtitle: 'Money waiting for a decision, a payment or a check.',
    icon: BarChart3,
  },
}

function resolvePageMeta(pathname: string): PageMeta {
  if (
    pathname.startsWith('/customers/')
    && pathname !== '/customers'
    && pathname !== '/customers/new'
  ) {
    return {
      title: 'Customer',
      subtitle: 'Customer details, shipments and payments.',
      icon: UserRound,
    }
  }
  if (pathname.startsWith('/merchants/') && pathname !== '/merchants') {
    return {
      title: 'Merchant',
      subtitle: "The merchant's details, goods received, shipments and payments.",
      icon: Store,
    }
  }
  if (pathname.startsWith('/customer-orders/') && pathname !== '/customer-orders') {
    return {
      title: pathname.endsWith('/workspace') ? 'Order Workspace' : 'Customer Order',
      subtitle: pathname.endsWith('/workspace') ? 'Where this order is, what is next and who does it.' : 'Order details, merchant orders and delivery progress.',
      icon: ClipboardList,
    }
  }
  if (pathname.startsWith('/shipments/') && pathname !== '/shipments' && pathname !== '/shipments/new') {
    return {
      title: 'Shipment',
      subtitle: 'Follow this shipment from receiving to delivery.',
      icon: PackageCheck,
    }
  }
  if (pathname.startsWith('/loads/') && pathname !== '/loads') {
    return {
      title: 'Load',
      subtitle:
        'What is on this load, its shipments and its costs.',
      icon: PlaneTakeoff,
    }
  }
  if (pathname.startsWith('/reports/') && pathname !== '/reports') {
    return {
      title: 'Report',
      subtitle: 'Filter, read and download this report.',
      icon: BarChart3,
    }
  }
  if (pathname.startsWith('/drivers/') && pathname !== '/drivers') {
    return {
      title: 'Driver',
      subtitle: "This driver's jobs, payments taken and cash handed over.",
      icon: Truck,
    }
  }

  return (
    pageMeta[pathname] ?? {
      title: 'SKY CARGO SERVICES',
      subtitle: 'Page coming soon',
      icon: LayoutDashboard,
    }
  )
}

export function AppShell() {
  const { role } = useAuth()
  // Drivers get their own small app: one job list, no office chrome.
  if (role === 'DRIVER') return <DriverShell />
  return <OfficeShell />
}

function OfficeShell() {
  const location = useLocation()
  const [mobileNavOpen, setMobileNavOpen] = useState(false)
  const { user } = useAuth()
  const canOpen = useCanOpen()
  useCardSpotlight()

  useEffect(() => {
    if (!mobileNavOpen) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileNavOpen(false)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [mobileNavOpen])

  const groups = useMemo(() => {
    const built = buildSidebarGroups(user?.role, canOpen)
    return [...built.main, ...built.admin]
  }, [user?.role, canOpen])
  const nav = findNavContext(groups, location.pathname)

  const meta = resolvePageMeta(location.pathname)
  const accent: AccentFamily = accentForPath(location.pathname)

  return (
    <CommandPaletteProvider>
    <div className="app-canvas h-full min-h-screen">
      <div className="sticky top-0 hidden h-screen shrink-0 p-3 pr-0 lg:block">
        <Sidebar />
      </div>
      {/* Tablet (768–1023 px): a compact icon rail stays on screen, so navigation never needs the menu button. */}
      <div className="sticky top-0 hidden h-screen shrink-0 p-2 pr-0 md:block lg:hidden">
        <Sidebar forceCollapsed />
      </div>

      {mobileNavOpen && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <button
            type="button"
            className="backdrop-enter absolute inset-0 bg-[rgba(5,11,28,0.55)] backdrop-blur-[3px]"
            aria-label="Close menu"
            onClick={() => setMobileNavOpen(false)}
          />
          <div className="drawer-left-enter relative z-50 h-full w-[min(86vw,320px)] max-w-[320px]">
            <Sidebar onNavigate={() => setMobileNavOpen(false)} className="h-full w-full" />
          </div>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <TopHeader
          title={meta.title}
          subtitle={meta.subtitle}
          icon={meta.icon}
          accent={accent}
          section={nav.group && nav.group.directPath !== '/' ? nav.group.label : nav.group ? 'Overview' : undefined}
          tabs={nav.group && nav.group.items.length > 1 ? <ModuleTabs items={nav.group.items} activePath={nav.item?.path ?? null} /> : null}
          displayDate={formatTodayLong()}
          onMenuClick={() => setMobileNavOpen(true)}
        />
        <main className="sc-main relative min-w-0 flex-1">
          <PageContent>
            <Outlet />
          </PageContent>
        </main>
      </div>
      <MobileBottomNav groups={groups} onMenu={() => setMobileNavOpen(true)} />
    </div>
    </CommandPaletteProvider>
  )
}
