import { useQuery } from '@tanstack/react-query'
import { reportsApi } from '../../api/reports'
import type { ReportParams } from '../../api/types'
import { queryKeys } from './keys'

export function useReport(params: ReportParams) {
  const { reportKey, signal, ...filters } = params
  return useQuery({
    queryKey: queryKeys.reports(reportKey, filters as Record<string, unknown>),
    queryFn: ({ signal: querySignal }) =>
      reportsApi.get({ ...params, signal: signal ?? querySignal }),
    enabled: Boolean(reportKey),
    placeholderData: (prev) => prev,
  })
}
