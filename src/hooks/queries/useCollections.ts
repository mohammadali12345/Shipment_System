import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { collectionsApi, type RecordCollectionInput } from '../../api/collections'
import type { CollectionListParams } from '../../api/types'
import { ONLINE_REQUIRED, assertOnlineForMutation } from '../../offline/requireOnline'
import { queryKeys } from './keys'

export function useCollections(filters: CollectionListParams = {}) {
  return useQuery({
    queryKey: queryKeys.collections.list(filters),
    queryFn: ({ signal }) => collectionsApi.list({ ...filters, signal }),
    placeholderData: (prev) => prev,
  })
}

export function useRecordCollection() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (input: RecordCollectionInput) => {
      await assertOnlineForMutation(ONLINE_REQUIRED)
      return collectionsApi.record(input)
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['collections'] })
      queryClient.invalidateQueries({ queryKey: ['deliveries'] })
      queryClient.invalidateQueries({ queryKey: ['delivery'] })
      queryClient.invalidateQueries({ queryKey: queryKeys.drivers.all })
      queryClient.invalidateQueries({ queryKey: ['driver'] })
      queryClient.invalidateQueries({ queryKey: ['customer'] })
      queryClient.invalidateQueries({ queryKey: queryKeys.customers.all })
    },
  })
}
