export type SyncState = 'online' | 'offline'

export interface QuickAction {
  label: string
  icon: string
}

export interface OperationalKpi {
  label: string
  value: number
  iconVariant: 'blue' | 'green' | 'yellow'
}

export interface FinancialMetric {
  label: string
  value: string
  change: string
  changeVariant: 'positive' | 'negative' | 'neutral'
  variant?: 'default' | 'highlight'
}

export type ShippingLoadStatus = 'on-the-way' | 'loading' | 'arrived'

export interface ShippingLoad {
  id: string
  method: 'Air' | 'Sea' | 'Land'
  customers: number
  parcels: number
  weight: string
  departure: string
  status: ShippingLoadStatus
}

export interface Collection {
  id: string
  customer: string
  driver: string
  amount: string
  status: 'paid' | 'partial'
}

export interface OutstandingAccount {
  customer: string
  balance: string
  daysOutstanding: number
}

export interface DashboardData {
  quickActions: QuickAction[]
  operationalKpis: OperationalKpi[]
  financialMetrics: FinancialMetric[]
  activeLoads: ShippingLoad[]
  recentCollections: Collection[]
  outstandingAccounts: OutstandingAccount[]
  syncStatus: SyncState
  displayDate: string
}
