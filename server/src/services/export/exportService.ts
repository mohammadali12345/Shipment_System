import { businessDay, startOfBusinessDay } from '../analytics/todayService.js'
import { searchCustomerIds } from '../master/customerSearch.js'
import type { Prisma, PrismaClient, UserRole } from '@prisma/client'
import { getReport, type ReportFilters } from '../analytics/reportService.js'
import { buildLedgerWithRunningBalance } from '../finance/accountLedger.js'
import { getAccountBalance } from '../finance/ledger.js'
import { getOutstandingCustomerIds } from '../finance/customerBalance.js'
import { listOutstandingDebts } from '../finance/financeService.js'
import { AppError } from '../../utils/errors.js'
import { d, money, weight } from '../../utils/decimal.js'
import {
  type ExportColumn,
  type ExportFormat,
  MAX_EXPORT_ROWS,
  buildExportBuffer,
  contentDisposition,
  exportContentType,
  exportExtension,
  formatDateStamp,
  sanitizeFilename,
} from './exportCore.js'
import { formatDateDMY, formatDateTimeDMY } from '../../utils/dateFormat.js'
import { customerStatusFilter } from '../master/customerService.js'

function formatDate(value: Date | string | null | undefined): string {
  return formatDateDMY(value, '')
}

function formatDateTime(value: Date | string | null | undefined): string {
  return formatDateTimeDMY(value, '')
}

async function computeOpeningBalance(
  prisma: PrismaClient,
  accountId: string,
  before?: Date,
): Promise<string> {
  if (!before) return '0.00'
  const agg = await prisma.ledgerEntry.aggregate({
    where: { accountId, occurredAt: { lt: before } },
    _sum: { debit: true, credit: true },
  })
  return money(agg._sum.debit?.toString() ?? '0')
    .minus(agg._sum.credit?.toString() ?? '0')
    .toFixed(2)
}

export async function exportCustomers(
  prisma: PrismaClient,
  input: {
    format: ExportFormat
    search?: string
    status?: string
    areaId?: string
    balanceFilter?: 'outstanding' | 'clear'
    ids?: string[]
  },
) {
  const where: Prisma.CustomerWhereInput = { deletedAt: null }
  if (input.status) where.status = customerStatusFilter(input.status)
  if (input.areaId) where.areaId = input.areaId
  if (input.ids?.length) where.id = { in: input.ids }
  if (input.search) where.AND = [{ id: { in: await searchCustomerIds(prisma, input.search) } }]
  if (input.balanceFilter) {
    const outstandingIds = await getOutstandingCustomerIds(prisma)
    if (input.balanceFilter === 'outstanding') {
      const allowed = input.ids?.length
        ? outstandingIds.filter((id) => input.ids!.includes(id))
        : outstandingIds
      where.id = { in: allowed.length ? allowed : ['00000000-0000-0000-0000-000000000000'] }
    } else {
      const clearIds = input.ids?.length
        ? input.ids.filter((id) => !outstandingIds.includes(id))
        : undefined
      if (clearIds) {
        where.id = { in: clearIds }
      } else if (outstandingIds.length) {
        where.id = { notIn: outstandingIds }
      }
    }
  }

  const total = await prisma.customer.count({ where })
  if (total > MAX_EXPORT_ROWS) {
    throw new AppError(
      'EXPORT_LIMIT_EXCEEDED',
      `Export limited to ${MAX_EXPORT_ROWS} rows. Narrow your filters (${total} matching).`,
      422,
    )
  }

  const customers = await prisma.customer.findMany({
    where,
    orderBy: { createdAt: 'desc' },
    take: MAX_EXPORT_ROWS,
    include: { area: true },
  })

  const customerIds = customers.map((c) => c.id)
  const balanceRows = customerIds.length
    ? await prisma.$queryRaw<Array<{ customer_id: string; code: string; balance: string }>>`
        SELECT a.customer_id, c.code, (COALESCE(SUM(le.debit), 0) - COALESCE(SUM(le.credit), 0))::text AS balance
        FROM accounts a
        INNER JOIN ledger_entries le ON le.account_id = a.id
        INNER JOIN currencies c ON c.id = le.currency_id
        WHERE a.customer_id = ANY(${customerIds}::uuid[]) AND a.type = 'CUSTOMER'
        GROUP BY a.customer_id, le.currency_id, c.code
      `
    : []

  const balancesByCustomer = new Map<string, Map<string, string>>()
  for (const row of balanceRows) {
    const map = balancesByCustomer.get(row.customer_id) ?? new Map()
    map.set(row.code, money(row.balance).toFixed(2))
    balancesByCustomer.set(row.customer_id, map)
  }

  const currencyCodes = [...new Set(balanceRows.map((r) => r.code))].sort()
  const columns: ExportColumn[] = [
    { key: 'code', header: 'Customer Code' },
    { key: 'name', header: 'Name' },
    { key: 'phone', header: 'Phone' },
    { key: 'secondaryPhone', header: 'Secondary Phone' },
    { key: 'area', header: 'Area' },
    { key: 'address', header: 'Address' },
    { key: 'status', header: 'Status' },
    { key: 'createdDate', header: 'Created Date' },
    ...currencyCodes.map((code) => ({ key: `balance_${code}`, header: `Balance ${code}` })),
  ]

  const rows = customers.map((c) => {
    const balances = balancesByCustomer.get(c.id)
    const row: Record<string, string> = {
      code: c.code,
      name: c.name,
      phone: c.phone,
      secondaryPhone: c.secondaryPhone ?? '',
      area: c.area?.name ?? '',
      address: c.address ?? '',
      status: c.status,
      createdDate: formatDate(c.createdAt),
    }
    for (const code of currencyCodes) {
      row[`balance_${code}`] = balances?.get(code) ?? ''
    }
    return row
  })

  const filename = `Customers-Export-${formatDateStamp()}.${exportExtension(input.format)}`
  const body = await buildExportBuffer(input.format, rows, columns, 'Customers')
  return { body, filename, contentType: exportContentType(input.format), disposition: contentDisposition(filename) }
}

export async function exportDebts(
  prisma: PrismaClient,
  input: {
    format: ExportFormat
    search?: string
    accountType?: string
    direction?: 'OWES_US' | 'WE_OWE'
    currencyId?: string
  },
) {
  const result = await listOutstandingDebts(prisma, {
    page: 1,
    pageSize: MAX_EXPORT_ROWS,
    skip: 0,
    take: MAX_EXPORT_ROWS,
    search: input.search,
    accountType: input.accountType,
    direction: input.direction,
    currencyId: input.currencyId,
  })

  if (result.pagination.total > MAX_EXPORT_ROWS) {
    throw new AppError(
      'EXPORT_LIMIT_EXCEEDED',
      `Export limited to ${MAX_EXPORT_ROWS} rows (${result.pagination.total} matching).`,
      422,
    )
  }

  const columns: ExportColumn[] = [
    { key: 'name', header: 'Name' },
    { key: 'entityType', header: 'Entity Type' },
    { key: 'direction', header: 'Direction' },
    { key: 'debitTotal', header: 'Debit Total' },
    { key: 'creditTotal', header: 'Credit Total' },
    { key: 'remaining', header: 'Remaining' },
    { key: 'currency', header: 'Currency' },
    { key: 'since', header: 'Since' },
    { key: 'lastActivity', header: 'Last Activity' },
    { key: 'status', header: 'Status' },
  ]

  const rows = result.data.map((r) => ({
    name: r.party.name,
    entityType: r.accountType,
    direction: r.direction === 'OWES_US' ? 'OWES US' : 'WE OWE',
    debitTotal: r.debitTotal,
    creditTotal: r.creditTotal,
    remaining: r.balance,
    currency: r.currency.code,
    since: r.since ? formatDateTime(r.since) : '',
    lastActivity: r.lastActivity ? formatDateTime(r.lastActivity) : '',
    status: r.status,
  }))

  const filename = `Debts-Export-${formatDateStamp()}.${exportExtension(input.format)}`
  const body = await buildExportBuffer(input.format, rows, columns, 'Debts')
  return { body, filename, contentType: exportContentType(input.format), disposition: contentDisposition(filename) }
}

export async function exportReceivings(
  prisma: PrismaClient,
  input: {
    format: ExportFormat
    search?: string
    status?: string
    merchantId?: string
    goodsTypeId?: string
  },
) {
  const where: Prisma.ReceivingWhereInput = {}
  if (input.status) where.status = input.status as Prisma.EnumReceivingStatusFilter['equals']
  if (input.merchantId) where.merchantId = input.merchantId
  if (input.goodsTypeId) where.goodsTypeId = input.goodsTypeId
  if (input.search) {
    where.OR = [
      { receivingNumber: { contains: input.search, mode: 'insensitive' } },
      { customer: { name: { contains: input.search, mode: 'insensitive' } } },
      { customer: { code: { contains: input.search, mode: 'insensitive' } } },
    ]
  }

  const total = await prisma.receiving.count({ where })
  if (total > MAX_EXPORT_ROWS) {
    throw new AppError('EXPORT_LIMIT_EXCEEDED', `Export limited to ${MAX_EXPORT_ROWS} rows (${total} matching).`, 422)
  }

  const receivings = await prisma.receiving.findMany({
    where,
    take: MAX_EXPORT_ROWS,
    orderBy: { receivedAt: 'desc' },
    include: {
      customer: true,
      merchant: true,
      goodsType: true,
      shipment: { select: { shipmentNumber: true } },
    },
  })

  const columns: ExportColumn[] = [
    { key: 'receivingNumber', header: 'Receiving Number' },
    { key: 'customer', header: 'Customer' },
    { key: 'customerCode', header: 'Customer Code' },
    { key: 'merchant', header: 'Merchant' },
    { key: 'goodsType', header: 'Goods Type' },
    { key: 'description', header: 'Description' },
    { key: 'parcels', header: 'Parcels' },
    { key: 'pieces', header: 'Pieces' },
    { key: 'weightKg', header: 'Weight (kg)' },
    { key: 'packageBagNumber', header: 'Bag Number' },
    { key: 'receivedAt', header: 'Received Date' },
    { key: 'status', header: 'Status' },
    { key: 'shipmentNumber', header: 'Shipment Number' },
  ]

  const rows = receivings.map((r) => ({
    receivingNumber: r.receivingNumber,
    customer: r.customer.name,
    customerCode: r.customer.code,
    merchant: r.merchant.name,
    goodsType: r.goodsType.name,
    description: r.description,
    parcels: String(r.parcels),
    pieces: String(r.pieces),
    weightKg: r.weightKg != null ? weight(r.weightKg.toString()).toFixed(3) : '',
    packageBagNumber: r.packageBagNumber ?? '',
    referenceAirportNumber: r.referenceAirportNumber ?? '',
    receivedAt: formatDateTime(r.receivedAt),
    status: r.status,
    shipmentNumber: r.shipment?.shipmentNumber ?? '',
  }))

  const filename = `Receivings-Export-${formatDateStamp()}.${exportExtension(input.format)}`
  const body = await buildExportBuffer(input.format, rows, columns, 'Receivings')
  return { body, filename, contentType: exportContentType(input.format), disposition: contentDisposition(filename) }
}

export async function exportShipments(
  prisma: PrismaClient,
  input: {
    format: ExportFormat
    search?: string
    status?: string
    loadId?: string
    customerId?: string
    method?: string
    loadAssignment?: 'unassigned' | 'assigned'
  },
) {
  const where: Prisma.ShipmentWhereInput = {}
  if (input.status) where.status = input.status as Prisma.EnumShipmentStatusFilter['equals']
  if (input.loadId) where.loadId = input.loadId
  if (input.customerId) where.customerId = input.customerId
  if (input.method) where.method = input.method as Prisma.EnumShipmentMethodFilter['equals']
  if (input.loadAssignment === 'unassigned') where.loadId = null
  if (input.loadAssignment === 'assigned') where.loadId = { not: null }
  if (input.search) {
    where.OR = [
      { shipmentNumber: { contains: input.search, mode: 'insensitive' } },
      { customer: { name: { contains: input.search, mode: 'insensitive' } } },
      { customer: { code: { contains: input.search, mode: 'insensitive' } } },
    ]
  }

  const total = await prisma.shipment.count({ where })
  if (total > MAX_EXPORT_ROWS) {
    throw new AppError('EXPORT_LIMIT_EXCEEDED', `Export limited to ${MAX_EXPORT_ROWS} rows (${total} matching).`, 422)
  }

  const shipments = await prisma.shipment.findMany({
    where,
    take: MAX_EXPORT_ROWS,
    orderBy: { createdAt: 'desc' },
    include: {
      customer: true,
      merchant: true,
      goodsType: true,
      load: true,
      shippingCurrency: true,
    },
  })

  const columns: ExportColumn[] = [
    { key: 'shipmentNumber', header: 'Shipment Number' },
    { key: 'customer', header: 'Customer' },
    { key: 'customerCode', header: 'Customer Code' },
    { key: 'merchant', header: 'Merchant' },
    { key: 'goodsType', header: 'Goods Type' },
    { key: 'parcels', header: 'Parcels' },
    { key: 'pieces', header: 'Pieces' },
    { key: 'weightKg', header: 'Weight (kg)' },
    { key: 'method', header: 'Method' },
    { key: 'load', header: 'Load' },
    { key: 'status', header: 'Status' },
    { key: 'shippingCharge', header: 'Shipping Charge' },
    { key: 'currency', header: 'Currency' },
    { key: 'receivedAt', header: 'Received Date' },
    { key: 'createdAt', header: 'Created Date' },
  ]

  const rows = shipments.map((s) => ({
    shipmentNumber: s.shipmentNumber,
    customer: s.customer.name,
    customerCode: s.customer.code,
    merchant: s.merchant.name,
    goodsType: s.goodsType.name,
    parcels: String(s.parcels),
    pieces: String(s.pieces),
    weightKg: weight(s.weightKg.toString()).toFixed(3),
    method: s.method,
    load: s.load?.loadNumber ?? '',
    status: s.status,
    shippingCharge: money(s.finalShippingCharge.toString()).toFixed(2),
    currency: s.shippingCurrency.code,
    receivedAt: formatDate(s.receivedAt),
    createdAt: formatDate(s.createdAt),
  }))

  const filename = `Shipments-Export-${formatDateStamp()}.${exportExtension(input.format)}`
  const body = await buildExportBuffer(input.format, rows, columns, 'Shipments')
  return { body, filename, contentType: exportContentType(input.format), disposition: contentDisposition(filename) }
}

export async function exportCollections(
  prisma: PrismaClient,
  input: {
    format: ExportFormat
    search?: string
    deliveryId?: string
    shipmentId?: string
    customerId?: string
    driverId?: string
    currencyId?: string
    collectedFrom?: Date
    collectedTo?: Date
  },
) {
  const where: Prisma.CollectionWhereInput = { reversedAt: null }
  if (input.deliveryId) where.deliveryId = input.deliveryId
  if (input.shipmentId) where.shipmentId = input.shipmentId
  if (input.customerId) where.customerId = input.customerId
  if (input.driverId) where.driverId = input.driverId
  if (input.currencyId) where.currencyId = input.currencyId
  if (input.collectedFrom || input.collectedTo) {
    where.collectedAt = {}
    if (input.collectedFrom) where.collectedAt.gte = input.collectedFrom
    if (input.collectedTo) where.collectedAt.lte = input.collectedTo
  }
  if (input.search) {
    where.OR = [
      { collectionNumber: { contains: input.search, mode: 'insensitive' } },
      { reference: { contains: input.search, mode: 'insensitive' } },
      { customer: { name: { contains: input.search, mode: 'insensitive' } } },
    ]
  }

  const total = await prisma.collection.count({ where })
  if (total > MAX_EXPORT_ROWS) {
    throw new AppError('EXPORT_LIMIT_EXCEEDED', `Export limited to ${MAX_EXPORT_ROWS} rows (${total} matching).`, 422)
  }

  const collections = await prisma.collection.findMany({
    where,
    take: MAX_EXPORT_ROWS,
    orderBy: { collectedAt: 'desc' },
    include: {
      currency: true,
      customer: { select: { code: true, name: true } },
      driver: { select: { code: true, name: true } },
      shipment: { select: { shipmentNumber: true } },
      delivery: { select: { deliveryNumber: true } },
      createdBy: { select: { name: true } },
    },
  })

  const columns: ExportColumn[] = [
    { key: 'collectionNumber', header: 'Collection Number' },
    { key: 'collectedAt', header: 'Date/Time' },
    { key: 'customer', header: 'Customer' },
    { key: 'customerCode', header: 'Customer Code' },
    { key: 'shipment', header: 'Shipment' },
    { key: 'delivery', header: 'Delivery' },
    { key: 'driver', header: 'Driver' },
    { key: 'amount', header: 'Amount' },
    { key: 'currency', header: 'Currency' },
    { key: 'paymentMethod', header: 'Payment Method' },
    { key: 'reference', header: 'Reference' },
    { key: 'creator', header: 'Creator' },
  ]

  const rows = collections.map((c) => ({
    collectionNumber: c.collectionNumber,
    collectedAt: formatDateTime(c.collectedAt),
    customer: c.customer.name,
    customerCode: c.customer.code,
    shipment: c.shipment.shipmentNumber,
    delivery: c.delivery.deliveryNumber ?? '',
    driver: c.driver?.name ?? '',
    amount: money(c.amount.toString()).toFixed(2),
    currency: c.currency.code,
    paymentMethod: c.paymentMethod,
    reference: c.reference ?? '',
    creator: c.createdBy.name,
  }))

  const filename = `Collections-Export-${formatDateStamp()}.${exportExtension(input.format)}`
  const body = await buildExportBuffer(input.format, rows, columns, 'Collections')
  return { body, filename, contentType: exportContentType(input.format), disposition: contentDisposition(filename) }
}

export async function exportExpenses(
  prisma: PrismaClient,
  input: {
    format: ExportFormat
    search?: string
    loadId?: string
    category?: string
    currencyId?: string
    loadLinked?: boolean
    from?: Date
    to?: Date
    office?: string
    role?: import('@prisma/client').UserRole
  },
) {
  const where: Prisma.ExpenseWhereInput = { reversedAt: null }
  if (input.role === 'TURKEY_OPERATIONS') where.office = 'TURKEY'
  if (input.role === 'LEBANON_OPERATIONS') where.office = 'LEBANON'
  if (input.office && !input.role) where.office = input.office as Prisma.EnumExpenseOfficeFilter['equals']
  if (input.loadId) where.loadId = input.loadId
  if (input.category) where.category = input.category as Prisma.EnumExpenseCategoryFilter['equals']
  if (input.currencyId) where.currencyId = input.currencyId
  if (input.loadLinked === true) where.loadId = { not: null }
  if (input.loadLinked === false) where.loadId = null
  if (input.from || input.to) {
    where.expenseDate = {}
    if (input.from) where.expenseDate.gte = input.from
    if (input.to) where.expenseDate.lte = input.to
  }
  if (input.search) {
    where.OR = [
      { expenseNumber: { contains: input.search, mode: 'insensitive' } },
      { description: { contains: input.search, mode: 'insensitive' } },
      { reference: { contains: input.search, mode: 'insensitive' } },
    ]
  }

  const total = await prisma.expense.count({ where })
  if (total > MAX_EXPORT_ROWS) {
    throw new AppError('EXPORT_LIMIT_EXCEEDED', `Export limited to ${MAX_EXPORT_ROWS} rows (${total} matching).`, 422)
  }

  const expenses = await prisma.expense.findMany({
    where,
    take: MAX_EXPORT_ROWS,
    orderBy: { expenseDate: 'desc' },
    include: {
      currency: true,
      load: { select: { loadNumber: true } },
      createdBy: { select: { name: true } },
    },
  })

  const columns: ExportColumn[] = [
    { key: 'expenseNumber', header: 'Expense #' },
    { key: 'expenseDate', header: 'Date' },
    { key: 'office', header: 'Office' },
    { key: 'category', header: 'Category' },
    { key: 'description', header: 'Description' },
    { key: 'amount', header: 'Amount' },
    { key: 'currency', header: 'Currency' },
    { key: 'load', header: 'Load' },
    { key: 'reference', header: 'Reference' },
    { key: 'createdBy', header: 'Created By' },
  ]

  const rows = expenses.map((e) => ({
    expenseNumber: e.expenseNumber,
    expenseDate: formatDate(e.expenseDate),
    office: e.office,
    category: e.category,
    description: e.description,
    amount: money(e.amount.toString()).toFixed(2),
    currency: e.currency.code,
    load: e.load?.loadNumber ?? '',
    reference: e.reference ?? '',
    createdBy: e.createdBy.name,
  }))

  const filename = `Expenses-Export-${formatDateStamp()}.${exportExtension(input.format)}`
  const body = await buildExportBuffer(input.format, rows, columns, 'Expenses')
  return { body, filename, contentType: exportContentType(input.format), disposition: contentDisposition(filename) }
}

export async function exportDeliveries(
  prisma: PrismaClient,
  input: {
    format: ExportFormat
    search?: string
    status?: string
    paymentStatus?: string
    driverId?: string
    areaId?: string
    loadId?: string
    customerId?: string
  },
) {
  const where: Prisma.DeliveryWhereInput = {}
  if (input.status) where.deliveryStatus = input.status as Prisma.EnumDeliveryStatusFilter['equals']
  if (input.paymentStatus) where.paymentStatus = input.paymentStatus as Prisma.EnumPaymentStatusFilter['equals']
  if (input.driverId) where.driverId = input.driverId
  if (input.areaId) where.areaId = input.areaId
  if (input.loadId) where.loadId = input.loadId
  if (input.customerId) where.customerId = input.customerId
  if (input.search) {
    where.OR = [
      { deliveryNumber: { contains: input.search, mode: 'insensitive' } },
      { customer: { name: { contains: input.search, mode: 'insensitive' } } },
      { shipment: { shipmentNumber: { contains: input.search, mode: 'insensitive' } } },
    ]
  }

  const total = await prisma.delivery.count({ where })
  if (total > MAX_EXPORT_ROWS) {
    throw new AppError('EXPORT_LIMIT_EXCEEDED', `Export limited to ${MAX_EXPORT_ROWS} rows (${total} matching).`, 422)
  }

  const deliveries = await prisma.delivery.findMany({
    where,
    take: MAX_EXPORT_ROWS,
    orderBy: { createdAt: 'desc' },
    include: {
      customer: true,
      area: true,
      driver: true,
      currency: true,
      shipment: { select: { shipmentNumber: true } },
    },
  })

  const columns: ExportColumn[] = [
    { key: 'deliveryNumber', header: 'Delivery #' },
    { key: 'shipment', header: 'Shipment' },
    { key: 'customer', header: 'Customer' },
    { key: 'area', header: 'Area' },
    { key: 'driver', header: 'Driver' },
    { key: 'deliveryStatus', header: 'Delivery Status' },
    { key: 'paymentStatus', header: 'Payment Status' },
    { key: 'amountDue', header: 'Amount Due' },
    { key: 'amountCollected', header: 'Collected' },
    { key: 'currency', header: 'Currency' },
  ]

  const rows = deliveries.map((d) => ({
    deliveryNumber: d.deliveryNumber ?? '',
    shipment: d.shipment.shipmentNumber,
    customer: d.customer.name,
    area: d.area?.name ?? '',
    driver: d.driver?.name ?? '',
    deliveryStatus: d.deliveryStatus,
    paymentStatus: d.paymentStatus,
    amountDue: money(d.amountDue.toString()).toFixed(2),
    amountCollected: money(d.amountCollected.toString()).toFixed(2),
    currency: d.currency.code,
  }))

  const filename = `Deliveries-Export-${formatDateStamp()}.${exportExtension(input.format)}`
  const body = await buildExportBuffer(input.format, rows, columns, 'Deliveries')
  return { body, filename, contentType: exportContentType(input.format), disposition: contentDisposition(filename) }
}

export async function exportLoads(
  prisma: PrismaClient,
  input: {
    format: ExportFormat
    search?: string
    status?: string
    method?: string
  },
) {
  const where: Prisma.LoadWhereInput = {}
  if (input.status) where.status = input.status as Prisma.EnumLoadStatusFilter['equals']
  if (input.method) where.method = input.method as Prisma.EnumShipmentMethodFilter['equals']
  if (input.search) {
    where.OR = [
      { loadNumber: { contains: input.search, mode: 'insensitive' } },
      { origin: { contains: input.search, mode: 'insensitive' } },
      { destination: { contains: input.search, mode: 'insensitive' } },
    ]
  }

  const total = await prisma.load.count({ where })
  if (total > MAX_EXPORT_ROWS) {
    throw new AppError('EXPORT_LIMIT_EXCEEDED', `Export limited to ${MAX_EXPORT_ROWS} rows (${total} matching).`, 422)
  }

  const loads = await prisma.load.findMany({
    where,
    take: MAX_EXPORT_ROWS,
    orderBy: { createdAt: 'desc' },
    include: {
      airportPort: true,
      _count: { select: { shipments: true } },
    },
  })

  const columns: ExportColumn[] = [
    { key: 'loadNumber', header: 'Load #' },
    { key: 'method', header: 'Method' },
    { key: 'status', header: 'Status' },
    { key: 'origin', header: 'Origin' },
    { key: 'destination', header: 'Destination' },
    { key: 'port', header: 'Airport/Port' },
    { key: 'shipments', header: 'Shipments' },
    { key: 'departureDate', header: 'Departure' },
    { key: 'arrivalDate', header: 'Arrival' },
  ]

  const rows = loads.map((l) => ({
    loadNumber: l.loadNumber,
    method: l.method,
    status: l.status,
    origin: l.origin ?? '',
    destination: l.destination ?? '',
    port: l.airportPort?.name ?? '',
    shipments: String(l._count.shipments),
    departureDate: formatDate(l.departureDate),
    arrivalDate: formatDate(l.actualArrivalDate ?? l.estimatedArrivalDate),
  }))

  const filename = `Loads-Export-${formatDateStamp()}.${exportExtension(input.format)}`
  const body = await buildExportBuffer(input.format, rows, columns, 'Loads')
  return { body, filename, contentType: exportContentType(input.format), disposition: contentDisposition(filename) }
}

export async function exportAccountLedger(
  prisma: PrismaClient,
  accountId: string,
  input: {
    format: ExportFormat
    from?: Date
    to?: Date
    entryType?: string
  },
) {
  const account = await prisma.account.findUnique({
    where: { id: accountId },
    include: {
      currency: true,
      customer: true,
      merchant: true,
      driver: true,
      employee: true,
    },
  })
  if (!account) throw new AppError('ACCOUNT_NOT_FOUND', 'Account not found.', 404)

  const party =
    account.customer?.name ??
    account.merchant?.name ??
    account.driver?.name ??
    account.employee?.name ??
    'Internal'
  const partyCode =
    account.customer?.code ??
    account.merchant?.code ??
    account.driver?.code ??
    account.employee?.code ??
    '—'

  const openingBalance = await computeOpeningBalance(prisma, accountId, input.from)
  const allEntries = await buildLedgerWithRunningBalance(prisma, accountId)
  const filtered = allEntries.filter((entry) => {
    if (input.entryType && entry.type !== input.entryType) return false
    if (input.from && entry.occurredAt < input.from) return false
    if (input.to && entry.occurredAt > input.to) return false
    return true
  })

  if (filtered.length > MAX_EXPORT_ROWS) {
    throw new AppError('EXPORT_LIMIT_EXCEEDED', `Export limited to ${MAX_EXPORT_ROWS} ledger rows.`, 422)
  }

  const columns: ExportColumn[] = [
    { key: 'partyCode', header: 'Party Code' },
    { key: 'partyName', header: 'Party Name' },
    { key: 'currency', header: 'Currency' },
    { key: 'date', header: 'Date' },
    { key: 'entryType', header: 'Entry Type' },
    { key: 'reference', header: 'Reference' },
    { key: 'description', header: 'Description' },
    { key: 'debit', header: 'Debit' },
    { key: 'credit', header: 'Credit' },
    { key: 'runningBalance', header: 'Running Balance' },
  ]

  const rows: Record<string, string>[] = []
  if (input.from) {
    rows.push({
      partyCode,
      partyName: party,
      currency: account.currency.code,
      date: '',
      entryType: 'OPENING',
      reference: '',
      description: 'Opening balance before selected period',
      debit: '',
      credit: '',
      runningBalance: openingBalance,
    })
  }

  for (const entry of [...filtered].reverse()) {
    rows.push({
      partyCode,
      partyName: party,
      currency: entry.currency.code,
      date: formatDateTime(entry.occurredAt),
      entryType: entry.type,
      reference: entry.referenceType,
      description: entry.description,
      debit: entry.debit,
      credit: entry.credit,
      runningBalance: entry.runningBalance,
    })
  }

  const safeCode = sanitizeFilename(partyCode)
  const filename = `Account-Statement-${safeCode}-${account.currency.code}.${exportExtension(input.format)}`
  const body = await buildExportBuffer(input.format, rows, columns, 'Ledger')
  return { body, filename, contentType: exportContentType(input.format), disposition: contentDisposition(filename) }
}

export async function exportReport(
  prisma: PrismaClient,
  reportKey: string,
  permissions: import('../../auth/permissions.js').Permission[],
  filters: ReportFilters,
  format: ExportFormat,
) {
  const result = await getReport(prisma, reportKey, filters, permissions, {
    page: 1,
    pageSize: MAX_EXPORT_ROWS,
    skip: 0,
    take: MAX_EXPORT_ROWS,
  })

  if (result.data.length > MAX_EXPORT_ROWS) {
    throw new AppError('EXPORT_LIMIT_EXCEEDED', `Export limited to ${MAX_EXPORT_ROWS} rows.`, 422)
  }

  const sample = result.data[0] ?? {}
  const keys = Object.keys(sample).filter((k) => k !== 'currency')
  const columns: ExportColumn[] = keys.map((k) => ({
    key: k,
    header: k.replace(/([A-Z])/g, ' $1').replace(/^./, (s) => s.toUpperCase()),
  }))
  if ('currency' in sample) {
    columns.push({ key: 'currency', header: 'Currency' })
  }

  const rows = result.data.map((row) => {
    const out: Record<string, string> = {}
    for (const key of keys) {
      out[key] = row[key as keyof typeof row] != null ? String(row[key as keyof typeof row]) : ''
    }
    if ('currency' in row) out.currency = row.currency ?? ''
    return out
  })

  const filename = `Report-${sanitizeFilename(reportKey)}-${formatDateStamp()}.${exportExtension(format)}`
  const body = await buildExportBuffer(format, rows, columns, 'Report')
  return { body, filename, contentType: exportContentType(format), disposition: contentDisposition(filename) }
}

export async function getCustomerStatementData(
  prisma: PrismaClient,
  customerId: string,
  input: { from?: Date; to?: Date; currencyId?: string },
) {
  const customer = await prisma.customer.findFirst({
    where: { id: customerId, deletedAt: null },
    include: { area: true, account: { include: { currency: true } } },
  })
  if (!customer) throw new AppError('CUSTOMER_NOT_FOUND', 'Customer not found.', 404)

  const accountId = customer.account?.id
  if (!accountId) {
    return { customer, sections: [] as Array<{ code: string; openingBalance: string; entries: unknown[]; closingBalance: string }> }
  }

  const allEntries = await buildLedgerWithRunningBalance(prisma, accountId)
  const filtered = allEntries.filter((entry) => {
    if (input.currencyId && entry.currencyId !== input.currencyId) return false
    if (input.from && entry.occurredAt < input.from) return false
    if (input.to && entry.occurredAt > input.to) return false
    return true
  })

  const currencyCodes = [...new Set(filtered.map((e) => e.currency.code))].sort()
  const sections = await Promise.all(
    currencyCodes.map(async (code) => {
      const entries = filtered.filter((e) => e.currency.code === code)
      const currencyId = entries[0]?.currencyId
      let openingBalance = d(0)
      if (input.from && currencyId) {
        const agg = await prisma.ledgerEntry.aggregate({
          where: {
            accountId,
            currencyId,
            occurredAt: { lt: input.from },
          },
          _sum: { debit: true, credit: true },
        })
        openingBalance = money(agg._sum.debit?.toString() ?? '0').minus(agg._sum.credit?.toString() ?? '0')
      }
      const chronological = [...entries].reverse()
      let running = openingBalance
      const withBalance = chronological.map((entry) => {
        running = running.plus(entry.debit).minus(entry.credit)
        return { ...entry, runningBalance: money(running).toFixed(2) }
      })
      // Acceptance audit D11: the closing balance is the running balance after the NEWEST entry. It must be read before
      // the rows are put newest-first: Array.reverse() works in place, and the closing balance used to be read after it
      // (so it showed the balance after the OLDEST entry).
      const closingBalance = withBalance.length ? withBalance[withBalance.length - 1].runningBalance : money(openingBalance).toFixed(2)
      return {
        code,
        openingBalance: money(openingBalance).toFixed(2),
        entries: [...withBalance].reverse(),
        closingBalance,
      }
    }),
  )

  return { customer, sections }
}

export async function getCollectionReceiptData(prisma: PrismaClient, collectionId: string) {
  const collection = await prisma.collection.findUnique({
    where: { id: collectionId },
    include: {
      currency: true,
      customer: true,
      driver: true,
      shipment: { select: { shipmentNumber: true } },
      delivery: { select: { deliveryNumber: true, amountDue: true, amountCollected: true } },
      createdBy: { select: { name: true } },
    },
  })
  if (!collection) throw new AppError('COLLECTION_NOT_FOUND', 'Collection not found.', 404)

  const remaining = money(collection.delivery.amountDue.toString())
    .minus(collection.delivery.amountCollected.toString())
    .toFixed(2)

  // What the money paid, and the fee for sending the goods money outside that is part of this shipment's goods.
  const legs = await prisma.ledgerEntry.findMany({ where: { referenceType: 'COLLECTION', referenceId: collection.id, account: { type: 'CUSTOMER' }, reversesEntryId: null }, select: { type: true, appliesTo: true, credit: true } })
  const sum = (rows: typeof legs) => rows.reduce((t, l) => t.plus(l.credit.toString()), money(0))
  const goodsPart = money(sum(legs.filter((l) => l.type === 'PAYMENT' && l.appliesTo === 'GOODS')))
  const shippingPart = money(sum(legs.filter((l) => l.type === 'COLLECTION')))
  const shipment = goodsPart.gt(0) ? await prisma.shipment.findUnique({ where: { id: collection.shipmentId }, select: { receivingId: true, receivingLine: { select: { receivingId: true } } } }) : null
  const receivingId = shipment?.receivingId ?? shipment?.receivingLine?.receivingId
  const feeRow = receivingId ? await prisma.ledgerEntry.aggregate({ where: { referenceType: 'RECEIVING', referenceId: receivingId, type: 'ADDITIONAL_FEE', reversalId: null, reversesEntryId: null, account: { customerId: collection.customerId } }, _sum: { debit: true } }) : null
  return { collection, remaining, shippingPart, goodsPart, transferFee: money(feeRow?._sum.debit?.toString() ?? 0) }
}

export async function getPackingListData(prisma: PrismaClient, receivingId: string) {
  const receiving = await prisma.receiving.findUnique({
    where: { id: receivingId },
    include: {
      customer: true,
      merchant: true,
      goodsType: true,
      shipment: { select: { shipmentNumber: true } },
      lines: {
        orderBy: { sortOrder: 'asc' },
        include: {
          customer: { select: { id: true, code: true, name: true } },
          goodsType: { select: { id: true, name: true } },
          shipment: { select: { shipmentNumber: true } },
        },
      },
    },
  })
  if (!receiving) throw new AppError('RECEIVING_NOT_FOUND', 'Receiving not found.', 404)
  return receiving
}

export async function getLoadManifestData(prisma: PrismaClient, loadId: string) {
  const load = await prisma.load.findUnique({
    where: { id: loadId },
    include: {
      airportPort: true,
      shipments: {
        include: { customer: true, goodsType: true },
        orderBy: { shipmentNumber: 'asc' },
      },
    },
  })
  if (!load) throw new AppError('LOAD_NOT_FOUND', 'Load not found.', 404)

  const totalParcels = load.shipments.reduce((sum, s) => sum + s.parcels, 0)
  const totalPieces = load.shipments.reduce((sum, s) => sum + s.pieces, 0)
  const totalWeight = load.shipments.reduce(
    (sum, s) => sum.plus(s.weightKg.toString()),
    d(0),
  )

  return {
    load,
    totals: {
      parcels: totalParcels,
      pieces: totalPieces,
      weightKg: weight(totalWeight.toString()).toFixed(3),
    },
  }
}

export async function getDriverSheetData(
  prisma: PrismaClient,
  driverId: string,
  input: { date?: Date },
) {
  const driver = await prisma.driver.findUnique({
    where: { id: driverId },
    include: { areas: { include: { area: true } } },
  })
  if (!driver) throw new AppError('DRIVER_NOT_FOUND', 'Driver not found.', 404)

  // The day in Lebanon, whatever time zone the server runs in.
  const dayStart = startOfBusinessDay(input.date)
  const dayEnd = new Date(dayStart.getTime() + 86_400_000 - 1)

  const deliveries = await prisma.delivery.findMany({
    where: {
      driverId,
      // The jobs still to do, and what he delivered on this day (not every delivery he ever made).
      OR: [
        { deliveryStatus: { in: ['ASSIGNED', 'OUT_FOR_DELIVERY', 'DELAYED', 'RESCHEDULED'] } },
        { deliveryStatus: 'DELIVERED', deliveredAt: { gte: dayStart, lte: dayEnd } },
      ],
    },
    include: {
      customer: true,
      area: true,
      currency: true,
      shipment: { select: { shipmentNumber: true, parcels: true, weightKg: true } },
      load: { select: { loadNumber: true } },
    },
    orderBy: [{ area: { name: 'asc' } }, { customer: { name: 'asc' } }],
    take: MAX_EXPORT_ROWS,
  })

  return { driver, deliveries, sheetDate: new Date(`${businessDay(input.date ?? new Date())}T12:00:00Z`) }
}

export async function getCollectionsReportData(
  prisma: PrismaClient,
  input: {
    driverId?: string
    customerId?: string
    currencyId?: string
    collectedFrom?: Date
    collectedTo?: Date
  },
) {
  const where: Prisma.CollectionWhereInput = { reversedAt: null }
  if (input.driverId) where.driverId = input.driverId
  if (input.customerId) where.customerId = input.customerId
  if (input.currencyId) where.currencyId = input.currencyId
  if (input.collectedFrom || input.collectedTo) {
    where.collectedAt = {}
    if (input.collectedFrom) where.collectedAt.gte = input.collectedFrom
    if (input.collectedTo) where.collectedAt.lte = input.collectedTo
  }

  const collections = await prisma.collection.findMany({
    where,
    take: MAX_EXPORT_ROWS,
    orderBy: { collectedAt: 'desc' },
    include: {
      currency: true,
      customer: { select: { code: true, name: true } },
      driver: { select: { code: true, name: true } },
    },
  })

  const totalsByCurrency = new Map<string, ReturnType<typeof d>>()
  for (const c of collections) {
    const code = c.currency.code
    totalsByCurrency.set(code, (totalsByCurrency.get(code) ?? d(0)).plus(c.amount.toString()))
  }

  return {
    collections,
    totalsByCurrency: [...totalsByCurrency.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([code, amount]) => ({ code, amount: money(amount).toFixed(2) })),
  }
}
