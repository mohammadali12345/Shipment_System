import { useMemo, useState } from 'react'
import { useApp } from '../app/providers/AppProvider'
import type {
  ApiDashboardCollection,
  ApiDashboardLoad,
  ApiDashboardOutstandingAccount,
} from '../api/types'
import { useDashboard } from './queries/useDashboard'
import { formatMultiCurrency } from '../lib/multiCurrency'
import { formatDate } from '../lib/formatters'

export type QuickActionModal = null

export type DrawerType =
  | { type: 'load'; load: ApiDashboardLoad }
  | { type: 'collection'; collection: ApiDashboardCollection }
  | { type: 'account'; account: ApiDashboardOutstandingAccount }
  | null

export function useDashboardState() {
  const { searchQuery } = useApp()
  const dashboardQuery = useDashboard()
  const data = dashboardQuery.data

  const [loadFilter, setLoadFilter] = useState<string | 'all'>('all')
  const [drawer, setDrawer] = useState<DrawerType>(null)
  const [openLoadMenuId, setOpenLoadMenuId] = useState<string | null>(null)

  const operationalKpis = useMemo(
    () => [
      { label: 'On the Way' as const, value: data?.operations.onTheWay ?? 0, change: '' },
      { label: 'Arrived' as const, value: data?.operations.arrived ?? 0, change: '' },
      { label: 'Waiting for Delivery' as const, value: data?.operations.readyDeliveries ?? 0, change: '' },
      { label: 'Delivered' as const, value: data?.operations.delivered ?? 0, change: '' },
    ],
    [data],
  )

  const financialMetrics = useMemo(() => {
    const finance = data?.finance
    if (!finance) return []
    return [
      { label: 'Money In', value: formatMultiCurrency(finance.shippingRevenueByCurrency), change: 'Shipping money received' },
      { label: 'Costs', value: formatMultiCurrency(finance.expensesByCurrency), change: 'All recorded' },
      { label: 'Profit', value: formatMultiCurrency(finance.netProfitByCurrency), change: 'Money in + commission − costs' },
      { label: 'Money Customers Owe', value: formatMultiCurrency(finance.outstandingByCurrency), change: 'Amount left to pay' },
    ]
  }, [data?.finance])

  const quickActions = [
    { label: 'Receive Goods', icon: 'warehouse', path: '/turkey-receiving' },
    { label: 'New Shipment', icon: 'package', path: '/shipments/new' },
    { label: 'Create Load', icon: 'plane', path: '/loads' },
    { label: 'Record Expense', icon: 'credit-card', path: '/expenses' },
    { label: 'Collect Payment', icon: 'banknote', path: '/deliveries' },
  ]

  const filteredLoads = useMemo(() => {
    let result = data?.activeLoads ?? []
    if (loadFilter !== 'all') result = result.filter((l) => l.status === loadFilter)
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase()
      result = result.filter(
        (l) =>
          l.loadNumber.toLowerCase().includes(q) ||
          l.method.toLowerCase().includes(q) ||
          l.id.toLowerCase().includes(q),
      )
    }
    return result.slice(0, 8)
  }, [data?.activeLoads, loadFilter, searchQuery])

  const filteredCollections = useMemo(() => {
    let result = data?.recentCollections ?? []
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase()
      result = result.filter((c) => c.customerName.toLowerCase().includes(q))
    }
    return result.slice(0, 5)
  }, [data?.recentCollections, searchQuery])

  const filteredAccounts = useMemo(() => {
    let result = data?.outstandingAccounts ?? []
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase()
      result = result.filter((a) => a.name.toLowerCase().includes(q))
    }
    return result.slice(0, 5)
  }, [data?.outstandingAccounts, searchQuery])

  const displayDate = formatDate(new Date())

  return {
    dashboardQuery,
    displayDate,
    quickActions,
    operationalKpis,
    financialMetrics,
    loads: filteredLoads,
    collections: filteredCollections,
    accounts: filteredAccounts,
    loadFilter,
    setLoadFilter,
    drawer,
    setDrawer,
    openLoadMenuId,
    setOpenLoadMenuId,
    recentActivity: data?.recentActivity ?? [],
  }
}
