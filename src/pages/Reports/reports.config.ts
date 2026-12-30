import {
  BarChart3,
  BookOpen,
  Building2,
  MapPin,
  PlaneTakeoff,
  Receipt,
  Ship,
  Store,
  TrendingUp,
  Truck,
  Wallet,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import type { AccentFamily } from '../../lib/accents'
import type { Permission } from '../../auth/permissions'

export type ReportCategory = 'operations' | 'finance' | 'delivery' | 'turkey' | 'lebanon' | 'merchant'

export interface ReportConfig {
  id: string
  category: ReportCategory
  name: string
  shortName?: string
  description: string
  icon: LucideIcon
  accent: AccentFamily
  permission: Permission
  profitPermission?: boolean
  supportsDateFilter?: boolean
  supportsCurrencyFilter?: boolean
  supportsMerchantFilter?: boolean
  supportsOfficeFilter?: boolean
  /** show per-merchant breakdown drilldowns */
  hasMerchantDrilldown?: boolean
  /** rows show links to entity pages */
  hasRowDrilldown?: boolean
}

export const REPORT_CONFIGS: ReportConfig[] = [
  // ── Operations ────────────────────────────────────────────────────────────
  {
    id: 'air-vs-sea',
    category: 'operations',
    name: 'Air vs Sea Breakdown',
    shortName: 'Air vs Sea',
    description: 'Shipment counts and split between air and sea methods',
    icon: PlaneTakeoff,
    accent: 'transport',
    permission: 'reports:read',
    supportsDateFilter: true,
  },
  {
    id: 'monthly-shipping',
    category: 'operations',
    name: 'Monthly Shipping Summary',
    shortName: 'Monthly Shipping',
    description: 'Shipment volumes and active customer counts by month',
    icon: BarChart3,
    accent: 'ops',
    permission: 'reports:read',
    supportsDateFilter: true,
  },
  {
    id: 'load-profit',
    category: 'operations',
    name: 'Load Profitability',
    shortName: 'Load Profit',
    description: 'Shipping income, costs and net profit for each load',
    icon: Ship,
    accent: 'finance',
    permission: 'finance:sensitive',
    supportsDateFilter: true,
    hasRowDrilldown: true,
  },

  // ── Turkey ─────────────────────────────────────────────────────────────────
  {
    id: 'turkey-receivings',
    category: 'turkey',
    name: 'Turkey Warehouse Operations',
    shortName: 'Turkey Ops',
    description: 'Goods received, merchants, weights, INCOMPLETE status, and transfer activity',
    icon: Building2,
    accent: 'ops',
    permission: 'reports:read',
    supportsDateFilter: true,
    supportsMerchantFilter: true,
    hasMerchantDrilldown: true,
  },
  {
    id: 'regional-expenses',
    category: 'turkey',
    name: 'Turkey / Lebanon Expenses',
    shortName: 'Office Expenses',
    description: 'Expenses by office, type (fixed / variable) and currency',
    icon: Receipt,
    accent: 'finance',
    permission: 'finance:sensitive',
    supportsDateFilter: true,
    supportsOfficeFilter: true,
  },

  // ── Lebanon ─────────────────────────────────────────────────────────────────
  {
    id: 'lebanon-deliveries',
    category: 'lebanon',
    name: 'Lebanon Operations & Deliveries',
    shortName: 'Lebanon Ops',
    description: 'Loads arrived, deliveries completed, pending and exceptions, driver collections',
    icon: MapPin,
    accent: 'delivery',
    permission: 'reports:read',
    supportsDateFilter: true,
    hasRowDrilldown: true,
  },
  {
    id: 'driver-collections',
    category: 'lebanon',
    name: 'Cash With Drivers',
    shortName: 'Driver Cash',
    description: 'Customer cash each driver is currently holding',
    icon: Truck,
    accent: 'delivery',
    permission: 'finance:sensitive',
    hasRowDrilldown: true,
  },

  // ── Finance ──────────────────────────────────────────────────────────────────
  {
    id: 'monthly-profit',
    category: 'finance',
    name: 'Monthly Profit & Loss',
    shortName: 'Monthly P&L',
    description: 'Income, Turkey and Lebanon expenses, and net profit by month',
    icon: TrendingUp,
    accent: 'finance',
    permission: 'finance:sensitive',
    supportsDateFilter: true,
    supportsCurrencyFilter: true,
  },
  {
    id: 'company-profit',
    category: 'finance',
    name: 'Company Profit',
    shortName: 'Company Profit',
    description: 'Shipping revenue minus operating expenses by currency (excludes goods pass-through)',
    icon: TrendingUp,
    accent: 'finance',
    permission: 'reports:profit',
    supportsDateFilter: true,
    supportsCurrencyFilter: true,
  },
  {
    id: 'customer-balances',
    category: 'finance',
    name: 'Customer Balances',
    shortName: 'Customer Balances',
    description: 'Outstanding amounts each customer still owes the company',
    icon: Wallet,
    accent: 'finance',
    permission: 'finance:sensitive',
    supportsCurrencyFilter: true,
    hasRowDrilldown: true,
  },
  {
    id: 'expenses',
    category: 'finance',
    name: 'Expenses Detail',
    shortName: 'Expenses',
    description: 'Full transaction-level expense records with date, office, category, type and employee',
    icon: Receipt,
    accent: 'finance',
    permission: 'finance:sensitive',
    supportsDateFilter: true,
    supportsCurrencyFilter: true,
    supportsOfficeFilter: true,
  },
  {
    id: 'outstanding',
    category: 'finance',
    name: 'Who Owes What',
    shortName: 'Outstanding',
    description: 'Every party with a non-zero account balance in either direction',
    icon: BookOpen,
    accent: 'warning',
    permission: 'finance:sensitive',
    hasRowDrilldown: true,
  },

  // ── Merchant ──────────────────────────────────────────────────────────────────
  {
    id: 'merchant-activity',
    category: 'merchant',
    name: 'Merchant Activity Summary',
    shortName: 'Merchants',
    description: 'Goods received per merchant and current payable balance',
    icon: Store,
    accent: 'ops',
    permission: 'finance:sensitive',
    hasMerchantDrilldown: true,
  },
  {
    id: 'merchant-detail',
    category: 'merchant',
    name: 'Merchant Detail Report',
    shortName: 'Merchant Detail',
    description: 'Full breakdown for a single merchant: goods, customers, payables, settlements',
    icon: Store,
    accent: 'ops',
    permission: 'finance:sensitive',
    supportsMerchantFilter: true,
    supportsDateFilter: true,
    hasRowDrilldown: true,
  },
]

export const REPORT_BY_ID = new Map(REPORT_CONFIGS.map((r) => [r.id, r]))

export const CATEGORY_META: Record<ReportCategory, { label: string; accent: AccentFamily; icon: LucideIcon; description: string }> = {
  operations: {
    label: 'Operations',
    accent: 'transport',
    icon: PlaneTakeoff,
    description: 'Shipment volumes, load performance, air vs sea analysis',
  },
  turkey: {
    label: 'Turkey Office',
    accent: 'ops',
    icon: Building2,
    description: 'Turkey warehouse operations, receivings, merchants, transfer fees',
  },
  lebanon: {
    label: 'Lebanon Office',
    accent: 'delivery',
    icon: MapPin,
    description: 'Deliveries, drivers, collections, arrivals and cashboxes',
  },
  finance: {
    label: 'Finance',
    accent: 'finance',
    icon: TrendingUp,
    description: 'Revenue, profit, expenses, customer balances and outstanding amounts',
  },
  merchant: {
    label: 'Merchants',
    accent: 'ops',
    icon: Store,
    description: 'Merchant activity, payables, goods purchased and settlement status',
  },
  delivery: {
    label: 'Delivery',
    accent: 'delivery',
    icon: Truck,
    description: 'Driver performance, collections and cash held',
  },
}

export const CATEGORY_ORDER: ReportCategory[] = ['operations', 'turkey', 'lebanon', 'finance', 'merchant']

export function canViewReport(
  can: (p: Permission) => boolean,
  report: ReportConfig,
): boolean {
  if (report.id === 'company-profit') return can('reports:profit')
  return can(report.permission)
}

export const NUMERIC_KEYS = new Set([
  'value', 'revenue', 'shippingCharged', 'shippingCollected', 'goodsCollected',
  'commissionEarned', 'commissionRefunded', 'transferFeesEarned', 'otherIncome', 'unclassifiedPayments', 'expenses', 'profit',
  'turkeyExpenses', 'lebanonExpenses', 'goodsValue', 'paidAmount', 'outstanding',
  'weight', 'goodsValue', 'amountDue', 'amountCollected',
])

export const COLUMN_LABELS: Record<string, string> = {
  label: 'Reference',
  date: 'Date',
  value: 'Amount',
  extra: 'Details',
  revenue: 'Shipping Income',
  shippingCharged: 'Shipping Charged',
  shippingCollected: 'Shipping Collected',
  goodsCollected: 'Goods (Not Income)',
  commissionEarned: 'Commission Earned (net)',
  commissionRefunded: 'Commission Refunded',
  transferFeesEarned: 'Transfer Fees Charged',
  otherIncome: 'Other Income (cash found)',
  unclassifiedPayments: 'Old Payments',
  turkeyExpenses: 'Turkey Expenses',
  lebanonExpenses: 'Lebanon Expenses',
  expenses: 'Total Expenses',
  profit: 'Net Profit',
  expenseType: 'Type',
  office: 'Office',
  category: 'Category',
  description: 'Description',
  reference: 'Reference',
  recordedBy: 'Recorded by',
  count: 'Count',
  parcels: 'Parcels',
  receivings: 'Receivings',
  weight: 'Weight (kg)',
  status: 'Status',
  paymentStatus: 'Payment',
  merchant: 'Merchant',
  customer: 'Customer',
  driver: 'Driver',
  goodsValue: 'Goods Value',
  paidAmount: 'Amount Paid',
  outstanding: 'Outstanding',
  amountDue: 'Amount Due',
  amountCollected: 'Collected',
  currency: 'Currency',
  deliveredAt: 'Delivered',
}
