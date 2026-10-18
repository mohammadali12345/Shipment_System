import { useQuery } from '@tanstack/react-query'
import type { PickerQuery } from '../../components/forms/RemotePicker'
import { accountsApi } from '../../api/accounts'
import { driversApi } from '../../api/drivers'
import { employeesApi } from '../../api/employees'
import { loadsApi } from '../../api/loads'
import { merchantsApi } from '../../api/merchants'
import { mapMethodLabel } from '../../lib/apiStatusMaps'
import type { ApiAccountListItem } from '../../api/types'

const PICKER_PAGE = 20

/** Merchants matching the text typed (code, name or phone), 20 at a time. */
export function useMerchantPicker(search: string): PickerQuery {
  const q = useQuery({
    queryKey: ['picker', 'merchants', search],
    queryFn: ({ signal }) => merchantsApi.list({ search: search || undefined, page: 1, pageSize: PICKER_PAGE, signal }),
    placeholderData: (prev) => prev,
    staleTime: 15_000,
  })
  return {
    loading: q.isFetching,
    total: q.data?.pagination.total,
    options: (q.data?.data ?? []).map((m) => ({ id: m.id, label: `${m.code} · ${m.name}`, detail: m.phone ?? undefined })),
  }
}

/** Loads matching the text typed (load number, origin, destination). */
export function useLoadPicker(search: string, filters: { status?: string; method?: string } = {}): PickerQuery {
  const q = useQuery({
    queryKey: ['picker', 'loads', search, filters.status ?? '', filters.method ?? ''],
    queryFn: ({ signal }) => loadsApi.list({ search: search || undefined, status: filters.status, method: filters.method, page: 1, pageSize: PICKER_PAGE, signal }),
    placeholderData: (prev) => prev,
    staleTime: 15_000,
  })
  return {
    loading: q.isFetching,
    total: q.data?.pagination.total,
    options: (q.data?.data ?? []).map((l) => ({ id: l.id, label: l.loadNumber, detail: [mapMethodLabel(l.method), l.status.replace(/_/g, ' ').toLowerCase()].join(' · ') })),
  }
}

/** Accounts (customers, merchants, drivers, employees, cashboxes) matching the text typed. */
export function useAccountPicker(search: string, filters: { type?: string; outstanding?: boolean; currencyId?: string } = {}): PickerQuery {
  const q = useQuery({
    queryKey: ['picker', 'accounts', search, filters.type ?? '', String(filters.outstanding ?? ''), filters.currencyId ?? ''],
    queryFn: ({ signal }) => accountsApi.list({ search: search || undefined, type: filters.type, outstanding: filters.outstanding, currencyId: filters.currencyId, page: 1, pageSize: PICKER_PAGE, signal }),
    placeholderData: (prev) => prev,
    staleTime: 15_000,
  })
  return {
    loading: q.isFetching,
    total: q.data?.pagination.total,
    options: (q.data?.data ?? []).map((a: ApiAccountListItem) => ({
      id: a.id,
      label: a.type === 'INTERNAL' ? `${a.name || 'Cashbox'} (${a.currency.code})` : `${a.name}${a.code && a.code !== '—' ? ` · ${a.code}` : ''}`,
      detail: `${a.type.charAt(0)}${a.type.slice(1).toLowerCase()} · ${a.currency.code}`,
      data: a,
    })),
  }
}

/**
 * Every driver or employee that matches, fetched 100 at a time until all are loaded (the server caps one page at 100).
 * These lists are short, so a plain pick-list stays usable, but nobody is ever cut off.
 */
async function fetchAll<T>(load: (page: number) => Promise<{ data: T[]; pagination: { total: number } }>): Promise<T[]> {
  const all: T[] = []
  for (let page = 1; page <= 20; page += 1) {
    const result = await load(page)
    all.push(...result.data)
    if (all.length >= result.pagination.total || result.data.length === 0) break
  }
  return all
}

export function useAllDrivers(filters: { status?: string; areaId?: string } = {}, options: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: ['all', 'drivers', filters.status ?? '', filters.areaId ?? ''],
    queryFn: () => fetchAll((page) => driversApi.list({ ...filters, page, pageSize: 100 })),
    staleTime: 30_000,
    enabled: options.enabled ?? true,
  })
}

export function useAllEmployees(filters: { status?: string } = {}, options: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: ['all', 'employees', filters.status ?? ''],
    queryFn: () => fetchAll((page) => employeesApi.list({ ...filters, page, pageSize: 100 })),
    staleTime: 30_000,
    enabled: options.enabled ?? true,
  })
}

/** Ready-made pickers for the common cases (named like hooks so they can be passed straight to a picker). */
export const useLoadSearch = (search: string) => useLoadPicker(search)
export const useAccountSearchIn = (search: string, filters: { type?: string; outstanding?: boolean; currencyId?: string }) => useAccountPicker(search, filters)
export const useAccountSearch = (search: string) => useAccountPicker(search)
export const useOutstandingAccountSearch = (search: string) => useAccountPicker(search, { outstanding: true })
export const useCashboxSearch = (search: string) => useAccountPicker(search, { type: 'INTERNAL' })
