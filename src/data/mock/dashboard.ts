import type { DashboardData } from '../types/dashboard.types'

export const dashboardData: DashboardData = {
  syncStatus: 'online',
  displayDate: 'Aug 27, 2026',
  quickActions: [
    { label: 'Receive Goods', icon: 'warehouse' },
    { label: 'New Shipment', icon: 'package' },
    { label: 'Create Load', icon: 'plane' },
    { label: 'Record Expense', icon: 'credit-card' },
    { label: 'Record Collection', icon: 'banknote' },
  ],
  operationalKpis: [
    { label: 'On the Way', value: 8, iconVariant: 'blue' },
    { label: 'Arrived', value: 3, iconVariant: 'green' },
    { label: 'Waiting for Delivery', value: 17, iconVariant: 'yellow' },
    { label: 'Delivered', value: 64, iconVariant: 'green' },
  ],
  financialMetrics: [
    { label: 'Revenue', value: '$24,850', change: '+12%', changeVariant: 'positive' },
    { label: 'Collected', value: '$18,420', change: '74%', changeVariant: 'positive' },
    { label: 'Outstanding', value: '$6,430', change: '26%', changeVariant: 'negative' },
    { label: 'Expenses', value: '$15,200', change: '-4%', changeVariant: 'positive' },
    {
      label: 'Net Profit',
      value: '$9,650',
      change: '+18%',
      changeVariant: 'positive',
      variant: 'highlight',
    },
  ],
  activeLoads: [
    {
      id: 'AIR-2026-0042',
      method: 'Air',
      customers: 14,
      parcels: 38,
      weight: '1,420 KG',
      departure: 'Aug 27',
      status: 'on-the-way',
    },
    {
      id: 'SEA-2026-0018',
      method: 'Sea',
      customers: 9,
      parcels: 26,
      weight: '2,850 KG',
      departure: 'Aug 24',
      status: 'loading',
    },
    {
      id: 'AIR-2026-0041',
      method: 'Air',
      customers: 11,
      parcels: 31,
      weight: '1,180 KG',
      departure: 'Aug 22',
      status: 'arrived',
    },
  ],
  recentCollections: [
    { id: 'c1', customer: 'Ahmad Hassan', driver: 'Mohammad', amount: '$125', status: 'paid' },
    { id: 'c2', customer: 'Karim Ali', driver: 'Hassan', amount: '$80', status: 'partial' },
    { id: 'c3', customer: 'Rami Saleh', driver: 'Ali', amount: '$210', status: 'paid' },
  ],
  outstandingAccounts: [
    { customer: 'Amana Logistics Ltd', balance: '$3,450', daysOutstanding: 18 },
    { customer: 'Beirut Import Co.', balance: '$1,820', daysOutstanding: 12 },
    { customer: 'El Ward Market', balance: '$1,160', daysOutstanding: 4 },
  ],
}
