import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { settingsApi } from '../../api/settings'
import { queryKeys } from './keys'

export function useSettingsBundle() {
  return useQuery({
    queryKey: queryKeys.settings,
    queryFn: ({ signal }) => settingsApi.get(signal),
  })
}

export function useUpdateGeneralSetting() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ key, value }: { key: string; value: unknown }) =>
      settingsApi.updateGeneral(key, value),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.settings })
    },
  })
}

export function useCreateArea() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (name: string) => settingsApi.createArea(name),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.settings })
      queryClient.invalidateQueries({ queryKey: queryKeys.master.areas })
    },
  })
}

export function useUpdateArea() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ id, ...input }: { id: string; name?: string; active?: boolean }) =>
      settingsApi.updateArea(id, input),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.settings })
      queryClient.invalidateQueries({ queryKey: queryKeys.master.areas })
    },
  })
}

export function useCreateGoodsType() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (name: string) => settingsApi.createGoodsType(name),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.settings })
      queryClient.invalidateQueries({ queryKey: queryKeys.master.goodsTypes })
    },
  })
}

export function useUpdatePricingRule() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ id, ratePerKg }: { id: string; ratePerKg: string }) =>
      settingsApi.updatePricingRule(id, { ratePerKg }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.settings })
      queryClient.invalidateQueries({ queryKey: queryKeys.master.pricingRules })
    },
  })
}

export function useUpdateGoodsType() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ id, ...input }: { id: string; name?: string; active?: boolean }) =>
      settingsApi.updateGoodsType(id, input),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.settings })
      queryClient.invalidateQueries({ queryKey: queryKeys.master.goodsTypes })
    },
  })
}

export function useCreateExpenseCategory() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (name: string) => settingsApi.createExpenseCategory(name),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.master.expenseCategories }),
  })
}

export function useUpdateExpenseCategory() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ id, ...input }: { id: string; name?: string; active?: boolean }) =>
      settingsApi.updateExpenseCategory(id, input),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.master.expenseCategories })
      queryClient.invalidateQueries({ queryKey: ['expenses'] })
    },
  })
}

export function useCreateAirportPort() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: { name: string; method: 'AIR' | 'SEA' | 'LAND' }) => settingsApi.createAirportPort(input),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.settings }),
  })
}

export function useUpdateAirportPort() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ id, ...input }: { id: string; name?: string; active?: boolean }) =>
      settingsApi.updateAirportPort(id, input),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.settings }),
  })
}

export function useUpdateCurrency() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ id, ...input }: { id: string; name?: string; symbol?: string | null; active?: boolean }) =>
      settingsApi.updateCurrency(id, input),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.settings }),
  })
}

export function useUpdateNumberSequencePrefix() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ id, prefix }: { id: string; prefix: string }) =>
      settingsApi.updateNumberSequencePrefix(id, prefix),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.settings }),
  })
}
