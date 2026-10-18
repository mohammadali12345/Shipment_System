import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { cashControlApi, type CashMovementKind, type ReverseInput } from '../../api/cashControl'
import { ONLINE_REQUIRED, assertOnlineForMutation } from '../../offline/requireOnline'

/** Every screen that shows money must refresh after a money change. */
function useRefreshMoney() {
  const queryClient = useQueryClient()
  return () => {
    void queryClient.invalidateQueries()
  }
}

export function useCashSummary() {
  return useQuery({ queryKey: ['cash', 'summary'], queryFn: ({ signal }) => cashControlApi.summary(signal), staleTime: 10_000 })
}

export function useCashMovements(accountId?: string) {
  return useQuery({
    queryKey: ['cash', 'movements', accountId ?? 'all'],
    queryFn: ({ signal }) => cashControlApi.movements({ accountId, pageSize: 20 }, signal),
  })
}

export function useCashCounts(status?: string) {
  return useQuery({
    queryKey: ['cash', 'counts', status ?? 'all'],
    queryFn: ({ signal }) => cashControlApi.counts({ status, pageSize: 20 }, signal),
  })
}

export function useReverse() {
  const refresh = useRefreshMoney()
  return useMutation({
    mutationFn: async (input: ReverseInput) => {
      await assertOnlineForMutation(ONLINE_REQUIRED)
      return cashControlApi.reverse(input)
    },
    onSuccess: refresh,
  })
}

export function useRecordCashMovement() {
  const refresh = useRefreshMoney()
  return useMutation({
    mutationFn: async (input: { kind: CashMovementKind; accountId: string; amount: string; person?: string; reason: string; occurredAt?: string; confirmDuplicate?: boolean }) => {
      await assertOnlineForMutation(ONLINE_REQUIRED)
      return cashControlApi.recordMovement(input)
    },
    onSuccess: refresh,
  })
}

export function useRecordCashCount() {
  const refresh = useRefreshMoney()
  return useMutation({
    mutationFn: async (input: { accountId: string; countedAmount: string; explanation?: string }) => {
      await assertOnlineForMutation(ONLINE_REQUIRED)
      return cashControlApi.recordCount(input)
    },
    onSuccess: refresh,
  })
}

export function useDecideCashCount() {
  const refresh = useRefreshMoney()
  return useMutation({
    mutationFn: async (input: { id: string; decision: 'APPROVE' | 'REJECT'; note?: string }) => {
      await assertOnlineForMutation(ONLINE_REQUIRED)
      return cashControlApi.decideCount(input.id, { decision: input.decision, note: input.note })
    },
    onSuccess: refresh,
  })
}

export function useDataChecks(enabled = true) {
  return useQuery({ queryKey: ['cash', 'data-checks'], queryFn: ({ signal }) => cashControlApi.dataChecks(signal), enabled, staleTime: 0 })
}

export function useApprovalLimits() {
  return useQuery({ queryKey: ['cash', 'approval-limits'], queryFn: ({ signal }) => cashControlApi.approvalLimits(signal) })
}

export function useSaveApprovalLimits() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (limits: Record<string, string | null>) => {
      await assertOnlineForMutation(ONLINE_REQUIRED)
      return cashControlApi.saveApprovalLimits(limits)
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['cash', 'approval-limits'] }),
  })
}
