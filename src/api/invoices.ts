import { apiRequest } from './client'
import { downloadFromApi, openDocumentFromApi } from './download'

export interface ApiInvoiceGoodsLine {
  receivingNumber: string
  merchant: string
  currency: string
  value: string
  state: 'NOT_CONFIRMED' | 'CUSTOMER_PAID_DIRECT' | 'COMPANY_FUNDED'
  paidByCustomer: string
  fundedByCompany: string
  commissionPercent: string
  commission: string
  transferFeePercent?: string
  transferFee?: string
  owed: string
  paidEstimated: string
}

export interface ApiInvoiceShipmentLine {
  shipmentId: string
  shipmentNumber: string
  date: string
  method: 'AIR' | 'SEA' | 'LAND'
  parcels: number
  weightKg: string
  ratePerKg: string
  goodsType: string
  description: string | null
  shippingCharge: string
  deliveryFee: string
  additionalFees: string
  discount: string
  total: string
  charged: boolean
  paidRecorded: string
  paidEstimated: string
  goods: ApiInvoiceGoodsLine | null
}

export interface ApiInvoiceDraft {
  currency: string
  shipments: ApiInvoiceShipmentLine[]
  totals: {
    shipping: string
    deliveryFees: string
    additionalFees: string
    discounts: string
    shippingTotal: string
    goodsFunded: string
    commission: string
    transferFees?: string
    goodsOwed: string
    grandTotal: string
    paidRecorded: string
    paidEstimatedShipping: string
    paidEstimatedGoods: string
    paidDeposit?: string
    creditNotes?: string
    goodsRefunds?: string
    paidTotal: string
    remaining: string
  }
  remarks: string[]
}

export interface ApiInvoiceListItem {
  id: string
  invoiceNumber: string
  issuedAt: string
  currencyCode: string
  totalAmount: string
  remainingAmount: string
  shipmentCount: number
  shipmentIds: string[]
  /** VOID invoices stay readable; the saved copy is never changed. */
  status: 'ISSUED' | 'VOID'
  voidedAt: string | null
  voidReason: string | null
  replaces: { id: string; invoiceNumber: string } | null
  replacedBy: { id: string; invoiceNumber: string } | null
}

export interface ApiInvoiceableShipment {
  id: string
  shipmentNumber: string
  createdAt: string
  status: string
  method: 'AIR' | 'SEA' | 'LAND'
  parcels: number
  weightKg: string
  finalShippingCharge: string
  shippingCurrency: { code: string }
  /** Numbers of the invoices (not void) this shipment is on. */
  onInvoices: string[]
  /** Numbers of voided invoices it used to be on. */
  onVoidInvoices?: string[]
}

export const invoicesApi = {
  list: (customerId: string, signal?: AbortSignal) => apiRequest<ApiInvoiceListItem[]>(`/invoices/customers/${customerId}`, { signal }),
  shipments: (customerId: string, signal?: AbortSignal) =>
    apiRequest<ApiInvoiceableShipment[]>(`/invoices/customers/${customerId}/shipments`, { signal }),
  preview: (input: { customerId: string; shipmentIds: string[]; notes?: string }) =>
    apiRequest<ApiInvoiceDraft>('/invoices/preview', { method: 'POST', body: input }),
  issue: (input: { customerId: string; shipmentIds: string[]; notes?: string; clientMutationId: string; replacesInvoiceId?: string }) =>
    apiRequest<{ id: string; invoiceNumber: string }>('/invoices', { method: 'POST', body: input }),
  /** Voids an invoice. The saved copy is not touched; payments and balances do not change. */
  voidInvoice: (id: string, reason: string) =>
    apiRequest<{ id: string }>(`/invoices/${id}/void`, { method: 'POST', body: { reason } }),
  /** Branded copy, saved to the computer. */
  downloadPdf: (id: string, invoiceNumber: string) =>
    downloadFromApi({ path: `/invoices/${id}/pdf?mode=download`, defaultFilename: `${invoiceNumber}.pdf` }),
  /** Plain black-and-white copy, opened ready to print. */
  printPdf: (id: string, invoiceNumber: string) =>
    openDocumentFromApi({ path: `/invoices/${id}/pdf?mode=print`, defaultFilename: `${invoiceNumber}-print.pdf` }),
}
