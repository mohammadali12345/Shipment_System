import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from 'react'
import {
  seedDeliveries,
  seedDrivers,
} from '../mock/deliverySeed'
import { seedCollections, seedReceivings } from '../mock/receivingSeed'
import {
  seedEmployees,
  seedExpenses,
  seedLedgerEntries,
  seedSettlements,
} from '../mock/financeSeed'
import {
  seedCustomers,
  seedLoads,
  seedMerchants,
  seedShipments,
} from '../mock/seed'
import type {
  AccountSummary,
  AccountType,
  Collection,
  Customer,
  Delivery,
  Driver,
  Employee,
  Expense,
  ExpenseCategory,
  LedgerEntry,
  LedgerMovementType,
  Load,
  Merchant,
  NewCustomerInput,
  NewLoadInput,
  NewReceivingInput,
  NewShipmentInput,
  Receiving,
  Settlement,
  Shipment,
  ShipmentStatus,
} from '../types/entities'
import {
  nextCode,
  nextCollectionNumber,
  nextExpenseNumber,
  nextReceivingNumber,
  todayLabel,
  uuid,
} from '../utils/ids'
import {
  accountStatus,
  balanceLabel,
  computeLedgerTotals,
  getEntriesForAccount,
  lastActivityDate,
} from '../utils/ledger'
import { computePaymentStatus } from '../utils/payment'

export { computePaymentStatus }

interface NewDriverInput {
  code: string
  name: string
  phone: string
  areas: string[]
  status?: Driver['status']
}

interface NewExpenseInput {
  loadId?: string | null
  label: string
  description: string
  amount: number
  category?: ExpenseCategory
}

interface NewEmployeeInput {
  name: string
  phone: string
  role: string
  department: string
}

interface NewMerchantInput {
  name: string
  phone?: string
  type?: string
}

interface RecordPaymentInput {
  accountType: AccountType
  accountId: string
  amount: number
  method?: string
  notes?: string
}

interface AddChargeInput {
  accountType: AccountType
  accountId: string
  amount: number
  description: string
  reference?: string
}

interface RecordSettlementInput {
  accountType: AccountType
  accountId: string
  submittedAmount: number
  notes?: string
}

interface RecordCollectionInput {
  deliveryId: string
  amount: number
  paymentMethod?: string
  notes?: string
}

interface MockDataContextValue {
  customers: Customer[]
  shipments: Shipment[]
  loads: Load[]
  merchants: Merchant[]
  drivers: Driver[]
  deliveries: Delivery[]
  receivings: Receiving[]
  collections: Collection[]
  expenses: Expense[]
  ledgerEntries: LedgerEntry[]
  employees: Employee[]
  settlements: Settlement[]
  addCustomer: (input: NewCustomerInput) => Customer
  updateCustomer: (id: string, updates: Partial<Omit<Customer, 'id'>>) => void
  createReceiving: (input: NewReceivingInput) => Receiving
  createShipmentFromReceiving: (receivingId: string, shippingCharge?: number) => Shipment | null
  addShipment: (input: NewShipmentInput) => Shipment
  assignShipmentsToLoad: (shipmentIds: string[], loadId: string) => void
  addLoad: (input: NewLoadInput) => Load
  addDriver: (input: NewDriverInput) => Driver
  addExpense: (input: NewExpenseInput) => Expense
  addLoadExpense: (input: { loadId: string; label: string; description: string; amount: number }) => Expense
  processLoadArrival: (loadId: string) => Delivery[]
  assignDriverToDeliveries: (deliveryIds: string[], driverId: string) => void
  recordCollection: (input: RecordCollectionInput) => Collection | null
  updateDeliveryStatus: (deliveryId: string, status: Delivery['deliveryStatus']) => void
  closeLoad: (loadId: string) => void
  updateLoadStatus: (loadId: string, status: Load['status']) => void
  recordPayment: (input: RecordPaymentInput) => LedgerEntry
  addCharge: (input: AddChargeInput) => LedgerEntry
  recordSettlement: (input: RecordSettlementInput) => Settlement
  addEmployee: (input: NewEmployeeInput) => Employee
  recordAdvance: (employeeId: string, amount: number, description?: string) => LedgerEntry
  recordRepayment: (employeeId: string, amount: number, description?: string) => LedgerEntry
  addMerchant: (input: NewMerchantInput) => Merchant
  updateMerchant: (id: string, updates: Partial<Omit<Merchant, 'id'>>) => void
  getCustomerById: (id: string) => Customer | undefined
  getShipmentsByCustomerId: (customerId: string) => Shipment[]
  getShipmentsByLoadId: (loadId: string) => Shipment[]
  getLoadById: (id: string) => Load | undefined
  getDriverById: (id: string) => Driver | undefined
  getDeliveriesByDriverId: (driverId: string) => Delivery[]
  getDeliveriesByShipmentId: (shipmentId: string) => Delivery[]
  getDeliveriesByLoadId: (loadId: string) => Delivery[]
  getReceivingsByCustomerId: (customerId: string) => Receiving[]
  getCollectionsByDeliveryId: (deliveryId: string) => Collection[]
  getCollectionsByCustomerId: (customerId: string) => Collection[]
  getExpensesByLoadId: (loadId: string) => Expense[]
  getLedgerForAccount: (accountType: AccountType, accountId: string) => LedgerEntry[]
  getAccountSummary: (accountType: AccountType, accountId: string) => AccountSummary | undefined
  getAllAccountSummaries: () => AccountSummary[]
  getEmployeeById: (id: string) => Employee | undefined
  getMerchantById: (id: string) => Merchant | undefined
  getShipmentsByMerchantId: (merchantId: string) => Shipment[]
  getDashboardMetrics: () => {
    totalCustomers: number
    activeShipments: number
    activeLoads: number
    deliveriesCount: number
    collected: number
    outstanding: number
    totalExpenses: number
    totalRevenue: number
    netProfit: number
  }
}

const MockDataContext = createContext<MockDataContextValue | null>(null)

const ACTIVE_DELIVERY_STATUSES: Delivery['deliveryStatus'][] = [
  'assigned',
  'out-for-delivery',
]

function recalculateLoadStats(load: Load, assignedShipments: Shipment[]): Load {
  const customerIds = new Set(assignedShipments.map((s) => s.customerId))
  return {
    ...load,
    customers: customerIds.size,
    shipments: assignedShipments.length,
    parcels: assignedShipments.reduce((sum, s) => sum + s.parcels, 0),
    weightKg: assignedShipments.reduce((sum, s) => sum + s.weightKg, 0),
  }
}

function recalculateDriverStats(driver: Driver, deliveries: Delivery[]): Driver {
  const driverDeliveries = deliveries.filter((d) => d.driverId === driver.id)
  const assignedCount = driverDeliveries.filter((d) =>
    ACTIVE_DELIVERY_STATUSES.includes(d.deliveryStatus),
  ).length
  const outForDelivery = driverDeliveries.filter(
    (d) => d.deliveryStatus === 'out-for-delivery',
  ).length
  const completedToday = driverDeliveries.filter(
    (d) => d.deliveryStatus === 'delivered',
  ).length
  const toCollect = driverDeliveries.reduce((sum, d) => {
    if (d.deliveryStatus === 'delivered' || d.deliveryStatus === 'failed') return sum
    return sum + Math.max(0, d.amountDue - d.amountCollected)
  }, 0)
  const collected = driverDeliveries.reduce((sum, d) => sum + d.amountCollected, 0)
  return { ...driver, assignedCount, outForDelivery, completedToday, toCollect, collected, balance: collected }
}

function recalculateAllDrivers(drivers: Driver[], deliveries: Delivery[]): Driver[] {
  return drivers.map((driver) => recalculateDriverStats(driver, deliveries))
}

function shipmentStatusForLoad(loadStatus: Load['status']): ShipmentStatus {
  switch (loadStatus) {
    case 'preparing': return 'waiting-for-load'
    case 'loading': return 'loading'
    case 'on-the-way': return 'on-the-way'
    case 'arrived':
    case 'unloading':
    case 'ready-for-delivery':
    case 'closed':
      return 'arrived'
  }
}

export function MockDataProvider({ children }: { children: ReactNode }) {
  const [customers, setCustomers] = useState<Customer[]>(() => seedCustomers.map((c) => ({ ...c })))
  const [shipments, setShipments] = useState<Shipment[]>(() => seedShipments.map((s) => ({ ...s })))
  const [loads, setLoads] = useState<Load[]>(() => seedLoads.map((l) => ({ ...l })))
  const [merchants, setMerchants] = useState<Merchant[]>(() => seedMerchants.map((m) => ({ ...m })))
  const [deliveries, setDeliveries] = useState<Delivery[]>(() => seedDeliveries.map((d) => ({ ...d })))
  const [receivings, setReceivings] = useState<Receiving[]>(() => seedReceivings.map((r) => ({ ...r })))
  const [collections, setCollections] = useState<Collection[]>(() => seedCollections.map((c) => ({ ...c })))
  const [expenses, setExpenses] = useState<Expense[]>(() => seedExpenses.map((e) => ({ ...e })))
  const [ledgerEntries, setLedgerEntries] = useState<LedgerEntry[]>(() => seedLedgerEntries.map((e) => ({ ...e })))
  const [employees, setEmployees] = useState<Employee[]>(() => seedEmployees.map((e) => ({ ...e })))
  const [settlements, setSettlements] = useState<Settlement[]>(() => seedSettlements.map((s) => ({ ...s })))
  const [drivers, setDrivers] = useState<Driver[]>(() =>
    recalculateAllDrivers(seedDrivers.map((d) => ({ ...d })), seedDeliveries.map((d) => ({ ...d }))),
  )

  const syncDriverStats = useCallback((nextDeliveries: Delivery[]) => {
    setDrivers((prev) => recalculateAllDrivers(prev, nextDeliveries))
  }, [])

  const syncCustomerBalances = useCallback((entries: LedgerEntry[]) => {
    setCustomers((prev) =>
      prev.map((c) => {
        const accountEntries = getEntriesForAccount(entries, 'customer', c.id)
        const { balance } = computeLedgerTotals(accountEntries)
        const status: Customer['status'] =
          balance > 0 ? 'outstanding' : c.status === 'inactive' ? 'inactive' : 'active'
        return {
          ...c,
          balance,
          status,
          lastActivity: lastActivityDate(accountEntries) || c.lastActivity,
        }
      }),
    )
  }, [])

  const appendLedgerEntry = useCallback(
    (entry: Omit<LedgerEntry, 'id'>) => {
      const full: LedgerEntry = { ...entry, id: `led-${crypto.randomUUID().slice(0, 8)}` }
      setLedgerEntries((prev) => {
        const next = [...prev, full]
        syncCustomerBalances(next)
        return next
      })
      return full
    },
    [syncCustomerBalances],
  )

  const getCustomerById = useCallback((id: string) => customers.find((c) => c.id === id), [customers])
  const getShipmentsByCustomerId = useCallback((customerId: string) => shipments.filter((s) => s.customerId === customerId), [shipments])
  const getShipmentsByLoadId = useCallback((loadId: string) => shipments.filter((s) => s.loadId === loadId), [shipments])
  const getLoadById = useCallback((id: string) => loads.find((l) => l.id === id), [loads])
  const getDriverById = useCallback((id: string) => drivers.find((d) => d.id === id), [drivers])
  const getDeliveriesByDriverId = useCallback((driverId: string) => deliveries.filter((d) => d.driverId === driverId), [deliveries])
  const getDeliveriesByShipmentId = useCallback((shipmentId: string) => deliveries.filter((d) => d.shipmentId === shipmentId), [deliveries])
  const getDeliveriesByLoadId = useCallback((loadId: string) => deliveries.filter((d) => d.loadId === loadId), [deliveries])
  const getExpensesByLoadId = useCallback((loadId: string) => expenses.filter((e) => e.loadId === loadId), [expenses])
  const getLedgerForAccount = useCallback(
    (accountType: AccountType, accountId: string) => getEntriesForAccount(ledgerEntries, accountType, accountId),
    [ledgerEntries],
  )
  const getEmployeeById = useCallback((id: string) => employees.find((e) => e.id === id), [employees])
  const getMerchantById = useCallback((id: string) => merchants.find((m) => m.id === id), [merchants])
  const getShipmentsByMerchantId = useCallback((merchantId: string) => shipments.filter((s) => s.merchantId === merchantId), [shipments])
  const getReceivingsByCustomerId = useCallback((customerId: string) => receivings.filter((r) => r.customerId === customerId), [receivings])
  const getCollectionsByDeliveryId = useCallback((deliveryId: string) => collections.filter((c) => c.deliveryId === deliveryId), [collections])
  const getCollectionsByCustomerId = useCallback((customerId: string) => collections.filter((c) => c.customerId === customerId), [collections])

  const syncCustomerActiveShipments = useCallback((nextShipments: Shipment[]) => {
    setCustomers((prev) =>
      prev.map((c) => ({
        ...c,
        activeShipments: nextShipments.filter(
          (s) => s.customerId === c.id && s.status !== 'arrived',
        ).length,
      })),
    )
  }, [])

  const getDashboardMetrics = useCallback(() => {
    const activeShipments = shipments.filter((s) => !['arrived'].includes(s.status) || deliveries.some((d) => d.shipmentId === s.id && d.deliveryStatus !== 'delivered')).length
    const activeLoads = loads.filter((l) => l.status !== 'closed').length
    const collected = collections.reduce((s, c) => s + c.amount, 0)
    const outstanding = customers.reduce((s, c) => s + Math.max(0, c.balance), 0)
    const totalExpenses = expenses.reduce((s, e) => s + e.amount, 0)
    const totalRevenue = loads.reduce((s, l) => s + l.revenue, 0)
    return {
      totalCustomers: customers.length,
      activeShipments,
      activeLoads,
      deliveriesCount: deliveries.length,
      collected,
      outstanding,
      totalExpenses,
      totalRevenue,
      netProfit: totalRevenue - totalExpenses,
    }
  }, [customers, shipments, loads, deliveries, collections, expenses])

  const buildAccountSummary = useCallback(
    (accountType: AccountType, accountId: string, name: string, code: string, phone: string): AccountSummary => {
      const entries = getEntriesForAccount(ledgerEntries, accountType, accountId)
      const { totalDebit, totalCredit, balance } = computeLedgerTotals(entries)
      return {
        accountType,
        accountId,
        name,
        code,
        phone,
        totalDebit,
        totalCredit,
        balance,
        lastActivity: lastActivityDate(entries),
        status: accountStatus(accountType, balance),
        balanceLabel: balanceLabel(accountType, balance),
      }
    },
    [ledgerEntries],
  )

  const getAccountSummary = useCallback(
    (accountType: AccountType, accountId: string): AccountSummary | undefined => {
      switch (accountType) {
        case 'customer': {
          const c = customers.find((x) => x.id === accountId)
          return c ? buildAccountSummary('customer', accountId, c.name, c.code, c.phone) : undefined
        }
        case 'merchant': {
          const m = merchants.find((x) => x.id === accountId)
          return m ? buildAccountSummary('merchant', accountId, m.name, m.code, m.phone ?? '—') : undefined
        }
        case 'driver': {
          const d = drivers.find((x) => x.id === accountId)
          return d ? buildAccountSummary('driver', accountId, d.name, d.code, d.phone) : undefined
        }
        case 'employee': {
          const e = employees.find((x) => x.id === accountId)
          return e ? buildAccountSummary('employee', accountId, e.name, e.code, e.phone) : undefined
        }
      }
    },
    [customers, merchants, drivers, employees, buildAccountSummary],
  )

  const getAllAccountSummaries = useCallback((): AccountSummary[] => {
    const summaries: AccountSummary[] = []
    customers.forEach((c) => summaries.push(buildAccountSummary('customer', c.id, c.name, c.code, c.phone)))
    merchants.forEach((m) => summaries.push(buildAccountSummary('merchant', m.id, m.name, m.code, m.phone ?? '—')))
    drivers.forEach((d) => summaries.push(buildAccountSummary('driver', d.id, d.name, d.code, d.phone)))
    employees.forEach((e) => summaries.push(buildAccountSummary('employee', e.id, e.name, e.code, e.phone)))
    return summaries
  }, [customers, merchants, drivers, employees, buildAccountSummary])

  const addCustomer = useCallback((input: NewCustomerInput): Customer => {
    const customer: Customer = { ...input, id: `cust-${crypto.randomUUID().slice(0, 8)}` }
    setCustomers((prev) => [customer, ...prev])
    return customer
  }, [])

  const updateCustomer = useCallback((id: string, updates: Partial<Omit<Customer, 'id'>>) => {
    const { balance: _b, ...safeUpdates } = updates
    setCustomers((prev) => prev.map((c) => (c.id === id ? { ...c, ...safeUpdates } : c)))
  }, [])

  const addShipment = useCallback((input: NewShipmentInput): Shipment => {
    const shipment: Shipment = { ...input, id: uuid('shp'), number: input.number || nextCode('SHP-', 'shipment', 5) }
    setShipments((prev) => {
      const next = [shipment, ...prev]
      syncCustomerActiveShipments(next)
      return next
    })
    if (input.shippingCharge && input.shippingCharge > 0) {
      appendLedgerEntry({
        accountType: 'customer',
        accountId: input.customerId,
        movementType: 'shipping-charge',
        debit: input.shippingCharge,
        credit: 0,
        description: `${shipment.number} shipping charge`,
        reference: shipment.number,
        date: todayLabel(),
      })
    }
    return shipment
  }, [appendLedgerEntry, syncCustomerActiveShipments])

  const createReceiving = useCallback((input: NewReceivingInput): Receiving => {
    const receiving: Receiving = {
      ...input,
      id: uuid('rcv'),
      number: nextReceivingNumber(),
      status: 'received',
      shipmentId: null,
    }
    setReceivings((prev) => [receiving, ...prev])
    return receiving
  }, [])

  const createShipmentFromReceiving = useCallback((receivingId: string, shippingCharge = 0): Shipment | null => {
    const receiving = receivings.find((r) => r.id === receivingId)
    if (!receiving || receiving.shipmentId) return null
    const customer = customers.find((c) => c.id === receiving.customerId)
    const shipment = addShipment({
      number: nextCode('SHP-', 'shipment', 5),
      customerId: receiving.customerId,
      goodsType: receiving.goodsType,
      merchantId: receiving.merchantId,
      parcels: receiving.parcels,
      pieces: receiving.pieces,
      weightKg: receiving.weightKg,
      method: 'Air',
      loadId: null,
      receivedDate: receiving.receivedDate,
      status: 'received',
      shippingCharge: shippingCharge || Math.round(receiving.weightKg * 4.5),
    })
    setReceivings((prev) =>
      prev.map((r) =>
        r.id === receivingId
          ? { ...r, status: 'shipment-created', shipmentId: shipment.id }
          : r,
      ),
    )
    if (customer) {
      updateCustomer(receiving.customerId, { lastActivity: todayLabel() })
    }
    return shipment
  }, [receivings, customers, addShipment, updateCustomer])

  const addLoad = useCallback((input: NewLoadInput): Load => {
    const prefix = input.method === 'Air' ? 'AIR' : 'SEA'
    const sequence = String(Math.floor(Math.random() * 9000) + 1000)
    const load: Load = { ...input, profit: input.profit ?? input.revenue - input.expenses, id: `${prefix}-${sequence}` }
    setLoads((prev) => [load, ...prev])
    return load
  }, [])

  const addDriver = useCallback((input: NewDriverInput): Driver => {
    const driver: Driver = {
      ...input,
      id: `drv-${crypto.randomUUID().slice(0, 8)}`,
      status: input.status ?? 'active',
      assignedCount: 0, outForDelivery: 0, completedToday: 0, toCollect: 0, collected: 0, balance: 0,
    }
    setDrivers((prev) => [driver, ...prev])
    return driver
  }, [])

  const addExpense = useCallback((input: NewExpenseInput): Expense => {
    const expense: Expense = {
      id: `exp-${crypto.randomUUID().slice(0, 8)}`,
      expenseNumber: nextExpenseNumber(),
      loadId: input.loadId ?? null,
      label: input.label,
      description: input.description,
      amount: input.amount,
      category: input.category ?? (input.loadId ? 'load' : 'operating'),
      date: todayLabel(),
      recordedBy: 'Owner Admin',
    }
    setExpenses((prev) => [...prev, expense])
    if (input.loadId) {
      setLoads((prev) =>
        prev.map((load) => {
          if (load.id !== input.loadId) return load
          const total = load.expenses + input.amount
          return { ...load, expenses: total, profit: load.revenue - total }
        }),
      )
    }
    return expense
  }, [])

  const addLoadExpense = useCallback(
    (input: { loadId: string; label: string; description: string; amount: number }) =>
      addExpense({ ...input, loadId: input.loadId, category: 'load' }),
    [addExpense],
  )

  const processLoadArrival = useCallback((loadId: string): Delivery[] => {
    const loadShipments = shipments.filter((s) => s.loadId === loadId)
    const newDeliveries: Delivery[] = []
    loadShipments.forEach((shipment) => {
      if (deliveries.some((d) => d.shipmentId === shipment.id)) return
      const customer = customers.find((c) => c.id === shipment.customerId)
      newDeliveries.push({
        id: uuid('del'),
        shipmentId: shipment.id,
        customerId: shipment.customerId,
        loadId,
        area: customer?.area ?? 'Beirut',
        deliveryStatus: 'ready',
        paymentStatus: computePaymentStatus(shipment.shippingCharge ?? 0, 0),
        driverId: null,
        amountDue: shipment.shippingCharge ?? 0,
        amountCollected: 0,
        arrivedDate: todayLabel(),
      })
    })
    setLoads((prev) => prev.map((l) => (l.id === loadId ? { ...l, status: 'arrived', arrival: todayLabel() } : l)))
    setShipments((prev) =>
      prev.map((s) => (s.loadId === loadId ? { ...s, status: 'arrived' } : s)),
    )
    if (newDeliveries.length > 0) {
      setDeliveries((prev) => {
        const next = [...prev, ...newDeliveries]
        syncDriverStats(next)
        return next
      })
    }
    return newDeliveries
  }, [shipments, deliveries, customers, syncDriverStats])

  const assignDriverToDeliveries = useCallback(
    (deliveryIds: string[], driverId: string) => {
      setDeliveries((prev) => {
        const next = prev.map((delivery) => {
          if (!deliveryIds.includes(delivery.id)) return delivery
          const nextStatus = delivery.deliveryStatus === 'ready' ? 'assigned' : delivery.deliveryStatus
          return { ...delivery, driverId, deliveryStatus: nextStatus }
        })
        syncDriverStats(next)
        return next
      })
    },
    [syncDriverStats],
  )

  const recordCollection = useCallback(
    (input: RecordCollectionInput): Collection | null => {
      const delivery = deliveries.find((d) => d.id === input.deliveryId)
      if (!delivery) return null
      const remaining = delivery.amountDue - delivery.amountCollected
      if (input.amount <= 0 || input.amount > remaining) return null

      const collection: Collection = {
        id: uuid('col'),
        number: nextCollectionNumber(),
        deliveryId: delivery.id,
        shipmentId: delivery.shipmentId,
        customerId: delivery.customerId,
        driverId: delivery.driverId,
        amount: input.amount,
        currency: 'USD',
        date: todayLabel(),
        paymentMethod: input.paymentMethod ?? 'Cash',
        reference: delivery.shipmentId,
        notes: input.notes ?? '',
      }

      setCollections((prev) => [collection, ...prev])
      setDeliveries((prev) => {
        const next = prev.map((d) => {
          if (d.id !== input.deliveryId) return d
          const amountCollected = d.amountCollected + input.amount
          return {
            ...d,
            amountCollected,
            paymentStatus: computePaymentStatus(d.amountDue, amountCollected),
          }
        })
        syncDriverStats(next)
        return next
      })

      appendLedgerEntry({
        accountType: 'customer',
        accountId: delivery.customerId,
        movementType: 'payment',
        debit: 0,
        credit: input.amount,
        description: `Collection ${collection.number}`,
        reference: delivery.shipmentId,
        date: todayLabel(),
      })

      if (delivery.driverId) {
        appendLedgerEntry({
          accountType: 'driver',
          accountId: delivery.driverId,
          movementType: 'collection',
          debit: input.amount,
          credit: 0,
          description: `Collection ${collection.number}`,
          reference: delivery.shipmentId,
          date: todayLabel(),
        })
      }

      return collection
    },
    [deliveries, syncDriverStats, appendLedgerEntry],
  )

  const closeLoad = useCallback((loadId: string) => {
    setLoads((prev) =>
      prev.map((l) => (l.id === loadId ? { ...l, status: 'closed', closedStatus: true } : l)),
    )
    setShipments((prev) =>
      prev.map((s) => (s.loadId === loadId ? { ...s, status: 'arrived' } : s)),
    )
  }, [])

  const updateDeliveryStatus = useCallback(
    (deliveryId: string, status: Delivery['deliveryStatus']) => {
      setDeliveries((prev) => {
        const next = prev.map((d) => (d.id === deliveryId ? { ...d, deliveryStatus: status } : d))
        syncDriverStats(next)
        return next
      })
    },
    [syncDriverStats],
  )

  const recordPayment = useCallback(
    (input: RecordPaymentInput): LedgerEntry => {
      return appendLedgerEntry({
        accountType: input.accountType,
        accountId: input.accountId,
        movementType: 'payment',
        debit: 0,
        credit: input.amount,
        description: input.notes ?? `Payment received${input.method ? ` (${input.method})` : ''}`,
        date: todayLabel(),
      })
    },
    [appendLedgerEntry],
  )

  const addCharge = useCallback(
    (input: AddChargeInput): LedgerEntry => {
      const movementType: LedgerMovementType =
        input.accountType === 'employee' ? 'advance' : 'additional-fee'
      return appendLedgerEntry({
        accountType: input.accountType,
        accountId: input.accountId,
        movementType,
        debit: input.amount,
        credit: 0,
        description: input.description,
        reference: input.reference,
        date: todayLabel(),
      })
    },
    [appendLedgerEntry],
  )

  const recordSettlement = useCallback(
    (input: RecordSettlementInput): Settlement => {
      const summary = getAccountSummary(input.accountType, input.accountId)
      const systemBalance = summary?.balance ?? 0
      const difference = systemBalance - input.submittedAmount
      const status: Settlement['status'] =
        difference === 0 ? 'matched' : 'difference'

      const settlement: Settlement = {
        id: `set-${crypto.randomUUID().slice(0, 8)}`,
        accountType: input.accountType,
        accountId: input.accountId,
        accountName: summary?.name ?? '',
        accountCode: summary?.code ?? '',
        systemBalance,
        submittedAmount: input.submittedAmount,
        difference,
        status,
        notes: input.notes,
        date: todayLabel(),
      }

      setSettlements((prev) => [settlement, ...prev])

      if (input.submittedAmount > 0) {
        appendLedgerEntry({
          accountType: input.accountType,
          accountId: input.accountId,
          movementType: 'settlement',
          debit: 0,
          credit: input.submittedAmount,
          description: input.notes ?? 'Account settlement',
          date: todayLabel(),
        })
      }

      return settlement
    },
    [getAccountSummary, appendLedgerEntry],
  )

  const addEmployee = useCallback((input: NewEmployeeInput): Employee => {
    const code = `EMP-${String(Math.floor(Math.random() * 900) + 100)}`
    const employee: Employee = {
      ...input,
      id: `emp-${crypto.randomUUID().slice(0, 8)}`,
      code,
      status: 'active',
      hireDate: todayLabel(),
    }
    setEmployees((prev) => [employee, ...prev])
    return employee
  }, [])

  const recordAdvance = useCallback(
    (employeeId: string, amount: number, description = 'Salary advance') =>
      appendLedgerEntry({
        accountType: 'employee',
        accountId: employeeId,
        movementType: 'advance',
        debit: amount,
        credit: 0,
        description,
        date: todayLabel(),
      }),
    [appendLedgerEntry],
  )

  const recordRepayment = useCallback(
    (employeeId: string, amount: number, description = 'Advance repayment') =>
      appendLedgerEntry({
        accountType: 'employee',
        accountId: employeeId,
        movementType: 'repayment',
        debit: 0,
        credit: amount,
        description,
        date: todayLabel(),
      }),
    [appendLedgerEntry],
  )

  const addMerchant = useCallback((input: NewMerchantInput): Merchant => {
    const code = `M-${String(Math.floor(Math.random() * 900) + 100)}`
    const merchant: Merchant = {
      id: `merch-${crypto.randomUUID().slice(0, 8)}`,
      code,
      name: input.name,
      phone: input.phone ?? '—',
      type: input.type ?? 'Supplier',
      status: 'active',
    }
    setMerchants((prev) => [merchant, ...prev])
    return merchant
  }, [])

  const updateMerchant = useCallback((id: string, updates: Partial<Omit<Merchant, 'id'>>) => {
    setMerchants((prev) => prev.map((m) => (m.id === id ? { ...m, ...updates } : m)))
  }, [])

  const updateLoadStatus = useCallback((loadId: string, status: Load['status']) => {
    const nextShipmentStatus = shipmentStatusForLoad(status)
    setLoads((prev) => prev.map((load) => (load.id === loadId ? { ...load, status } : load)))
    setShipments((prev) =>
      prev.map((shipment) =>
        shipment.loadId === loadId ? { ...shipment, status: nextShipmentStatus } : shipment,
      ),
    )
  }, [])

  const assignShipmentsToLoad = useCallback(
    (shipmentIds: string[], loadId: string) => {
      const load = loads.find((l) => l.id === loadId)
      if (!load) return
      const nextStatus = shipmentStatusForLoad(load.status)
      setShipments((prev) => {
        const updated = prev.map((s) =>
          shipmentIds.includes(s.id) ? { ...s, loadId, status: nextStatus } : s,
        )
        setLoads((prevLoads) =>
          prevLoads.map((l) => {
            if (l.id !== loadId) return l
            return recalculateLoadStats(l, updated.filter((s) => s.loadId === loadId))
          }),
        )
        return updated
      })
    },
    [loads],
  )

  const value = useMemo(
    () => ({
      customers, shipments, loads, merchants, drivers, deliveries, receivings, collections, expenses,
      ledgerEntries, employees, settlements,
      addCustomer, updateCustomer, createReceiving, createShipmentFromReceiving, addShipment,
      assignShipmentsToLoad, addLoad, addDriver, addExpense, addLoadExpense, processLoadArrival,
      assignDriverToDeliveries, recordCollection, updateDeliveryStatus, closeLoad, updateLoadStatus,
      recordPayment, addCharge, recordSettlement, addEmployee, recordAdvance, recordRepayment,
      addMerchant, updateMerchant,
      getCustomerById, getShipmentsByCustomerId, getShipmentsByLoadId, getLoadById, getDriverById,
      getDeliveriesByDriverId, getDeliveriesByShipmentId, getDeliveriesByLoadId,
      getReceivingsByCustomerId, getCollectionsByDeliveryId, getCollectionsByCustomerId,
      getExpensesByLoadId, getLedgerForAccount, getAccountSummary, getAllAccountSummaries,
      getEmployeeById, getMerchantById, getShipmentsByMerchantId, getDashboardMetrics,
    }),
    [
      customers, shipments, loads, merchants, drivers, deliveries, receivings, collections, expenses,
      ledgerEntries, employees, settlements,
      addCustomer, updateCustomer, createReceiving, createShipmentFromReceiving, addShipment,
      assignShipmentsToLoad, addLoad, addDriver, addExpense, addLoadExpense, processLoadArrival,
      assignDriverToDeliveries, recordCollection, updateDeliveryStatus, closeLoad, updateLoadStatus,
      recordPayment, addCharge, recordSettlement, addEmployee, recordAdvance, recordRepayment,
      addMerchant, updateMerchant,
      getCustomerById, getShipmentsByCustomerId, getShipmentsByLoadId, getLoadById, getDriverById,
      getDeliveriesByDriverId, getDeliveriesByShipmentId, getDeliveriesByLoadId,
      getReceivingsByCustomerId, getCollectionsByDeliveryId, getCollectionsByCustomerId,
      getExpensesByLoadId, getLedgerForAccount, getAccountSummary, getAllAccountSummaries,
      getEmployeeById, getMerchantById, getShipmentsByMerchantId, getDashboardMetrics,
    ],
  )

  return <MockDataContext.Provider value={value}>{children}</MockDataContext.Provider>
}

export function useMockData() {
  const ctx = useContext(MockDataContext)
  if (!ctx) throw new Error('useMockData must be used within MockDataProvider')
  return ctx
}
