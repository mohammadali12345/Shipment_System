import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  driverMoneyApi,
  type CreateHandoverInput,
  type DriverCashLegInput,
} from '../../api/driverMoney'
import { ONLINE_REQUIRED, assertOnlineForMutation } from '../../offline/requireOnline'

const KEY = ['driver-money'] as const

export function useDriverMoneyOverview(enabled = true) {
  return useQuery({
    queryKey: [...KEY, 'overview'],
    queryFn: ({ signal }) => driverMoneyApi.overview(signal),
    enabled,
  })
}

/** The signed-in driver's own money. */
export function useMyDriverMoney(enabled = true) {
  return useQuery({
    queryKey: [...KEY, 'mine'],
    queryFn: ({ signal }) => driverMoneyApi.mine(signal),
    enabled,
  })
}

export function useDriverMoney(driverId: string | undefined, enabled = true) {
  return useQuery({
    queryKey: [...KEY, 'driver', driverId],
    queryFn: ({ signal }) => driverMoneyApi.forDriver(driverId!, signal),
    enabled: enabled && Boolean(driverId),
  })
}

export function useHandovers(params: { page?: number; pageSize?: number; driverId?: string } = {}) {
  return useQuery({
    queryKey: [...KEY, 'history', params],
    queryFn: ({ signal }) => driverMoneyApi.handovers(params, signal),
    placeholderData: (prev) => prev,
  })
}

function useMoneyMutation<TInput>(fn: (input: TInput) => Promise<unknown>) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (input: TInput) => {
      await assertOnlineForMutation(ONLINE_REQUIRED)
      return fn(input)
    },
    onSuccess: () => {
      for (const key of [KEY, ['cashboxes'], ['accounts'], ['account-ledger'], ['drivers'], ['driver'], ['reports'], ['dashboard']]) {
        queryClient.invalidateQueries({ queryKey: key })
      }
    },
  })
}

export const useCreateHandover = () =>
  useMoneyMutation((input: CreateHandoverInput) => driverMoneyApi.createHandover(input))
export const useGiveDriverAdvance = () =>
  useMoneyMutation((input: DriverCashLegInput) => driverMoneyApi.giveAdvance(input))
export const useDriverAdvanceRepaid = () =>
  useMoneyMutation((input: DriverCashLegInput) => driverMoneyApi.advanceRepaid(input))
export const usePayDriverEarnings = () =>
  useMoneyMutation((input: DriverCashLegInput) => driverMoneyApi.payEarnings(input))
