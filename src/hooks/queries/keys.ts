export const queryKeys = {
  auth: {
    me: ['auth', 'me'] as const,
  },
  health: ['health'] as const,
  customers: {
    all: ['customers'] as const,
    list: (filters: Record<string, unknown>) => ['customers', filters] as const,
    detail: (id: string) => ['customer', id] as const,
    /** Customer 360 parts live under the customer key, so invalidating the customer refreshes them too. */
    timeline: (id: string) => ['customer', id, 'timeline'] as const,
    creditNotes: (id: string) => ['customer', id, 'credit-notes'] as const,
    goodsReturns: (id: string) => ['customer', id, 'goods-returns'] as const,
    lookup: (filters: Record<string, unknown>) => ['customers', 'lookup', filters] as const,
    receivingContext: (id: string) => ['customer', id, 'receiving-context'] as const,
  },
  master: {
    areas: ['areas'] as const,
    goodsTypes: ['goods-types'] as const,
    expenseCategories: ['expense-categories'] as const,
    goodsCommission: ['goods-commission'] as const,
    transferFee: ['transfer-fee'] as const,
    currencies: ['currencies'] as const,
    airportsPorts: ['airports-ports'] as const,
    pricingRules: ['pricing-rules'] as const,
    merchants: (filters: Record<string, unknown>) => ['merchants', filters] as const,
    employees: (filters: Record<string, unknown>) => ['employees', filters] as const,
  },
  drivers: {
    all: ['drivers'] as const,
    list: (filters: Record<string, unknown>) => ['drivers', filters] as const,
    detail: (id: string) => ['driver', id] as const,
  },
  receivings: {
    list: (filters: Record<string, unknown>) => ['receivings', filters] as const,
    detail: (id: string) => ['receiving', id] as const,
  },
  shipments: {
    list: (filters: Record<string, unknown>) => ['shipments', filters] as const,
    detail: (id: string) => ['shipment', id] as const,
    editPolicy: (id: string) => ['shipment', id, 'edit-policy'] as const,
    deleteEligibility: (id: string) => ['shipment', id, 'delete-eligibility'] as const,
  },
  loads: {
    list: (filters: Record<string, unknown>) => ['loads', filters] as const,
    detail: (id: string) => ['load', id] as const,
  },
  deliveries: {
    list: (filters: Record<string, unknown>) => ['deliveries', filters] as const,
    detail: (id: string) => ['delivery', id] as const,
  },
  collections: {
    list: (filters: Record<string, unknown>) => ['collections', filters] as const,
  },
  accounts: {
    list: (filters: Record<string, unknown>) => ['accounts', filters] as const,
    ledger: (id: string, filters: Record<string, unknown>) => ['account-ledger', id, filters] as const,
  },
  expenses: {
    list: (filters: Record<string, unknown>) => ['expenses', filters] as const,
  },
  settlements: {
    list: (filters: Record<string, unknown>) => ['settlements', filters] as const,
  },
  employees: {
    all: ['employees'] as const,
    list: (filters: Record<string, unknown>) => ['employees', filters] as const,
    detail: (id: string) => ['employee', id] as const,
  },
  merchantsDomain: {
    all: ['merchants-domain'] as const,
    list: (filters: Record<string, unknown>) => ['merchants-domain', filters] as const,
    detail: (id: string) => ['merchant', id] as const,
  },
  dashboard: ['dashboard'] as const,
  reports: (key: string, filters: Record<string, unknown>) => ['reports', key, filters] as const,
  settings: ['settings'] as const,
}
