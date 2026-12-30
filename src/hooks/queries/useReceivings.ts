import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { checkApiHealth } from '../../api/client'
import {
  receivingsApi,
  type CreateReceivingInput,
  type CreateShipmentFromReceivingInput,
  type ReceivingLineInput,
} from '../../api/receivings'
import type { ReceivingListParams } from '../../api/types'
import type { ReceivingOrderRef } from '../../api/receivings'
import { useAuth } from '../../app/providers/AuthProvider'
import { enqueueReceivingCreate } from '../../offline/offlineMutations'
import { getOfflineEnabled } from '../../offline/preferences'
import { queryKeys } from './keys'

export type CreateReceivingResult =
  | { mode: 'online'; id: string; customerId: string; receivingNumber: string; customerParcelSeq: number; parcels: number; orders?: ReceivingOrderRef[] }
  | { mode: 'queued'; tempId: string }

export function useReceivings(filters: ReceivingListParams = {}, options: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: queryKeys.receivings.list(filters),
    queryFn: ({ signal }) => receivingsApi.list({ ...filters, signal }),
    placeholderData: (prev) => prev,
    enabled: options.enabled ?? true,
  })
}

export function useReceiving(id: string | undefined) {
  return useQuery({
    queryKey: queryKeys.receivings.detail(id ?? ''),
    queryFn: ({ signal }) => receivingsApi.get(id!, signal),
    enabled: Boolean(id),
  })
}

export function useCreateReceiving() {
  const queryClient = useQueryClient()
  const { user } = useAuth()
  return useMutation({
    mutationFn: async (input: CreateReceivingInput): Promise<CreateReceivingResult> => {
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
        const q = await enqueueReceivingCreate(input, { id: user.id, email: user.email })
        return { mode: 'queued', tempId: q.tempId }
      }
      if (!apiOk) {
        throw new Error('Creating a receiving requires a connection to the server.')
      }
      const created = await receivingsApi.create(input)
      return { mode: 'online', id: created.id, customerId: created.customerId, receivingNumber: created.receivingNumber, customerParcelSeq: created.customerParcelSeq, parcels: created.parcels, orders: created.orders }
    },
    onSuccess: (result) => {
      if (result.mode === 'online') {
        queryClient.invalidateQueries({ queryKey: ['receivings'] })
        // A shared carton changes the goods and orders of every customer in it.
        queryClient.invalidateQueries({ queryKey: ['customer'] })
        for (const key of ['customers', 'customer-money', 'customer-orders', 'work']) queryClient.invalidateQueries({ queryKey: [key] })
      }
    },
  })
}

export function useConfirmGoods(receivingId: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (input: Parameters<typeof receivingsApi.confirmGoods>[1]) => {
      if (!navigator.onLine || !(await checkApiHealth())) {
        throw new Error('This financial operation requires a connection to the server.')
      }
      return receivingsApi.confirmGoods(receivingId, input)
    },
    onSuccess: () => {
      for (const key of [['receivings'], ['receiving', receivingId], ['accounts'], ['account-ledger'], ['cashboxes'], ['customers'], ['customer-money'], ['customer-orders'], ['merchants-domain'], ['reports']]) {
        queryClient.invalidateQueries({ queryKey: key })
      }
    },
  })
}

/** Bulk weight or goods confirmation. Refreshes every list a confirmed entry can change, whatever the outcome. */
export function useBulkConfirmReceivings() {
  const queryClient = useQueryClient()
  const refresh = () => {
    for (const key of [['receivings'], ['receiving'], ['accounts'], ['account-ledger'], ['customers'], ['customer-money'], ['customer-orders'], ['merchants-domain'], ['reports'], ['dashboard']]) {
      queryClient.invalidateQueries({ queryKey: key })
    }
  }
  const online = async () => {
    if (!navigator.onLine || !(await checkApiHealth())) {
      throw new Error('Confirming goods requires a connection to the server.')
    }
  }
  const weight = useMutation({
    mutationFn: async (items: Array<{ id: string; weightKg: string }>) => { await online(); return receivingsApi.bulkConfirmWeight(items) },
    onSettled: refresh,
  })
  const goods = useMutation({
    mutationFn: async (input: { ids: string[]; responsibility: 'CUSTOMER_DIRECT' | 'COMPANY_ADVANCES'; commissionPercent?: number | string; transferFeePercent?: number }) => {
      await online()
      return receivingsApi.bulkConfirmGoods(input.ids, input.responsibility, input.commissionPercent, input.transferFeePercent)
    },
    onSettled: refresh,
  })
  return { weight, goods }
}

export function useConfirmReceivingWhatsapp(receivingId: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: () => receivingsApi.confirmWhatsapp(receivingId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['receivings'] })
      queryClient.invalidateQueries({ queryKey: ['receiving', receivingId] })
    },
  })
}

export function useCreateShipmentFromReceiving() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async ({
      receivingId,
      input,
    }: {
      receivingId: string
      input: CreateShipmentFromReceivingInput
    }) => {
      if (!navigator.onLine || !(await checkApiHealth())) {
        throw new Error('Creating a shipment requires a connection to the server.')
      }
      return receivingsApi.createShipment(receivingId, input)
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['receivings'] })
      queryClient.invalidateQueries({ queryKey: ['shipments'] })
      queryClient.invalidateQueries({ queryKey: ['customer'] })
    },
  })
}

export function useAddReceivingLines(receivingId: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (lines: ReceivingLineInput[]) => {
      if (!navigator.onLine || !(await checkApiHealth())) {
        throw new Error('Adding lines requires a connection to the server.')
      }
      return receivingsApi.addLines(receivingId, lines)
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['receivings'] })
      queryClient.invalidateQueries({ queryKey: ['receiving', receivingId] })
    },
  })
}
