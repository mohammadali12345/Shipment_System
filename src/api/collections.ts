import { apiRequest, buildQuery, newClientMutationId } from './client'
import type {
  ApiCollectionListItem,
  CollectionListParams,
  CollectionListSummary,
  PaginatedResponse,
} from './types'

export interface RecordCollectionInput {
  deliveryId: string
  amount: string
  paymentMethod: string
  reference?: string
  notes?: string
  clientMutationId?: string
  cashboxAccountId?: string
  /** The customer intentionally pays more than is left: the server keeps the extra as an advance only when true. */
  confirmAdvance?: boolean
}

export type CollectionListResponse = PaginatedResponse<ApiCollectionListItem> & {
  summary: CollectionListSummary
}

export const collectionsApi = {
  list: (params: CollectionListParams = {}) =>
    apiRequest<CollectionListResponse>(
      `/collections${buildQuery({
        page: params.page,
        pageSize: params.pageSize,
        search: params.search,
        deliveryId: params.deliveryId,
        shipmentId: params.shipmentId,
        customerId: params.customerId,
        driverId: params.driverId,
        currencyId: params.currencyId,
        collectedFrom: params.collectedFrom,
        collectedTo: params.collectedTo,
      })}`,
      { signal: params.signal },
    ),

  record: (input: RecordCollectionInput) =>
    apiRequest<ApiCollectionListItem>('/collections', {
      method: 'POST',
      body: { ...input, clientMutationId: input.clientMutationId ?? newClientMutationId() },
    }),
}
