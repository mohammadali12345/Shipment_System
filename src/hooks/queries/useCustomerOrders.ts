import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  customerOrdersApi,
  type CreateCustomerOrderInput,
  type UpdateCustomerOrderInput,
  type CreateMerchantOrderInput,
  type UpdateMerchantOrderInput,
  type CustomerOrderListParams,
} from '../../api/customerOrders'

const DOMAIN = 'customer-orders'

export const customerOrderKeys = {
  all: [DOMAIN] as const,
  list: (filters: Record<string, unknown>) => [DOMAIN, 'list', filters] as const,
  detail: (id: string) => [DOMAIN, 'detail', id] as const,
}

export function useCustomerOrdersList(filters: CustomerOrderListParams = {}, options: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: customerOrderKeys.list(filters as Record<string, unknown>),
    queryFn: ({ signal }) => customerOrdersApi.list({ ...filters, signal }),
    placeholderData: (prev) => prev,
    enabled: options.enabled ?? true,
  })
}

export function useCustomerOrder(id: string | undefined) {
  return useQuery({
    queryKey: customerOrderKeys.detail(id ?? ''),
    queryFn: ({ signal }) => customerOrdersApi.get(id!, signal),
    enabled: Boolean(id),
  })
}

export function useCreateCustomerOrder() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: CreateCustomerOrderInput) => customerOrdersApi.create(input),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: customerOrderKeys.all }),
  })
}

export function useUpdateCustomerOrder(id: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: UpdateCustomerOrderInput) => customerOrdersApi.update(id, input),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: customerOrderKeys.all })
      queryClient.invalidateQueries({ queryKey: customerOrderKeys.detail(id) })
    },
  })
}

export function useDeleteCustomerOrder() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => customerOrdersApi.remove(id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: customerOrderKeys.all }),
  })
}

export function useCreateMerchantOrder() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: CreateMerchantOrderInput) => customerOrdersApi.createMerchantOrder(input),
    onSuccess: (_, vars) => {
      queryClient.invalidateQueries({ queryKey: customerOrderKeys.all })
      queryClient.invalidateQueries({ queryKey: customerOrderKeys.detail(vars.customerOrderId) })
    },
  })
}

export function useUpdateMerchantOrder(merchantOrderId: string, customerOrderId: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: UpdateMerchantOrderInput) => customerOrdersApi.updateMerchantOrder(merchantOrderId, input),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: customerOrderKeys.all })
      queryClient.invalidateQueries({ queryKey: customerOrderKeys.detail(customerOrderId) })
    },
  })
}

export function useOpenMerchantOrders(merchantId: string | undefined) {
  return useQuery({
    queryKey: [DOMAIN, 'merchant-orders', 'open', merchantId] as const,
    queryFn: ({ signal }) => customerOrdersApi.listOpenMerchantOrders(merchantId!, signal),
    enabled: Boolean(merchantId),
    staleTime: 30_000,
  })
}

export function useConfirmCustomerOrderWhatsapp(customerOrderId: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: () => customerOrdersApi.confirmWhatsapp(customerOrderId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: customerOrderKeys.detail(customerOrderId) })
      queryClient.invalidateQueries({ queryKey: customerOrderKeys.all })
    },
  })
}

export function useConfirmMerchantOrderWhatsapp(customerOrderId: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (merchantOrderId: string) => customerOrdersApi.confirmMerchantWhatsapp(merchantOrderId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: customerOrderKeys.detail(customerOrderId) })
    },
  })
}

export function useIssueOrderInvoice(customerOrderId: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (notes?: string) => customerOrdersApi.issueOrderInvoice(customerOrderId, notes),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: customerOrderKeys.detail(customerOrderId) })
    },
  })
}

export function useRecordOrderDeposit(customerOrderId: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: { amount: string; notes?: string; cashboxAccountId: string; clientMutationId: string; transferFee?: string; feeBorneBy?: 'CUSTOMER' | 'COMPANY' }) =>
      customerOrdersApi.recordDeposit(customerOrderId, input),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: customerOrderKeys.detail(customerOrderId) })
      queryClient.invalidateQueries({ queryKey: customerOrderKeys.all })
      // The deposit is posted to the customer's account and the cashbox.
      for (const key of [['customers'], ['accounts'], ['account-ledger'], ['cashboxes'], ['dashboard']]) {
        queryClient.invalidateQueries({ queryKey: key })
      }
    },
  })
}

export function useOrderDeposits(customerOrderId: string) {
  return useQuery({
    queryKey: [...customerOrderKeys.detail(customerOrderId), 'deposits'],
    queryFn: () => customerOrdersApi.listDeposits(customerOrderId),
    enabled: Boolean(customerOrderId),
  })
}

/** P0-6: Admin / Owner reverse one order deposit with a written reason. */
export function useReverseOrderDeposit(customerOrderId: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: { entryId: string; reason: string }) =>
      customerOrdersApi.reverseDeposit(customerOrderId, input.entryId, input.reason),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: customerOrderKeys.detail(customerOrderId) })
      queryClient.invalidateQueries({ queryKey: customerOrderKeys.all })
      for (const key of [['customers'], ['accounts'], ['account-ledger'], ['cashboxes'], ['dashboard'], ['reversals']]) {
        queryClient.invalidateQueries({ queryKey: key })
      }
    },
  })
}

/** Order Workspace (preview): the whole chain for one order. Refreshes with the order. */
export function useOrderWorkspace(customerOrderId: string | undefined) {
  return useQuery({
    queryKey: [...customerOrderKeys.detail(customerOrderId ?? ''), 'workspace'],
    queryFn: () => customerOrdersApi.workspace(customerOrderId!),
    enabled: Boolean(customerOrderId),
  })
}
