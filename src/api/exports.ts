import { buildQuery } from './client'
import { downloadFromApi } from './download'

export type ExportFormat = 'csv' | 'xlsx'

export interface CustomerExportParams {
  format?: ExportFormat
  search?: string
  status?: string
  areaId?: string
  balanceFilter?: string
  ids?: string[]
}

export interface ShipmentExportParams {
  format?: ExportFormat
  search?: string
  status?: string
  loadId?: string
  customerId?: string
  method?: string
  loadAssignment?: string
}

export interface CollectionExportParams {
  format?: ExportFormat
  search?: string
  deliveryId?: string
  shipmentId?: string
  customerId?: string
  driverId?: string
  currencyId?: string
  collectedFrom?: string
  collectedTo?: string
}

export interface AccountLedgerExportParams {
  format?: ExportFormat
  from?: string
  to?: string
  entryType?: string
}

export interface ReportExportParams {
  format?: ExportFormat
  dateFrom?: string
  dateTo?: string
  currencyId?: string
  driverId?: string
  customerId?: string
  category?: string
}

export interface DebtsExportParams {
  format?: ExportFormat
  search?: string
  accountType?: string
  direction?: string
  currencyId?: string
}

export interface ReceivingExportParams {
  format?: ExportFormat
  search?: string
  status?: string
  merchantId?: string
  goodsTypeId?: string
}

export interface ExpenseExportParams {
  format?: ExportFormat
  search?: string
  loadId?: string
  category?: string
  currencyId?: string
  loadLinked?: boolean
  office?: string
  from?: string
  to?: string
}

export interface DeliveryExportParams {
  format?: ExportFormat
  search?: string
  status?: string
  paymentStatus?: string
  driverId?: string
  areaId?: string
  loadId?: string
  customerId?: string
}

export interface LoadExportParams {
  format?: ExportFormat
  search?: string
  status?: string
  method?: string
}

export const exportsApi = {
  customers: (params: CustomerExportParams = {}) =>
    downloadFromApi({
      path: `/exports/customers${buildQuery({
        format: params.format ?? 'xlsx',
        search: params.search,
        status: params.status,
        areaId: params.areaId,
        balanceFilter: params.balanceFilter,
        ids: params.ids?.join(','),
      })}`,
      defaultFilename: 'Customers-Export.xlsx',
    }),

  debts: (params: DebtsExportParams = {}) =>
    downloadFromApi({
      path: `/exports/debts${buildQuery({ format: params.format ?? 'xlsx', ...params })}`,
      defaultFilename: 'Debts-Export.xlsx',
    }),

  receivings: (params: ReceivingExportParams = {}) =>
    downloadFromApi({
      path: `/exports/receivings${buildQuery({ format: params.format ?? 'xlsx', ...params })}`,
      defaultFilename: 'Receivings-Export.xlsx',
    }),

  expenses: (params: ExpenseExportParams = {}) =>
    downloadFromApi({
      path: `/exports/expenses${buildQuery({
        format: params.format ?? 'xlsx',
        search: params.search,
        loadId: params.loadId,
        category: params.category,
        currencyId: params.currencyId,
        loadLinked: params.loadLinked === undefined ? undefined : String(params.loadLinked),
        office: params.office,
        from: params.from,
        to: params.to,
      })}`,
      defaultFilename: 'Expenses-Export.xlsx',
    }),

  deliveries: (params: DeliveryExportParams = {}) =>
    downloadFromApi({
      path: `/exports/deliveries${buildQuery({ format: params.format ?? 'xlsx', ...params })}`,
      defaultFilename: 'Deliveries-Export.xlsx',
    }),

  loads: (params: LoadExportParams = {}) =>
    downloadFromApi({
      path: `/exports/loads${buildQuery({ format: params.format ?? 'xlsx', ...params })}`,
      defaultFilename: 'Loads-Export.xlsx',
    }),

  shipments: (params: ShipmentExportParams = {}) =>
    downloadFromApi({
      path: `/exports/shipments${buildQuery({ format: params.format ?? 'xlsx', ...params })}`,
      defaultFilename: 'Shipments-Export.xlsx',
    }),

  collections: (params: CollectionExportParams = {}) =>
    downloadFromApi({
      path: `/exports/collections${buildQuery({ format: params.format ?? 'xlsx', ...params })}`,
      defaultFilename: 'Collections-Export.xlsx',
    }),

  accountLedger: (accountId: string, params: AccountLedgerExportParams = {}) =>
    downloadFromApi({
      path: `/exports/accounts/${accountId}/ledger${buildQuery({ format: params.format ?? 'xlsx', ...params })}`,
      defaultFilename: 'Account-Statement.xlsx',
    }),

  report: (reportKey: string, params: ReportExportParams = {}) =>
    downloadFromApi({
      path: `/exports/reports/${reportKey}${buildQuery({ format: params.format ?? 'xlsx', ...params })}`,
      defaultFilename: `Report-${reportKey}.xlsx`,
    }),
}
