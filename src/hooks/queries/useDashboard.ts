import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { dashboardApi } from '../../api/dashboard'
import { queryKeys } from './keys'

export function useDashboard() {
  return useQuery({
    queryKey: queryKeys.dashboard,
    queryFn: ({ signal }) => dashboardApi.get(signal),
    refetchInterval: 60_000,
  })
}

export function useDashboardAnalytics(days: 7 | 30 | 90) {
  return useQuery({
    queryKey: [...queryKeys.dashboard, 'analytics', days],
    queryFn: ({ signal }) => dashboardApi.analytics(days, signal),
    refetchInterval: 120_000,
    placeholderData: (prev) => prev,
  })
}

export function useInvalidateDashboard() {
  const queryClient = useQueryClient()
  return () => queryClient.invalidateQueries({ queryKey: queryKeys.dashboard })
}

export function useUpdateDashboardLoadStatus() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async ({ id, status }: { id: string; status: 'PREPARING' | 'LOADING' | 'ON_THE_WAY' | 'ARRIVED' | 'UNLOADING' | 'READY_FOR_DELIVERY' | 'CLOSED' }) => {
      const { loadsApi } = await import('../../api/loads')
      return loadsApi.updateStatus(id, status)
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.dashboard })
      queryClient.invalidateQueries({ queryKey: ['loads'] })
    },
  })
}
