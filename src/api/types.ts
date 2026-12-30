import type { CustomerMoneyRow } from './operationsFlow'
import type { Permission } from '../auth/permissions'

export interface PaginationMeta {
  page: number
  pageSize: number
  total: number
  totalPages: number
}

export interface PaginatedResponse<T> {
  data: T[]
  pagination: PaginationMeta
  summary?: Record<string, unknown>
}

export interface CustomerListSummary {
  outstandingCustomerCount: number
  outstandingByCurrency: Array<{ code: string; amount: string }>
  activeCustomers: number
}

export interface ApiUser {
  id: string
  email: string
  name: string
  role: 'OWNER' | 'ADMIN' | 'TURKEY_OPERATIONS' | 'LEBANON_OPERATIONS' | 'FINANCE' | 'DRIVER' | 'CUSTOMER'
  driverId?: string | null
  customerId?: string | null
  active?: boolean
  permissions?: Permission[]
  lastLoginAt?: string | null
  createdAt?: string
  mustChangePassword?: boolean
}

export interface ApiCurrency {
  id: string
  code: string
  name: string
  symbol?: string | null
  active?: boolean
}

export interface ApiArea {
  id: string
  name: string
  active: boolean
  sortOrder: number
}

export interface ApiMerchant {
  id?: string
  code?: string
  name: string
  active?: boolean
}

export interface ApiGoodsType {
  id: string
  name: string
  active: boolean
}

export interface CurrencyAmount {
  currencyId: string
  code: string
  amount: string
}

export interface CurrencyBalance {
  currencyId: string
  code: string
  debit: string
  credit: string
  balance: string
}

export type CustomerStatus = 'ACTIVE' | 'INACTIVE' | 'ON_HOLD' | 'BLOCKED'
export type PaymentRule = 'PAY_BEFORE_RELEASE' | 'PAY_ON_DELIVERY' | 'PAY_LATER' | 'PARTIAL_ALLOWED'

export interface ApiCustomerListItem {
  id: string
  code: string
  name: string
  companyName?: string | null
  phone: string
  secondaryPhone?: string | null
  whatsApp?: string | null
  email?: string | null
  address?: string | null
  city?: string | null
  country?: string | null
  locationNotes?: string | null
  areaId?: string | null
  area?: ApiArea | null
  defaultCurrencyId?: string | null
  defaultCurrency?: ApiCurrency | null
  preferredShippingMethod?: 'AIR' | 'SEA' | 'LAND' | null
  paymentTerms?: string | null
  goodsPaymentArrangement?: 'FULL_PAYMENT' | 'DEPOSIT_PARTIAL' | 'CREDIT_DEBT' | null
  airShippingRatePerKg?: string | null
  seaShippingRatePerKg?: string | null
  landShippingRatePerKg?: string | null
  notes?: string | null
  internalNotes?: string | null
  status: CustomerStatus
  statusReason?: string | null
  paymentRule?: PaymentRule
  creditLimit?: string | null
  paymentDueDays?: number | null
  createdAt: string
  updatedAt: string
  createdBy?: { id: string; name: string } | null
  balance?: string
  activeShipments?: number
  /** The customer's money per currency; null for people who may not see it. */
  money?: CustomerMoneyRow[] | null
  orders?: { total: number; open: number }
}

export interface ApiCustomerDetail extends ApiCustomerListItem {
  account?: { id: string; currencyId: string; currency: ApiCurrency } | null
  usualMerchant?: ApiMerchant | null
  summary: {
    activeShipments: number
    totalWeightKg: string
    shippingDueByCurrency: CurrencyAmount[]
    collectedByCurrency: CurrencyAmount[]
    balancesByCurrency: CurrencyBalance[]
  }
  shipments: ApiShipmentListItem[]
  deliveries: Array<{
    id: string
    deliveryNumber?: string | null
    deliveryStatus: string
    paymentStatus: string
    amountDue: string
    amountCollected: string
    remaining: string
    /** Shipping paid at the office counted toward this delivery (P0-2). */
    officeCredit?: string
    /** Deposit / customer credit counted toward this delivery. */
    depositCredit?: string
    /** What is still to collect at the door. */
    remainingAtDoor?: string
    currency: ApiCurrency
    createdAt: string
    driver?: { id: string; name: string } | null
    shipment?: { shipmentNumber: string } | null
  }>
  collections: Array<{
    id: string
    amount: string
    currency: ApiCurrency
    collectedAt: string
  }>
  merchantsUsed: ApiMerchant[]
  accountSummaries: Array<{
    accountId: string
    currency: ApiCurrency
    debit: string
    credit: string
    balance: string
  }>
  balancesByCurrency: CurrencyBalance[]
  ledgerEntries: Array<{
    id: string
    entryNumber: string
    type: string
    description: string
    debit: string
    credit: string
    runningBalance: string
    occurredAt: string
    reference?: string | null
    currency: ApiCurrency
  }>
  receivings?: Array<{
    id: string
    receivingNumber: string
    status: string
    receivedAt: string
    weightKg: string
    merchant?: { id: string; code: string; name: string }
    goodsType?: { id: string; name: string }
    /** Customer 360: a carton shared with other customers (this customer's own lines only). */
    sharedCarton?: boolean
  }>
  /** Customer credit not yet used, per currency (finance-sensitive). */
  unusedCredit?: Array<{ currencyId: string; amount: string }>
  pendingReceivings?: Array<{
    id: string
    receivingNumber: string
    status: string
    receivedAt: string
    weightKg: string
    parcels?: number
    merchant?: { id: string; code: string; name: string }
    goodsType?: { id: string; name: string }
    /** Lines of the receiving; more than one means it is shared by several customers. */
    lines?: Array<{ id: string; customerId: string; pieces: number; weightKg: string | null; shipment: { id: string } | null }>
  }>
  activity: Array<{
    id: string
    action: string
    createdAt: string
    user?: { id: string; name: string } | null
  }>
}

export type ListParams = {
  activeOnly?: boolean
  page?: number
  pageSize?: number
  search?: string
  status?: string
  areaId?: string
  balanceFilter?: 'outstanding' | 'clear'
  signal?: AbortSignal
}

export interface ReceivingListSummary {
  receivedToday: number
  incompleteCount: number
  waitingForShipment: number
  totalParcels: number
  totalWeightKg: string
}

export type ReceivingListParams = ListParams & {
  /** Work queue key (server/src/services/workspace/workQueues.ts). */
  queue?: string
  customerId?: string
  merchantId?: string
  goodsTypeId?: string
  receivedFrom?: string
  receivedTo?: string
}

export interface ApiReceivingLine {
  id: string
  receivingId: string
  customerId: string
  customer: { id: string; code: string; name: string; phone?: string | null }
  goodsTypeId?: string | null
  goodsType?: { id: string; name: string } | null
  goodsCurrency?: { id: string; code: string; symbol: string } | null
  description?: string | null
  pieces: number
  weightKg: string
  goodsInvoiceValue: string
  noGoodsValue?: boolean
  goodsCurrencyId: string
  sortOrder: number
  /** Shared carton: the order this customer's goods belong to. */
  customerOrder?: { id: string; orderNumber: string } | null
  merchantOrder?: { id: string; merchantOrderNumber: string } | null
  shipment?: { id: string; shipmentNumber: string; status: string; finalShippingCharge?: string | null; shippingRatePerKg?: string | null } | null
}

export interface ApiReceivingListItem {
  /** When the record was created (ISO). Shown as DD/MM/YYYY. */
  createdAt?: string
  id: string
  receivingNumber: string
  /** Sequential parcel number within this customer (1, 2, 3 …). */
  customerParcelSeq: number
  customerId: string
  merchantId: string
  goodsTypeId: string
  description: string
  parcels: number
  pieces: number
  weightKg: string
  packageBagNumber?: string | null
  referenceAirportNumber?: string | null
  goodsInvoiceValue: string
  /** True when "No goods value" was chosen on purpose (the value is then exactly 0). */
  noGoodsValue?: boolean
  goodsPaymentStatus: string
  goodsPaymentArrangement?: 'FULL_PAYMENT' | 'DEPOSIT_PARTIAL' | 'CREDIT_DEBT' | null
  goodsAmountPaid?: string | null
  /** Set once goods money is confirmed. Empty on older records (nothing was posted). */
  goodsResponsibility?: 'CUSTOMER_DIRECT' | 'COMPANY_ADVANCES' | null
  goodsPostedAt?: string | null
  /** Part of the goods value we funded (the rest the customer paid the merchant). Empty on older records = whole value. */
  goodsFundedAmount?: string | null
  goodsCommissionRate?: string | null
  goodsCommissionAmount?: string | null
  /** Money-transfer fee charged to the customer. Empty on older records = none. */
  goodsTransferFeeRate?: string | null
  goodsTransferFeeAmount?: string | null
  /** Funded shared receiving only: what each customer was charged (goods part + commission part). */
  goodsSplit?: Array<{ lineId: string; customerId: string; customerCode: string | null; customerName: string | null; value: string; funded: string; commission: string; transferFee?: string }> | null
  receivedAt: string
  status: string
  notes?: string | null
  /** Set when Turkey staff confirms WhatsApp was sent to the customer. */
  whatsappNotifiedAt?: string | null
  customer: ApiCustomerListItem
  merchant: ApiMerchant
  goodsType: ApiGoodsType
  goodsCurrency: ApiCurrency
  shipment?: { id: string; shipmentNumber: string; status: string } | null
  lines?: ApiReceivingLine[]
  /** The order the whole carton belongs to (detail only). On a shared carton see the lines. */
  customerOrder?: { id: string; orderNumber: string } | null
  merchantOrder?: { id: string; merchantOrderNumber: string } | null
}

export type ApiReceivingDetail = ApiReceivingListItem

export interface ShipmentListSummary {
  total: number
  unassigned: number
  onTheWay: number
  totalWeightKg: string
}

export type ShipmentListParams = ListParams & {
  /** Work queue key (server/src/services/workspace/workQueues.ts). */
  queue?: string
  loadId?: string
  customerId?: string
  method?: string
  loadAssignment?: 'assigned' | 'unassigned'
}

export interface ApiShipmentListItem {
  /** When the record was created (ISO). Shown as DD/MM/YYYY. */
  createdAt?: string
  id: string
  shipmentNumber: string
  customerId: string
  merchantId: string
  method: 'AIR' | 'SEA' | 'LAND'
  goodsTypeId: string
  description: string
  parcels: number
  pieces: number
  weightKg: string
  finalShippingCharge: string
  status: string
  receivedAt: string
  archivedAt?: string | null
  loadId?: string | null
  customer?: ApiCustomerListItem
  merchant?: ApiMerchant
  goodsType?: ApiGoodsType
  shippingCurrency?: ApiCurrency
  load?: { id: string; loadNumber: string } | null
}

export interface ShipmentEditPolicy {
  archived: boolean
  financialLock: boolean
  operationalLock: boolean
  receivingLock: boolean
  editableFields: string[]
  status: string
}

export interface DeleteEligibility {
  canHardDelete: boolean
  blockers: string[]
  suggestArchive: boolean
  archived?: boolean
}

export interface ApiShipmentDetail extends ApiShipmentListItem {
  shippingRatePerKg: string
  shippingRateSource?: 'DEFAULT' | 'CUSTOMER' | 'MANUAL'
  goodsValue?: string
  noGoodsValue?: boolean
  baseShippingCharge?: string
  description: string
  createdAt: string
  archivedAt?: string | null
  externalDocumentNumber?: string | null
  receiving?: {
    id: string
    receivingNumber: string
    receivedAt: string
    parcels: number
    weightKg: string
  } | null
  load?: { id: string; loadNumber: string; status?: string } | null
  delivery?: {
    id: string
    deliveryNumber?: string
    deliveryStatus: string
    paymentStatus?: string
    amountDue?: string
    amountCollected?: string
    driver?: { id: string; name: string } | null
  } | null
}

export interface LoadListSummary {
  total: number
  air: number
  sea: number
  active: number
}

export type LoadListParams = ListParams & {
  /** Work queue key (server/src/services/workspace/workQueues.ts). */
  queue?: string
  method?: string
  needsProcessing?: boolean
  arrivalProcessed?: boolean
}

export interface ApiLoadListItem {
  /** When the record was created (ISO). Shown as DD/MM/YYYY. */
  createdAt?: string
  id: string
  loadNumber: string
  method: 'AIR' | 'SEA' | 'LAND'
  origin?: string | null
  destination?: string | null
  status: string
  departureDate?: string | null
  estimatedArrivalDate?: string | null
  capacityKg?: string | null
  notes?: string | null
  airportPort?: { id: string; name: string } | null
  arrivalProcessedAt?: string | null
  actualArrivalDate?: string | null
  /** Carrier (airline / trucking company) and its reference: AWB, CMR, B/L or truck plate. */
  carrierName?: string | null
  transportReference?: string | null
  /** Where the load actually arrived (depot, airport). */
  arrivalLocation?: string | null
  /** The depot finished counting every shipment of this load (separate from physical arrival). */
  verifiedAt?: string | null
  _count?: { shipments: number; deliveries: number }
}

export interface ApiLoadDetail extends ApiLoadListItem {
  shipments: Array<ApiShipmentListItem & { customer: ApiCustomerListItem; merchant: ApiMerchant; goodsType: ApiGoodsType; plannedDriver?: { id: string; name: string } | null }>
  expenses: Array<{
    id: string
    category: string
    amount: string
    description: string
    expenseDate: string
    currency: ApiCurrency
  }>
  derived: {
    customerCount: number
    shipmentCount: number
    totalParcels: number
    totalWeightKg: string
    revenueByCurrency: Array<{ currencyId: string; code: string; amount: string }>
    expensesByCurrency: Array<{ currencyId: string; code: string; amount: string }>
    profitByCurrency: Array<{ currencyId: string; code: string; revenue: string; expenses: string; profit: string }>
  }
}

export interface DeliveryListSummary {
  ready: number
  unassigned: number
  assigned: number
  outForDelivery: number
  delayed?: number
  rescheduled?: number
  cancelled?: number
  returned?: number
  total: number
  totalParcels: number
  totalWeightKg: string
  remainingByCurrency: Array<{ code: string; amount: string }>
  unpaidCount: number
  partialCount: number
}

export type DeliveryListParams = ListParams & {
  /** Work queue key (server/src/services/workspace/workQueues.ts). */
  queue?: string
  paymentStatus?: string
  driverId?: string
  areaId?: string
  loadId?: string
  customerId?: string
  method?: string
  assignment?: 'assigned' | 'unassigned'
  view?: 'arrival'
}

export interface ApiDeliveryListItem {
  id: string
  deliveryNumber?: string | null
  shipmentId: string
  customerId: string
  loadId?: string | null
  driverId?: string | null
  plannedDriverId?: string | null
  areaId?: string | null
  deliveryAddressSnapshot?: string | null
  customerPhoneSnapshot?: string | null
  amountDue: string
  amountCollected: string
  remaining: string
  /** P0-2: shipping this customer already paid at the office that counts toward this delivery. */
  officeCredit?: string
  /** The customer's deposit / credit that counts toward this delivery (not collected again). */
  depositCredit?: string
  /** P0-2: what is still to collect at the door (remaining minus the office credit). */
  remainingAtDoor?: string
  deliveryStatus: string
  paymentStatus: string
  driverEarningAmount?: string | null
  failureReason?: string | null
  /** Why the delivery is Delayed, Rescheduled, Cancelled or Returned. */
  exceptionReason?: string | null
  /** The new planned day when Rescheduled (YYYY-MM-DD). */
  rescheduledFor?: string | null
  /** Planned delivery day (dispatch plan; YYYY-MM-DD at noon UTC). */
  plannedDeliveryDate?: string | null
  /** The depot handed the goods to this driver (depot handover). */
  goodsHandedOverAt?: string | null
  goodsHandedOverDriverId?: string | null
  /** What the office decided the driver collects (Finance / dispatch view). */
  collection?: ApiCollectionView | null
  /** Driver accounts only: the one amount to collect and how (no internal costs). */
  driverCard?: ApiDriverCard
  /** Driver accounts only: the cartons, and whether they are with the driver or wait at the depot. */
  goods?: { withDriver: boolean; pickUpAtDepot: boolean; count: number; cartons: number[] } | null
  notes?: string | null
  createdAt: string
  assignedAt?: string | null
  outForDeliveryAt?: string | null
  deliveredAt?: string | null
  failedAt?: string | null
  customer?: { id: string; code: string; name: string; phone: string; secondaryPhone?: string | null; address?: string | null; locationNotes?: string | null }
  driver?: { id: string; code: string; name: string; phone?: string; status?: string } | null
  plannedDriver?: { id: string; name: string } | null
  area?: ApiArea | null
  currency: ApiCurrency
  load?: { id: string; loadNumber: string; method: string; status: string; actualArrivalDate?: string | null } | null
  shipment?: {
    id: string
    shipmentNumber: string
    method: string
    parcels: number
    pieces: number
    weightKg: string
    finalShippingCharge?: string
    status: string
    packageBagNumber?: string | null
    description?: string | null
  }
}

export type CollectionInstruction = 'FULL' | 'PARTIAL_ALLOWED' | 'NONE_ON_ACCOUNT' | 'SPECIAL_AMOUNT'

export interface ApiCollectionView {
  instruction: CollectionInstruction | null
  defaultInstruction: CollectionInstruction | null
  shippingLeft: string
  goodsLeft: string
  fullAmount: string
  toCollectNow: string
  /** Goods money already taken at this door. */
  goodsCollected?: string
  /** All money taken on this delivery. */
  collectedTotal?: string
  partialAllowed: boolean
  mustCollectBeforeDelivered: boolean
  reason: string | null
  setAt: string | null
}

export interface ApiDriverCard {
  total: string
  alreadyPaid: string
  toCollect: string
  /** All money taken from the customer on this delivery. */
  collected: string
  /** The two parts of the money. Goods show what is unpaid even when the office did not ask to collect it. */
  shipping?: string
  shippingLeft?: string
  goodsPaid?: string
  goodsLeft?: string
  goodsAsked?: boolean
  partialAllowed: boolean
  mustCollect: boolean
  instruction: CollectionInstruction | null
  note: string | null
}

export type ApiDeliveryDetail = ApiDeliveryListItem & {
  collections?: Array<ApiCollectionListItem & {
    createdBy?: { id?: string; name: string } | null
    /** What the payment was for. */
    forShipping?: string
    forGoods?: string
    advance?: string
    receivedInto?: { kind: 'CASHBOX' | 'DRIVER'; name: string | null }
  }>
  batchLines?: Array<{ id: string; cartons: number[]; returnedAt: string | null; batch: { batchNumber: string; handedOverAt: string | null; driver: { id: string; name: string } | null } }>
}

export interface DriverListSummary {
  total: number
  active: number
  assignedDeliveries: number
  outForDelivery: number
}

export type DriverListParams = ListParams & {
  areaId?: string
}

export interface ApiDriverListItem {
  /** When the record was created (ISO). Shown as DD/MM/YYYY. */
  createdAt?: string
  id: string
  code: string
  name: string
  phone: string
  status: 'ACTIVE' | 'UNAVAILABLE' | 'OFF_DUTY'
  defaultDeliveryEarning?: string | null
  notes?: string | null
  areas?: Array<{ area: ApiArea }>
  stats?: {
    assignedCount: number
    outForDelivery: number
    completedToday: number
    collectedByCurrency: Array<{ code: string; amount: string }>
    toCollectByCurrency: Array<{ code: string; amount: string }>
  }
}

export interface ApiDriverDetail extends ApiDriverListItem {
  summary: {
    assignedCount: number
    outForDelivery: number
    completedToday: number
    collectedByCurrency: Array<{ code: string; amount: string }>
    toCollectByCurrency: Array<{ code: string; amount: string }>
    /** Delivered goods whose money is not all collected. */
    leftAfterDeliveryByCurrency: Array<{ code: string; amount: string }>
    totalDeliveries: number
    accountBalance: {
      currency: ApiCurrency
      balance: string
      debit: string
      credit: string
    } | null
  }
  activeDeliveries: ApiDeliveryListItem[]
  deliveryHistory: ApiDeliveryListItem[]
  collections: ApiCollectionListItem[]
}

export interface CollectionListSummary {
  totalCollections: number
  totalsByCurrency: Array<{ currencyId: string; code: string; amount: string; count: number }>
}

export type CollectionListParams = ListParams & {
  deliveryId?: string
  shipmentId?: string
  customerId?: string
  driverId?: string
  currencyId?: string
  collectedFrom?: string
  collectedTo?: string
}

export interface ApiCollectionListItem {
  id: string
  collectionNumber: string
  deliveryId: string
  shipmentId: string
  customerId: string
  driverId?: string | null
  amount: string
  paymentMethod: string
  reference?: string | null
  notes?: string | null
  collectedAt: string
  /** Set when the collection was reversed (shown, never counted). */
  reversedAt?: string | null
  currency: ApiCurrency
  customer?: { id: string; code: string; name: string; phone: string }
  driver?: { id: string; code: string; name: string } | null
  shipment?: { id: string; shipmentNumber: string; status: string }
  delivery?: {
    id: string
    deliveryNumber?: string | null
    deliveryStatus: string
    paymentStatus: string
    amountDue: string
    amountCollected: string
  }
  createdBy?: { id: string; name: string; email: string }
}

export interface CurrencyAmountSummary {
  code: string
  amount: string
  count?: number
}

export interface AccountListSummary {
  accountCount: number
  outstandingAccountCount: number
  outstandingByCurrency: CurrencyAmountSummary[]
  receivablesByCurrency: CurrencyAmountSummary[]
  driverBalancesByCurrency: CurrencyAmountSummary[]
  merchantBalancesByCurrency: CurrencyAmountSummary[]
  employeeBalancesByCurrency: CurrencyAmountSummary[]
}

export interface ApiAccountListItem {
  id: string
  type: 'CUSTOMER' | 'MERCHANT' | 'DRIVER' | 'EMPLOYEE' | 'INTERNAL'
  status: string
  partyId: string | null
  partyType: string
  code: string
  name: string
  phone: string
  debit: string
  credit: string
  balance: string
  balanceStatus: 'outstanding' | 'settled' | 'open'
  lastActivityAt: string | null
  currency: ApiCurrency
}

export interface AccountListParams {
  page?: number
  pageSize?: number
  search?: string
  type?: string
  outstanding?: boolean
  currencyId?: string
  signal?: AbortSignal
}

export interface ApiLedgerEntry {
  id: string
  entryNumber: string
  type: string
  referenceType: string
  referenceId?: string | null
  description: string
  debit: string
  credit: string
  runningBalance: string
  occurredAt: string
  currency: ApiCurrency
  /** Set on an entry that a reversal cancelled, and on the cancelling entry itself. */
  reversalId?: string | null
  /** Set on a cancelling entry: the entry it cancels. */
  reversesEntryId?: string | null
}

export interface AccountLedgerParams {
  page?: number
  pageSize?: number
  entryType?: string
  from?: string
  to?: string
  signal?: AbortSignal
}

export interface ExpenseListParams {
  page?: number
  pageSize?: number
  search?: string
  loadId?: string
  category?: string
  currencyId?: string
  merchantId?: string
  driverId?: string
  employeeId?: string
  loadLinked?: boolean
  from?: string
  to?: string
  signal?: AbortSignal
}

export interface ExpenseListSummary {
  totalExpenses: number
  loadLinkedCount: number
  operatingCount: number
  totalsByCurrency: CurrencyAmountSummary[]
}

export interface ApiExpenseListItem {
  /** A company loss recorded for reporting only (no cash moved through it). */
  nonCash?: boolean
  /** When the record was created (ISO). Shown as DD/MM/YYYY. */
  createdAt?: string
  id: string
  expenseNumber: string
  category: string
  /** Name shown to people (built-in or Admin-managed). */
  categoryLabel?: string
  categoryId?: string | null
  amount: string
  expenseDate: string
  description: string
  reference?: string | null
  notes?: string | null
  loadId?: string | null
  load?: { id: string; loadNumber: string } | null
  merchant?: { id: string; code: string; name: string } | null
  driver?: { id: string; code: string; name: string } | null
  employee?: { id: string; code: string; name: string } | null
  currency: ApiCurrency
  createdBy?: { id: string; name: string }
  /** Set when the expense was reversed (shown, never counted). */
  reversedAt?: string | null
}

export interface SettlementListParams {
  page?: number
  pageSize?: number
  search?: string
  accountId?: string
  accountType?: string
  status?: string
  currencyId?: string
  from?: string
  to?: string
  signal?: AbortSignal
}

export interface SettlementListSummary {
  pending: number
  matched: number
  difference: number
  totalSettlements: number
}

export interface ApiSettlementListItem {
  id: string
  settlementNumber: string
  accountId: string
  accountName: string
  accountCode: string
  accountType: string | null
  partyId: string | null
  systemBalance: string
  submittedAmount: string
  difference: string
  status: 'PENDING' | 'MATCHED' | 'DIFFERENCE'
  settledAt: string
  notes?: string | null
  currency: ApiCurrency
}

export interface EmployeeListParams {
  page?: number
  pageSize?: number
  search?: string
  status?: string
  outstanding?: boolean
  signal?: AbortSignal
}

export interface EmployeeListSummary {
  totalEmployees: number
  activeEmployees: number
  withOutstanding: number
  outstandingByCurrency: CurrencyAmountSummary[]
}

export interface ApiEmployeeListItem {
  /** When the record was created (ISO). Shown as DD/MM/YYYY. */
  createdAt?: string
  id: string
  code: string
  name: string
  phone: string
  roleTitle: string
  department?: string | null
  status: 'ACTIVE' | 'INACTIVE'
  hireDate?: string | null
  accountId: string | null
  outstanding: string
  currency: ApiCurrency | null
}

export interface MerchantListParams {
  page?: number
  pageSize?: number
  search?: string
  status?: string
  merchantType?: 'MERCHANT' | 'SUPPLIER' | 'TRADER'
  signal?: AbortSignal
}

export interface MerchantListSummary {
  totalMerchants: number
  activeMerchants: number
  linkedShipments: number
  outstandingByCurrency: CurrencyAmountSummary[]
}

export interface ApiMerchantListItem {
  /** When the record was created (ISO). Shown as DD/MM/YYYY. */
  createdAt?: string
  id: string
  code: string
  name: string
  phone?: string | null
  address?: string | null
  notes?: string | null
  merchantType: 'MERCHANT' | 'SUPPLIER' | 'TRADER'
  status: 'ACTIVE' | 'INACTIVE'
  accountId: string | null
  shipmentCount: number
  balance: string
  debit: string
  credit: string
  currency: ApiCurrency | null
}

export interface CurrencyAmountLine {
  code: string
  amount: string
}

export interface ApiDashboardLoad {
  id: string
  loadNumber: string
  method: 'Air' | 'Sea' | 'Land'
  status: string
  customers: number
  shipments: number
  parcels: number
  weightKg: string
  departure: string | null
  arrival: string | null
}

export interface ApiDashboardCollection {
  id: string
  collectionNumber: string
  customerId: string
  customerName: string
  driverId: string | null
  driverName: string | null
  amount: string
  currencyCode: string
  collectedAt: string
  paymentStatus: string
  shipmentNumber: string
}

export interface ApiDashboardOutstandingAccount {
  accountId: string
  partyId: string | null
  name: string
  code: string
  balance: string
  currencyCode: string
  lastActivityAt: string | null
}

export interface ApiDashboardActivity {
  id: string
  action: string
  entityType: string
  entityId: string
  userName: string
  createdAt: string
}

export interface ApiDashboardResponse {
  summary: {
    totalCustomers: number
    activeShipments: number
    activeLoads: number
    readyDeliveries: number
    activeDrivers: number
    outstandingAccountsCount: number
  }
  operations: {
    onTheWay: number
    arrived: number
    readyDeliveries: number
    delivered: number
  }
  finance: {
    shippingRevenueByCurrency: CurrencyAmountLine[]
    collectionsByCurrency: CurrencyAmountLine[]
    expensesByCurrency: CurrencyAmountLine[]
    outstandingByCurrency: CurrencyAmountLine[]
    commissionEarnedByCurrency?: CurrencyAmountLine[]
    netProfitByCurrency: CurrencyAmountLine[]
  } | null
  activeLoads: ApiDashboardLoad[]
  recentCollections: ApiDashboardCollection[]
  outstandingAccounts: ApiDashboardOutstandingAccount[]
  recentActivity: ApiDashboardActivity[]
}

export interface ReportRow {
  label: string
  value?: string
  currency?: string
  revenue?: string
  shippingCharged?: string
  shippingCollected?: string
  goodsCollected?: string
  commissionEarned?: string
  unclassifiedPayments?: string
  expenses?: string
  profit?: string
  turkeyExpenses?: string
  lebanonExpenses?: string
  extra?: string
}

export interface ReportResponse {
  data: ReportRow[]
  pagination: PaginationMeta
}

export interface ReportParams {
  reportKey: string
  dateFrom?: string
  dateTo?: string
  currencyId?: string
  driverId?: string
  customerId?: string
  category?: string
  page?: number
  pageSize?: number
  signal?: AbortSignal
}

export interface ApiPricingRule {
  id: string
  method: 'AIR' | 'SEA' | 'LAND'
  ratePerKg: string
  currencyId: string
  currency: ApiCurrency
  active: boolean
}

export interface ApiNumberSequence {
  id: string
  entityKey: string
  prefix: string
  padLength: number
  lastValue: number
}

export interface ApiAirportPort {
  id: string
  name: string
  method: 'AIR' | 'SEA' | 'LAND'
  active: boolean
}

export interface ApiSettingsBundle {
  general: Record<string, unknown>
  areas: ApiArea[]
  goodsTypes: ApiGoodsType[]
  airportsPorts: ApiAirportPort[]
  currencies: ApiCurrency[]
  pricingRules: ApiPricingRule[]
  numberSequences: ApiNumberSequence[]
}
