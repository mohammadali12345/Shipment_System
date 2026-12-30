import { useQuery } from '@tanstack/react-query'
import { masterDataApi } from '../../api/masterData'
import { queryKeys } from './keys'

export function useAreas(options: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: queryKeys.master.areas,
    queryFn: () => masterDataApi.areas(),
    staleTime: 5 * 60_000,
    enabled: options.enabled ?? true,
  })
}

export function useGoodsTypes() {
  return useQuery({
    queryKey: queryKeys.master.goodsTypes,
    queryFn: () => masterDataApi.goodsTypes(),
    staleTime: 5 * 60_000,
  })
}

export function useExpenseCategories() {
  return useQuery({
    queryKey: queryKeys.master.expenseCategories,
    queryFn: () => masterDataApi.expenseCategories(),
    staleTime: 5 * 60_000,
  })
}

export function useGoodsCommission() {
  return useQuery({
    queryKey: queryKeys.master.goodsCommission,
    queryFn: () => masterDataApi.goodsCommission(),
    staleTime: 60_000,
  })
}

/** Standard money-transfer fee (percent) charged to customers. 0 until the Admin sets it. */
export function useTransferFee(enabled = true) {
  return useQuery({
    queryKey: queryKeys.master.transferFee,
    queryFn: () => masterDataApi.transferFee(),
    staleTime: 60_000,
    enabled,
  })
}

export function useCurrencies() {
  return useQuery({
    queryKey: queryKeys.master.currencies,
    queryFn: () => masterDataApi.currencies(),
    staleTime: 5 * 60_000,
  })
}

export function useAirportsPorts() {
  return useQuery({
    queryKey: queryKeys.master.airportsPorts,
    queryFn: () => masterDataApi.airportsPorts(),
    staleTime: 5 * 60_000,
  })
}

export function usePricingRules() {
  return useQuery({
    queryKey: queryKeys.master.pricingRules,
    queryFn: () => masterDataApi.pricingRules(),
    staleTime: 5 * 60_000,
  })
}

export function useMerchants(filters: { page?: number; pageSize?: number; search?: string } = {}) {
  return useQuery({
    queryKey: queryKeys.master.merchants(filters),
    queryFn: () => masterDataApi.merchants(filters),
  })
}

export function useDrivers(filters: { page?: number; pageSize?: number; search?: string } = {}) {
  return useQuery({
    queryKey: queryKeys.drivers.list(filters),
    queryFn: () => masterDataApi.drivers(filters),
  })
}

export function useEmployees(filters: { page?: number; pageSize?: number } = {}) {
  return useQuery({
    queryKey: queryKeys.master.employees(filters),
    queryFn: () => masterDataApi.employees(filters),
  })
}
