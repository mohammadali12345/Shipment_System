/** Data-driven System Flow — mirrors real ERP stages and financial rules. */

export type FlowDepartment =
  | 'customer'
  | 'turkey'
  | 'transport'
  | 'lebanon'
  | 'delivery'
  | 'finance'
  | 'config'

export type FlowView = 'full' | 'operations' | 'delivery' | 'finance'

export type FlowRole =
  | 'OWNER'
  | 'ADMIN'
  | 'TURKEY_OPERATIONS'
  | 'LEBANON_OPERATIONS'
  | 'FINANCE'
  | 'DRIVER'

export interface FlowLifecycle {
  label: string
  steps: string[]
  note?: string
}

export interface FlowNodeDef {
  id: string
  title: string
  shortLabel?: string
  department: FlowDepartment
  roles: FlowRole[]
  description: string
  handledBy: string
  inputs: string[]
  systemActions: string[]
  outputs: string[]
  next: string[]
  relatedModules: string[]
  /** SVG layout coordinates (center of node) */
  x: number
  y: number
  /** Secondary modules sit outside the primary spine */
  secondary?: boolean
  route?: string
  lifecycles?: FlowLifecycle[]
  financialNotes?: string[]
  views: FlowView[]
}

export type EdgeKind = 'primary' | 'branch' | 'finance' | 'secondary'

export interface FlowEdgeDef {
  id: string
  from: string
  to: string
  kind: EdgeKind
  label?: string
  views: FlowView[]
}

export interface FlowZoneDef {
  id: string
  label: string
  department: FlowDepartment
  x: number
  y: number
  width: number
  height: number
}

export const CANVAS = { width: 1280, height: 720 } as const

export const DEPARTMENT_LABELS: Record<FlowDepartment, string> = {
  customer: 'Customer',
  turkey: 'Turkey Operations',
  transport: 'Transport',
  lebanon: 'Lebanon Operations',
  delivery: 'Delivery',
  finance: 'Finance',
  config: 'Configuration',
}

export const ROLE_LEGEND: { role: FlowRole; label: string; hint: string }[] = [
  { role: 'OWNER', label: 'Owner', hint: 'Full system access' },
  { role: 'ADMIN', label: 'Admin', hint: 'Operations & finance (no user admin)' },
  { role: 'TURKEY_OPERATIONS', label: 'Turkey Ops', hint: 'Customers, receiving, shipments, loads' },
  { role: 'LEBANON_OPERATIONS', label: 'Lebanon Ops', hint: 'Arrival, drivers, deliveries, collections' },
  { role: 'FINANCE', label: 'Finance', hint: 'Accounts, ledger, expenses, settlements, reports' },
  { role: 'DRIVER', label: 'Driver', hint: 'Assigned deliveries & collections only' },
]

export const VIEW_OPTIONS: { id: FlowView; label: string }[] = [
  { id: 'full', label: 'Full System' },
  { id: 'operations', label: 'Operations' },
  { id: 'delivery', label: 'Delivery' },
  { id: 'finance', label: 'Finance' },
]

/** Playback order for the main operational → finance lifecycle. */
export const PLAYBACK_SEQUENCE: string[] = [
  'customer',
  'receiving',
  'shipment',
  'air-load',
  'sea-load',
  'on-the-way',
  'lebanon-arrival',
  'driver-assignment',
  'delivery',
  'collection',
  'accounts',
  'ledger',
  'expenses',
  'load-profit',
  'reports',
]

export const zones: FlowZoneDef[] = [
  { id: 'z-customer', label: 'Customer', department: 'customer', x: 24, y: 48, width: 168, height: 280 },
  { id: 'z-turkey', label: 'Turkey Operations', department: 'turkey', x: 208, y: 48, width: 280, height: 200 },
  { id: 'z-transport', label: 'Transport', department: 'transport', x: 504, y: 32, width: 280, height: 232 },
  { id: 'z-lebanon', label: 'Lebanon Operations', department: 'lebanon', x: 800, y: 48, width: 200, height: 280 },
  { id: 'z-delivery', label: 'Delivery', department: 'delivery', x: 1020, y: 48, width: 236, height: 280 },
  { id: 'z-finance', label: 'Finance', department: 'finance', x: 208, y: 360, width: 1048, height: 320 },
]

export const nodes: FlowNodeDef[] = [
  {
    id: 'customer',
    title: 'Customer',
    department: 'customer',
    roles: ['OWNER', 'ADMIN', 'TURKEY_OPERATIONS', 'LEBANON_OPERATIONS', 'FINANCE'],
    description:
      'Master customer record used across receiving, shipments, deliveries, and accounts. Each customer has a unique code and may hold multi-currency balances that never silently merge.',
    handledBy: 'Turkey Operations (create/update); Lebanon & Finance (read)',
    inputs: ['Name', 'Phone', 'Area', 'Notes', 'Optional offline clientMutationId'],
    systemActions: [
      'Assigns customer code via number sequence',
      'Creates linked customer account(s) when financial activity starts',
      'Supports idempotent offline create via clientMutationId',
    ],
    outputs: ['Active customer profile', 'Reference for receiving and shipments'],
    next: ['Turkey Receiving'],
    relatedModules: ['Turkey Receiving', 'Accounts', 'Customer profile'],
    x: 108,
    y: 140,
    route: '/customers',
    views: ['full', 'operations'],
  },
  {
    id: 'merchants',
    title: 'Merchants & Suppliers',
    shortLabel: 'Merchants',
    department: 'turkey',
    roles: ['OWNER', 'ADMIN', 'TURKEY_OPERATIONS', 'FINANCE'],
    description:
      'Supplier/merchant master data used when goods are received in Turkey. Merchants can have payable accounts separate from customer receivables.',
    handledBy: 'Turkey Operations',
    inputs: ['Merchant name', 'Contact details', 'Status'],
    systemActions: ['Creates merchant code', 'May open a merchant account for payables'],
    outputs: ['Merchant linked to receiving records'],
    next: ['Turkey Receiving'],
    relatedModules: ['Turkey Receiving', 'Accounts', 'Settlements'],
    x: 108,
    y: 280,
    secondary: true,
    route: '/merchants',
    views: ['full', 'operations'],
  },
  {
    id: 'receiving',
    title: 'Turkey Receiving',
    shortLabel: 'Receiving',
    department: 'turkey',
    roles: ['OWNER', 'ADMIN', 'TURKEY_OPERATIONS'],
    description:
      'Records goods received in Turkey before a shipment is created. Tracks weight, parcels, merchant, goods type, and optional goods-payment status — separate from shipping charges.',
    handledBy: 'Turkey Operations',
    inputs: [
      'Customer',
      'Merchant',
      'Goods type',
      'Weight / parcels',
      'Received date',
      'Goods payment status (UNCONFIRMED → PAID)',
    ],
    systemActions: [
      'Generates receiving number',
      'Stores goods payment status independently of shipping receivable',
      'Supports offline create with clientMutationId',
    ],
    outputs: ['Receiving ready for shipment creation'],
    next: ['Shipment'],
    relatedModules: ['Customers', 'Merchants', 'Shipments'],
    x: 300,
    y: 140,
    route: '/turkey-receiving',
    financialNotes: [
      'Goods payment is tracked on the receiving — it is not the shipping collection.',
    ],
    lifecycles: [
      {
        label: 'Receiving status',
        steps: ['RECEIVED', 'WAITING_FOR_SHIPMENT', 'SHIPMENT_CREATED', 'ASSIGNED_TO_LOAD'],
      },
      {
        label: 'Goods payment',
        steps: ['UNCONFIRMED', 'UNPAID', 'PARTIAL', 'PAID'],
        note: 'Separate from shipping PaymentStatus on deliveries.',
      },
    ],
    views: ['full', 'operations'],
  },
  {
    id: 'shipment',
    title: 'Shipment',
    department: 'turkey',
    roles: ['OWNER', 'ADMIN', 'TURKEY_OPERATIONS'],
    description:
      'Creates the shippable unit from receiving data. Captures method (AIR/SEA), weight, parcels, and customer relationship for later load assignment and delivery.',
    handledBy: 'Turkey Operations',
    inputs: ['Customer', 'Receiving', 'Merchant', 'Weight', 'Parcels', 'Shipping method (AIR/SEA)'],
    systemActions: [
      'Generates shipment number',
      'Preserves customer and receiving links',
      'Sets status toward WAITING_FOR_LOAD',
    ],
    outputs: ['Shipment ready for Air or Sea load assignment'],
    next: ['Air Load', 'Sea Load'],
    relatedModules: ['Turkey Receiving', 'Air/Sea Loads'],
    x: 420,
    y: 140,
    route: '/shipments',
    financialNotes: [
      'Final shipping charge is posted later (typically on arrival) as SHIPPING_CHARGE — not as goods payment.',
    ],
    lifecycles: [
      {
        label: 'Shipment status (excerpt)',
        steps: ['RECEIVED', 'WAITING_FOR_LOAD', 'LOADING', 'ON_THE_WAY', 'ARRIVED', 'DELIVERED'],
      },
    ],
    views: ['full', 'operations'],
  },
  {
    id: 'air-load',
    title: 'Air Load',
    department: 'transport',
    roles: ['OWNER', 'ADMIN', 'TURKEY_OPERATIONS'],
    description:
      'Groups AIR shipments into a load for capacity, status progression, expenses, and profit reporting.',
    handledBy: 'Turkey Operations',
    inputs: ['AIR shipments', 'Load reference', 'Capacity notes'],
    systemActions: ['Creates/updates load with method AIR', 'Assigns shipments to the load'],
    outputs: ['Load in PREPARING / LOADING'],
    next: ['On The Way'],
    relatedModules: ['Shipments', 'Expenses', 'Load profit'],
    x: 600,
    y: 88,
    route: '/loads',
    views: ['full', 'operations'],
  },
  {
    id: 'sea-load',
    title: 'Sea Load',
    department: 'transport',
    roles: ['OWNER', 'ADMIN', 'TURKEY_OPERATIONS'],
    description:
      'Same load mechanics as air, for SEA shipments. Currencies and expenses remain load-scoped and are never mixed across currencies.',
    handledBy: 'Turkey Operations',
    inputs: ['SEA shipments', 'Load reference', 'Capacity notes'],
    systemActions: ['Creates/updates load with method SEA', 'Assigns shipments to the load'],
    outputs: ['Load in PREPARING / LOADING'],
    next: ['On The Way'],
    relatedModules: ['Shipments', 'Expenses', 'Load profit'],
    x: 600,
    y: 200,
    route: '/loads',
    views: ['full', 'operations'],
  },
  {
    id: 'on-the-way',
    title: 'On The Way',
    department: 'transport',
    roles: ['OWNER', 'ADMIN', 'TURKEY_OPERATIONS', 'LEBANON_OPERATIONS'],
    description:
      'Load transit status between Turkey departure and Lebanon arrival. Progresses through the load lifecycle without posting collections.',
    handledBy: 'Turkey → Lebanon handoff',
    inputs: ['Load with assigned shipments'],
    systemActions: ['Updates load status to ON_THE_WAY', 'Shipments follow load progression'],
    outputs: ['Load ready for Lebanon arrival processing'],
    next: ['Lebanon Arrival'],
    relatedModules: ['Air/Sea Loads', 'Lebanon Arrival'],
    x: 740,
    y: 140,
    route: '/loads',
    lifecycles: [
      {
        label: 'Load status',
        steps: ['PREPARING', 'LOADING', 'ON_THE_WAY', 'ARRIVED', 'UNLOADING', 'READY_FOR_DELIVERY', 'CLOSED'],
      },
    ],
    views: ['full', 'operations'],
  },
  {
    id: 'lebanon-arrival',
    title: 'Lebanon Arrival',
    shortLabel: 'Arrival',
    department: 'lebanon',
    roles: ['OWNER', 'ADMIN', 'LEBANON_OPERATIONS'],
    description:
      'Processes load arrival in Lebanon. Creates delivery records and posts shipping charges to customer ledgers as SHIPPING_CHARGE — still separate from goods payment.',
    handledBy: 'Lebanon Operations',
    inputs: ['Arrived load', 'Shipments on the load'],
    systemActions: [
      'Marks load ARRIVED',
      'Then Unloading and Ready for Delivery: drivers can be assigned only after Ready for Delivery',
      'Creates delivery rows for shipments',
      'Posts shipping receivable (SHIPPING_CHARGE) per currency rules',
    ],
    outputs: ['Deliveries ready for driver assignment once the load is Ready for Delivery'],
    next: ['Driver Assignment'],
    relatedModules: ['Loads', 'Deliveries', 'Accounts / Ledger'],
    x: 900,
    y: 140,
    route: '/lebanon-arrival',
    financialNotes: [
      'Arrival shipping charge ≠ goods payment on receiving.',
      'Driver collection later ≠ driver delivery cost expense.',
    ],
    views: ['full', 'operations', 'delivery'],
  },
  {
    id: 'driver-assignment',
    title: 'Driver Assignment',
    shortLabel: 'Assign Driver',
    department: 'lebanon',
    roles: ['OWNER', 'ADMIN', 'LEBANON_OPERATIONS'],
    description:
      'Assigns an active driver to deliveries for outbound distribution. Drivers only see their assigned work.',
    handledBy: 'Lebanon Operations',
    inputs: ['Ready deliveries', 'Driver', 'Area'],
    systemActions: ['Sets delivery status to ASSIGNED', 'Links driver to delivery'],
    outputs: ['Delivery ready for dispatch'],
    next: ['Delivery'],
    relatedModules: ['Drivers', 'Deliveries & Collections'],
    x: 900,
    y: 280,
    route: '/drivers',
    views: ['full', 'delivery'],
  },
  {
    id: 'delivery',
    title: 'Delivery',
    department: 'delivery',
    roles: ['OWNER', 'ADMIN', 'LEBANON_OPERATIONS', 'DRIVER'],
    description:
      'Physical delivery to the customer. Supports OUT_FOR_DELIVERY, DELIVERED, and FAILED (with retry). Payment status on the delivery tracks shipping collection, not goods payment.',
    handledBy: 'Lebanon Operations / Driver',
    inputs: ['Assigned delivery', 'Driver actions', 'Failure reason when applicable'],
    systemActions: [
      'Updates DeliveryStatus',
      'Tracks PaymentStatus (UNPAID / PARTIAL / PAID) for shipping receivable',
    ],
    outputs: ['Delivered or failed delivery state'],
    next: ['Collection'],
    relatedModules: ['Collections', 'Accounts'],
    x: 1138,
    y: 140,
    route: '/deliveries',
    lifecycles: [
      {
        label: 'Delivery status',
        steps: ['READY', 'ASSIGNED', 'OUT_FOR_DELIVERY', 'DELIVERED', 'FAILED'],
        note: 'FAILED supports retry without inventing a separate queue.',
      },
      {
        label: 'Shipping payment',
        steps: ['UNPAID', 'PARTIAL', 'PAID'],
      },
    ],
    views: ['full', 'delivery'],
  },
  {
    id: 'collection',
    title: 'Collection',
    department: 'delivery',
    roles: ['OWNER', 'ADMIN', 'LEBANON_OPERATIONS', 'DRIVER', 'FINANCE'],
    description:
      'Records money collected against a delivery’s shipping receivable. Posts COLLECTION ledger entries. Idempotent via clientMutationId. Requires online connection (not offline-queued).',
    handledBy: 'Lebanon Operations / Driver / Finance',
    inputs: ['Delivery', 'Amount', 'Currency (must match account)', 'Reference / notes'],
    systemActions: [
      'Posts COLLECTION to the customer ledger',
      'Updates delivery PaymentStatus',
      'Rejects duplicate retries with the same clientMutationId',
    ],
    outputs: ['Ledger collection entry', 'Updated payment status'],
    next: ['Accounts / Ledger'],
    relatedModules: ['Accounts', 'Ledger', 'Settlements'],
    x: 1138,
    y: 280,
    route: '/deliveries',
    financialNotes: [
      'Collection settles shipping receivable — not goods payment and not driver delivery cost.',
    ],
    views: ['full', 'delivery', 'finance'],
  },
  {
    id: 'accounts',
    title: 'Accounts',
    department: 'finance',
    roles: ['OWNER', 'ADMIN', 'FINANCE'],
    description:
      'Financial accounts for customers, merchants, drivers, employees, and internal books. Each account is single-currency; balances are never combined across currencies.',
    handledBy: 'Finance',
    inputs: ['Entity link', 'Currency', 'Charges / payments / transfers'],
    systemActions: [
      'Maintains per-currency account balances',
      'Supports transfers only between same-currency accounts (atomic paired ledger)',
    ],
    outputs: ['Account balances by currency'],
    next: ['Ledger', 'Settlements', 'Reports'],
    relatedModules: ['Ledger', 'Transfers', 'Settlements'],
    x: 320,
    y: 480,
    route: '/accounts',
    financialNotes: ['Currencies never silently merge.', 'Transfers remain paired and atomic.'],
    views: ['full', 'finance'],
  },
  {
    id: 'ledger',
    title: 'Ledger',
    department: 'finance',
    roles: ['OWNER', 'ADMIN', 'FINANCE'],
    description:
      'Immutable ledger history. Corrections use new adjustment/reversal-style entries (charges, payments, adjustments) — entries are not edited or deleted via the API.',
    handledBy: 'Finance',
    inputs: [
      'SHIPPING_CHARGE',
      'GOODS_CHARGE',
      'COLLECTION',
      'PAYMENT',
      'TRANSFER',
      'EXPENSE',
      'DRIVER_COST',
      'ADVANCE / REPAYMENT',
      'SETTLEMENT',
    ],
    systemActions: [
      'Appends typed ledger entries with running balance',
      'Keeps GOODS_CHARGE distinct from SHIPPING_CHARGE and COLLECTION',
      'Keeps DRIVER_COST distinct from driver collections',
    ],
    outputs: ['Audit-ready ledger history'],
    next: ['Reports', 'Settlements'],
    relatedModules: ['Accounts', 'Collections', 'Expenses'],
    x: 500,
    y: 480,
    route: '/accounts',
    views: ['full', 'finance'],
  },
  {
    id: 'expenses',
    title: 'Expenses / Costs',
    shortLabel: 'Expenses',
    department: 'finance',
    roles: ['OWNER', 'ADMIN', 'FINANCE'],
    description:
      'Operational and load-linked expenses that feed load profit. Driver delivery cost is recorded as DRIVER_COST / expense — not as a collection.',
    handledBy: 'Finance',
    inputs: ['Amount', 'Currency', 'Category', 'Optional load link', 'Description'],
    systemActions: ['Creates expense records', 'May post related ledger impact'],
    outputs: ['Costs available for load profit'],
    next: ['Load Profit'],
    relatedModules: ['Loads', 'Load Profit', 'Reports'],
    x: 680,
    y: 480,
    route: '/expenses',
    financialNotes: ['Driver collection ≠ driver delivery expense.'],
    views: ['full', 'finance'],
  },
  {
    id: 'settlements',
    title: 'Settlements',
    department: 'finance',
    roles: ['OWNER', 'ADMIN', 'FINANCE'],
    description:
      'Reconciles driver collections and similar submitted amounts against accounts. Settlement respects the account’s currency.',
    handledBy: 'Finance',
    inputs: ['Account', 'Amount in account currency', 'Notes'],
    systemActions: ['Creates settlement with ledger linkage', 'Rejects cross-currency mismatch'],
    outputs: ['Settled account activity'],
    next: ['Ledger', 'Reports'],
    relatedModules: ['Accounts', 'Drivers', 'Collections'],
    x: 860,
    y: 480,
    secondary: true,
    route: '/settlements',
    views: ['full', 'finance'],
  },
  {
    id: 'employees',
    title: 'Employees / Advances',
    shortLabel: 'Employees',
    department: 'finance',
    roles: ['OWNER', 'ADMIN', 'FINANCE'],
    description:
      'Employee records with advance and repayment tracking on employee accounts via ADVANCE and REPAYMENT ledger types.',
    handledBy: 'Finance',
    inputs: ['Employee', 'Advance / repayment amounts'],
    systemActions: ['Posts ADVANCE / REPAYMENT entries', 'Tracks outstanding advances'],
    outputs: ['Employee account activity'],
    next: ['Accounts / Ledger'],
    relatedModules: ['Accounts', 'Settlements'],
    x: 1040,
    y: 480,
    secondary: true,
    route: '/employees',
    views: ['full', 'finance'],
  },
  {
    id: 'load-profit',
    title: 'Load Profit',
    department: 'finance',
    roles: ['OWNER', 'ADMIN', 'FINANCE'],
    description:
      'Derived metric: load revenue (shipping-related) minus load expenses. Surfaces in load detail and load-profit reports — not a manually invented figure.',
    handledBy: 'Finance / Reports',
    inputs: ['Load revenue', 'Load-linked expenses'],
    systemActions: ['Computes profit = revenue − expenses per load reporting'],
    outputs: ['Load profit figures for analysis'],
    next: ['Reports'],
    relatedModules: ['Loads', 'Expenses', 'Reports'],
    x: 680,
    y: 600,
    route: '/reports',
    financialNotes: ['Profit derives from actual revenue and expenses — not demo estimates.'],
    views: ['full', 'finance'],
  },
  {
    id: 'reports',
    title: 'Reports',
    department: 'finance',
    roles: ['OWNER', 'ADMIN', 'FINANCE'],
    description:
      'Operational and financial exports: statements, manifests, collection/expense reports, load profit, and document PDFs with Arabic/Latin support.',
    handledBy: 'Finance / Owner',
    inputs: ['Ledger', 'Collections', 'Expenses', 'Load profit', 'Shipments / loads'],
    systemActions: ['Generates XLSX/CSV/PDF from live PostgreSQL data'],
    outputs: ['Downloadable reports and documents'],
    next: [],
    relatedModules: ['Accounts', 'Loads', 'Deliveries'],
    x: 900,
    y: 600,
    route: '/reports',
    views: ['full', 'finance'],
  },
  {
    id: 'settings',
    title: 'Settings',
    department: 'config',
    roles: ['OWNER', 'ADMIN'],
    description:
      'System configuration: areas, goods types, pricing display, numbering (read-only sequences), offline preference, and import job visibility. Historical workbook import remains Phase I.5.',
    handledBy: 'Owner / Admin',
    inputs: ['Reference data updates', 'Offline queue preference'],
    systemActions: ['Persists app settings', 'Does not auto-seed production data'],
    outputs: ['Configured reference data for operations'],
    next: [],
    relatedModules: ['All operational modules'],
    x: 108,
    y: 520,
    secondary: true,
    route: '/settings',
    views: ['full'],
  },
]

export const edges: FlowEdgeDef[] = [
  { id: 'e-cust-recv', from: 'customer', to: 'receiving', kind: 'primary', views: ['full', 'operations'] },
  { id: 'e-merch-recv', from: 'merchants', to: 'receiving', kind: 'secondary', views: ['full', 'operations'] },
  { id: 'e-recv-ship', from: 'receiving', to: 'shipment', kind: 'primary', views: ['full', 'operations'] },
  { id: 'e-ship-air', from: 'shipment', to: 'air-load', kind: 'branch', label: 'AIR', views: ['full', 'operations'] },
  { id: 'e-ship-sea', from: 'shipment', to: 'sea-load', kind: 'branch', label: 'SEA', views: ['full', 'operations'] },
  { id: 'e-air-way', from: 'air-load', to: 'on-the-way', kind: 'primary', views: ['full', 'operations'] },
  { id: 'e-sea-way', from: 'sea-load', to: 'on-the-way', kind: 'primary', views: ['full', 'operations'] },
  { id: 'e-way-arr', from: 'on-the-way', to: 'lebanon-arrival', kind: 'primary', views: ['full', 'operations', 'delivery'] },
  {
    id: 'e-arr-drv',
    from: 'lebanon-arrival',
    to: 'driver-assignment',
    kind: 'primary',
    views: ['full', 'operations', 'delivery'],
  },
  { id: 'e-drv-del', from: 'driver-assignment', to: 'delivery', kind: 'primary', views: ['full', 'delivery'] },
  { id: 'e-del-col', from: 'delivery', to: 'collection', kind: 'primary', views: ['full', 'delivery', 'finance'] },
  { id: 'e-col-acc', from: 'collection', to: 'accounts', kind: 'finance', views: ['full', 'delivery', 'finance'] },
  { id: 'e-acc-led', from: 'accounts', to: 'ledger', kind: 'finance', views: ['full', 'finance'] },
  { id: 'e-arr-led', from: 'lebanon-arrival', to: 'ledger', kind: 'finance', label: 'Shipping charge', views: ['full', 'finance'] },
  { id: 'e-load-exp', from: 'air-load', to: 'expenses', kind: 'finance', views: ['full', 'finance'] },
  { id: 'e-sea-exp', from: 'sea-load', to: 'expenses', kind: 'finance', views: ['full', 'finance'] },
  { id: 'e-exp-profit', from: 'expenses', to: 'load-profit', kind: 'finance', views: ['full', 'finance'] },
  { id: 'e-led-profit', from: 'ledger', to: 'load-profit', kind: 'finance', label: 'Revenue', views: ['full', 'finance'] },
  { id: 'e-profit-rep', from: 'load-profit', to: 'reports', kind: 'finance', views: ['full', 'finance'] },
  { id: 'e-led-rep', from: 'ledger', to: 'reports', kind: 'finance', views: ['full', 'finance'] },
  { id: 'e-col-led', from: 'collection', to: 'ledger', kind: 'finance', views: ['full', 'finance'] },
  { id: 'e-set-acc', from: 'settlements', to: 'accounts', kind: 'secondary', views: ['full', 'finance'] },
  { id: 'e-emp-acc', from: 'employees', to: 'accounts', kind: 'secondary', views: ['full', 'finance'] },
]

export function getNode(id: string): FlowNodeDef | undefined {
  return nodes.find((n) => n.id === id)
}

export function relatedNodeIds(selectedId: string | null): Set<string> {
  if (!selectedId) return new Set()
  const related = new Set<string>([selectedId])
  for (const e of edges) {
    if (e.from === selectedId) related.add(e.to)
    if (e.to === selectedId) related.add(e.from)
  }
  const node = getNode(selectedId)
  if (node) {
    for (const other of nodes) {
      if (other.department === node.department) related.add(other.id)
    }
  }
  return related
}

export function relatedEdgeIds(selectedId: string | null): Set<string> {
  if (!selectedId) return new Set()
  const ids = new Set<string>()
  for (const e of edges) {
    if (e.from === selectedId || e.to === selectedId) ids.add(e.id)
  }
  return ids
}

export function nodesForView(view: FlowView): FlowNodeDef[] {
  if (view === 'full') return nodes
  return nodes.filter((n) => n.views.includes(view))
}

export function edgesForView(view: FlowView): FlowEdgeDef[] {
  if (view === 'full') return edges
  return edges.filter((e) => e.views.includes(view))
}
