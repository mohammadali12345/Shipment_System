import { apiRequest, newClientMutationId } from './client'
import { downloadFromApi } from './download'

/** Shipping credit notes (owner decisions 25 Nov 2026). Admin and Owner issue and reverse them. */
export interface ApiCreditNote {
  id: string
  number: string
  shipmentId: string
  shipmentNumber: string | null
  amount: string
  currencyCode: string
  reason: string
  category: 'CANCELLED' | 'RETURNED' | 'EXCEPTIONAL_DELIVERED' | null
  invoiceNumber: string | null
  issuedAt: string
  issuedBy: { id: string; name: string } | null
  reversed: boolean
  reversal: { reason: string; at: string } | null
}

export const creditNotesApi = {
  list: (shipmentId: string) =>
    apiRequest<{ data: ApiCreditNote[]; canIssue: boolean }>(`/shipments/${shipmentId}/credit-notes`),
  issue: (shipmentId: string, input: { amount: string; reason: string; exceptional?: boolean }) =>
    apiRequest<ApiCreditNote>(`/shipments/${shipmentId}/credit-notes`, { method: 'POST', body: { ...input, clientMutationId: newClientMutationId() } }),
  reverse: (shipmentId: string, id: string, reason: string) =>
    apiRequest<unknown>(`/shipments/${shipmentId}/credit-notes/${id}/reverse`, { method: 'POST', body: { reason } }),
  downloadPdf: (id: string, number: string) =>
    downloadFromApi({ path: `/documents/credit-notes/${id}/pdf`, defaultFilename: `Credit-Note-${number}.pdf` }),
  driverCompensation: (deliveryId: string, input: { amount: string; reason: string }) =>
    apiRequest<unknown>(`/deliveries/${deliveryId}/driver-compensation`, { method: 'POST', body: input }),
}
