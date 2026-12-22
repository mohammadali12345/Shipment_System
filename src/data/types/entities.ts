import type { CustomerMoneyRow } from '../../api/operationsFlow'
export type CustomerStatus = 'active' | 'inactive' | 'outstanding' | 'on-hold' | 'blocked'

export interface Customer {
  id: string
  code: string
  name: string
  phone: string
  area: string
  activeShipments: number
  balance: number
  money?: CustomerMoneyRow[] | null
  orders?: { total: number; open: number } | null
  lastActivity: string
  /** DD/MM/YYYY: the day the customer was created. */
  created?: string
  status: CustomerStatus
}

export interface Merchant {
  id: string
  code: string
  name: string
  phone?: string
  type?: string
  status?: 'active' | 'inactive'
}

export type ShipmentMethod = 'Air' | 'Sea' | 'Land'

export type ShipmentStatus =
  | 'received'
  | 'waiting-for-load'
  | 'on-the-way'
  | 'loading'
  | 'arrived'

export interface Shipment {
  id: string
  number: string
  customerId: string
  goodsType: string
  merchantId: string
  parcels: number
  pieces: number
  weightKg: number
  method: ShipmentMethod
  loadId: string | null
  receivedDate: string
  status: ShipmentStatus
  shippingCharge?: number
}

export type LoadStatus = 'preparing' | 'loading' | 'on-the-way' | 'arrived' | 'unloading' | 'ready-for-delivery' | 'closed'

export interface Load {
  id: string
  method: ShipmentMethod
  status: LoadStatus
  customers: number
  shipments: number
  parcels: number
  weightKg: number
  departure: string | null
  arrival: string | null
  revenue: number
  expenses: number
  profit: number
  capacityKg: number
  reference?: string
  airportOrPort?: string
  closedStatus?: boolean
}

export type DriverStatus = 'active' | 'unavailable' | 'off-duty'

export interface Driver {
  id: string
  code: string
  name: string
  phone: string
  areas: string[]
  assignedCount: number
  outForDelivery: number
  completedToday: number
  toCollect: number
  collected: number
  status: DriverStatus
  balance: number
}

export type DeliveryStatus =
  | 'ready'
  | 'assigned'
  | 'out-for-delivery'
  | 'delivered'
  | 'failed'

export type ReceivingStatus =
  | 'incomplete'
  | 'received'
  | 'waiting-for-shipment'
  | 'shipment-created'
  | 'assigned-to-load'

export interface Receiving {
  id: string
  number: string
  customerId: string
  merchantId: string
  goodsType: string
  description: string
  parcels: number
  pieces: number
  weightKg: number
  packageNumber: string
  reference: string
  goodsValue: number
  paymentConfirmed: boolean
  receivedDate: string
  notes: string
  status: ReceivingStatus
  shipmentId: string | null
}

export interface Collection {
  id: string
  number: string
  deliveryId: string
  shipmentId: string
  customerId: string
  driverId: string | null
  amount: number
  currency: string
  date: string
  paymentMethod: string
  reference: string
  notes: string
}

export type PaymentStatus = 'unpaid' | 'partial' | 'paid'

export interface Delivery {
  id: string
  shipmentId: string
  customerId: string
  loadId: string | null
  area: string
  deliveryStatus: DeliveryStatus
  paymentStatus: PaymentStatus
  driverId: string | null
  amountDue: number
  amountCollected: number
  arrivedDate: string
}

export type ExpenseCategory = 'load' | 'operating' | 'customs' | 'transport' | 'handling' | 'other'

export interface Expense {
  id: string
  expenseNumber: string
  loadId: string | null
  label: string
  description: string
  amount: number
  category: ExpenseCategory
  date: string
  recordedBy: string
}

/** @deprecated Use Expense — kept for backward compatibility */
export type LoadExpense = Expense

export type AccountType = 'customer' | 'merchant' | 'driver' | 'employee'

export type LedgerMovementType =
  | 'shipping-charge'
  | 'payment'
  | 'collection'
  | 'additional-fee'
  | 'expense'
  | 'advance'
  | 'repayment'
  | 'settlement'
  | 'transfer'
  | 'adjustment'

export interface LedgerEntry {
  id: string
  accountType: AccountType
  accountId: string
  movementType: LedgerMovementType
  debit: number
  credit: number
  description: string
  reference?: string
  date: string
}

export interface AccountSummary {
  accountType: AccountType
  accountId: string
  name: string
  code: string
  phone: string
  totalDebit: number
  totalCredit: number
  balance: number
  lastActivity: string
  status: 'open' | 'outstanding' | 'settled'
  balanceLabel: string
}

export type SettlementStatus = 'matched' | 'difference' | 'pending'

export interface Settlement {
  id: string
  accountType: AccountType
  accountId: string
  accountName: string
  accountCode: string
  systemBalance: number
  submittedAmount: number
  difference: number
  status: SettlementStatus
  notes?: string
  date: string
}

export type EmployeeStatus = 'active' | 'inactive'

export interface Employee {
  id: string
  code: string
  name: string
  phone: string
  role: string
  department: string
  status: EmployeeStatus
  hireDate: string
}

export type NewCustomerInput = Omit<Customer, 'id'>

export type NewShipmentInput = Omit<Shipment, 'id'>

export type NewReceivingInput = Omit<Receiving, 'id' | 'number' | 'status' | 'shipmentId'>

export type NewCollectionInput = Omit<Collection, 'id' | 'number' | 'date'>

export type NewLoadInput = Omit<Load, 'id' | 'profit'> & { profit?: number }
