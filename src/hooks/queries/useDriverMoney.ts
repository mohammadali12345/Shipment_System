import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  driverMoneyApi,
  type CreateHandoverInput,
  type DriverCashLegInput,
} from '../../api/driverMoney'
import { refreshMoney } from './refreshMoney'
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

/** Everything that happened to a driver's money. Without a driver id: the signed-in driver's own. */
export function useDriverMoneyHistory(driverId: string | undefined, limit: number) {
  return useQuery({
    queryKey: driverId ? [...KEY, 'driver', driverId, 'history', limit] : [...KEY, 'mine', 'history', limit],
    queryFn: ({ signal }) => driverMoneyApi.history(driverId, limit, signal),
    placeholderData: (prev) => prev,
  })
}

export function useHandovers(params: { page?: number; pageSize?: number; driverId?: string; from?: string; to?: string } = {}) {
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
    onSuccess: () => refreshMoney(queryClient),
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
