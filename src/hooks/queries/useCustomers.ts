import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { checkApiHealth } from '../../api/client'
import { customersApi, type CreateCustomerInput, type UpdateCustomerInput } from '../../api/customers'
import type { ListParams } from '../../api/types'
import { useAuth } from '../../app/providers/AuthProvider'
import { enqueueCustomerCreate } from '../../offline/offlineMutations'
import { getOfflineEnabled } from '../../offline/preferences'
import { queryKeys } from './keys'

export type CreateCustomerResult =
  | { mode: 'online'; id: string; name: string; code?: string }
  | { mode: 'queued'; tempId: string; name: string }

export function useCustomers(filters: ListParams = {}) {
  return useQuery({
    queryKey: queryKeys.customers.list(filters),
    queryFn: ({ signal }) => customersApi.list({ ...filters, signal }),
    placeholderData: (prev) => prev,
  })
}

/** The customer picker's search. Kept for a minute so reopening the list is instant. */
export function useCustomerLookup(q: string, opts: { activeOnly?: boolean; limit?: number; enabled?: boolean } = {}) {
  const params = { q: q.trim(), activeOnly: opts.activeOnly ?? true, limit: opts.limit ?? 12 }
  return useQuery({
    queryKey: queryKeys.customers.lookup(params),
    queryFn: ({ signal }) => customersApi.lookup(params, signal),
    enabled: opts.enabled ?? true,
    staleTime: 60_000,
    // A picker must answer fast: one quick retry, then the error and a Try again button.
    retry: 1,
    retryDelay: 400,
    placeholderData: (prev) => prev,
  })
}

/** Everything already recorded for one customer, for the Add Goods form (no money). */
export function useCustomerReceivingContext(id: string | null | undefined) {
  return useQuery({
    queryKey: queryKeys.customers.receivingContext(id ?? ''),
    queryFn: ({ signal }) => customersApi.receivingContext(id!, signal),
    enabled: Boolean(id),
    staleTime: 15_000,
  })
}

export function useCustomer(id: string | undefined) {
  return useQuery({
    queryKey: queryKeys.customers.detail(id ?? ''),
    queryFn: ({ signal }) => customersApi.get(id!, signal),
    enabled: Boolean(id),
    staleTime: 0,
    refetchOnMount: 'always',
  })
}

export function useCreateCustomer() {
  const queryClient = useQueryClient()
  const { user } = useAuth()
  return useMutation({
    mutationFn: async (input: CreateCustomerInput): Promise<CreateCustomerResult> => {
      const offlineOn = getOfflineEnabled()
      let apiOk = navigator.onLine
      if (apiOk) {
        try {
          apiOk = await checkApiHealth()
        } catch {
          apiOk = false
        }
      }
      if (offlineOn && !apiOk) {
        if (!user) throw new Error('Sign in required to queue offline changes.')
        const q = await enqueueCustomerCreate(input, { id: user.id, email: user.email })
        return { mode: 'queued', tempId: q.tempId, name: input.name }
      }
      if (!apiOk) {
        throw new Error('Creating a customer requires a connection to the server.')
      }
      const created = await customersApi.create(input)
      return { mode: 'online', id: created.id, name: created.name, code: created.code }
    },
    onSuccess: (result) => {
      if (result.mode === 'online') {
        queryClient.invalidateQueries({ queryKey: queryKeys.customers.all })
      }
    },
  })
}

export function useUpdateCustomer(id: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: UpdateCustomerInput) => customersApi.update(id, input),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.customers.all })
      queryClient.invalidateQueries({ queryKey: queryKeys.customers.detail(id) })
    },
  })
}

export function useCustomerCodePreview() {
  return useQuery({
    queryKey: [...queryKeys.customers.all, 'code-preview'],
    queryFn: ({ signal }) => customersApi.codePreview(signal),
    staleTime: 30_000,
  })
}

export function useCustomerDuplicateCheck(phone: string, name: string, excludeId?: string) {
  const enabled = phone.trim().length >= 6 || name.trim().length >= 3
  return useQuery({
    queryKey: [...queryKeys.customers.all, 'dup', phone, name, excludeId],
    queryFn: ({ signal }) =>
      customersApi.duplicateCheck(
        {
          phone: phone.trim() || undefined,
          name: name.trim() || undefined,
          excludeId,
        },
        signal,
      ),
    enabled,
    staleTime: 10_000,
  })
}

export function useDeleteCustomer() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => customersApi.delete(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.customers.all })
    },
  })
}
