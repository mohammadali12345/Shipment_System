import { apiRequest, buildQuery } from './client'
import type { ReportParams, ReportResponse } from './types'

export const reportsApi = {
  get: (params: ReportParams) =>
    apiRequest<ReportResponse>(
      `/reports/${params.reportKey}${buildQuery({
        dateFrom: params.dateFrom,
        dateTo: params.dateTo,
        currencyId: params.currencyId,
        driverId: params.driverId,
        customerId: params.customerId,
        category: params.category,
        page: params.page,
        pageSize: params.pageSize,
      })}`,
      { signal: params.signal },
    ),
}
