import { buildQuery } from './client'
import { downloadFromApi, openDocumentFromApi } from './download'

export interface StatementParams {
  from?: string
  to?: string
  currencyId?: string
  entryType?: string
}

export interface CollectionReportParams {
  driverId?: string
  customerId?: string
  currencyId?: string
  collectedFrom?: string
  collectedTo?: string
}

export interface ReportPdfParams {
  dateFrom?: string
  dateTo?: string
  currencyId?: string
  category?: string
}

export const documentsApi = {
  customerStatementPdf: (customerId: string, params: StatementParams = {}, print = false) => {
    const path = `/documents/customers/${customerId}/statement${buildQuery({ ...params })}`
    return print
      ? openDocumentFromApi({ path, defaultFilename: 'Customer-Statement.pdf' })
      : downloadFromApi({ path, defaultFilename: 'Customer-Statement.pdf' })
  },

  accountStatementPdf: (accountId: string, params: StatementParams = {}, print = false) => {
    const path = `/documents/accounts/${accountId}/statement${buildQuery({ ...params })}`
    return print
      ? openDocumentFromApi({ path, defaultFilename: 'Account-Statement.pdf' })
      : downloadFromApi({ path, defaultFilename: 'Account-Statement.pdf' })
  },

  collectionReceiptPdf: (collectionId: string, print = false) => {
    const path = `/documents/collections/${collectionId}/receipt`
    return print
      ? openDocumentFromApi({ path, defaultFilename: 'Collection-Receipt.pdf' })
      : downloadFromApi({ path, defaultFilename: 'Collection-Receipt.pdf' })
  },

  paymentReceiptPdf: (entryId: string, print = false) => {
    const path = `/documents/payments/${entryId}/receipt`
    return print
      ? openDocumentFromApi({ path, defaultFilename: 'Payment-Receipt.pdf' })
      : downloadFromApi({ path, defaultFilename: 'Payment-Receipt.pdf' })
  },

  packingListPdf: (receivingId: string, print = false) => {
    const path = `/documents/receivings/${receivingId}/packing-list`
    return print
      ? openDocumentFromApi({ path, defaultFilename: 'Packing-List.pdf' })
      : downloadFromApi({ path, defaultFilename: 'Packing-List.pdf' })
  },

  loadManifestPdf: (loadId: string, print = false) => {
    const path = `/documents/loads/${loadId}/manifest`
    return print
      ? openDocumentFromApi({ path, defaultFilename: 'Load-Manifest.pdf' })
      : downloadFromApi({ path, defaultFilename: 'Load-Manifest.pdf' })
  },

  driverDeliverySheetPdf: (driverId: string, params: { date?: string } = {}, print = false) => {
    const path = `/documents/drivers/${driverId}/delivery-sheet${buildQuery(params)}`
    return print
      ? openDocumentFromApi({ path, defaultFilename: 'Driver-Sheet.pdf' })
      : downloadFromApi({ path, defaultFilename: 'Driver-Sheet.pdf' })
  },

  collectionReportPdf: (params: CollectionReportParams = {}, print = false) => {
    const path = `/documents/reports/collections${buildQuery({ ...params })}`
    return print
      ? openDocumentFromApi({ path, defaultFilename: 'Collection-Report.pdf' })
      : downloadFromApi({ path, defaultFilename: 'Collection-Report.pdf' })
  },

  financialReportPdf: (reportKey: 'expenses' | 'load-profit', params: ReportPdfParams = {}, print = false) => {
    const path = `/documents/reports/${reportKey}/pdf${buildQuery({ ...params })}`
    return print
      ? openDocumentFromApi({ path, defaultFilename: `${reportKey}-report.pdf` })
      : downloadFromApi({ path, defaultFilename: `${reportKey}-report.pdf` })
  },
}
