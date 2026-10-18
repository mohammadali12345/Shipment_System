import { ApiError, apiRequest, getApiBaseUrl } from './client'
import type { ImportJob } from '../types/import'

export interface ImportMappingSuggestion {
  jobId: string
  entityType: string
  detectedColumns: Array<{ sourceHeader: string; sampleValues: string[]; suggestedTarget?: string }>
  fieldDefs: Array<{ key: string; label: string; required: boolean }>
  columnMapping: Record<string, string>
  unmapped: string[]
}

export async function listImportJobs(): Promise<ImportJob[]> {
  return apiRequest<ImportJob[]>('/imports')
}

export async function getImportJob(jobId: string): Promise<ImportJob> {
  return apiRequest<ImportJob>(`/imports/${jobId}`)
}

export async function fetchImportMapping(jobId: string): Promise<ImportMappingSuggestion> {
  return apiRequest<ImportMappingSuggestion>(`/imports/${jobId}/mapping`)
}

export async function uploadImportFile(
  entityType: string,
  file: File,
  options?: { allowDuplicateFile?: boolean },
): Promise<ImportJob> {
  if (!navigator.onLine) {
    throw new ApiError('OFFLINE', 'Import requires a connection to the server.', 0)
  }
  const params = new URLSearchParams({ entityType })
  if (options?.allowDuplicateFile) params.set('allowDuplicateFile', 'true')
  const form = new FormData()
  form.append('file', file)
  const res = await fetch(`${getApiBaseUrl()}/imports/upload?${params}`, {
    method: 'POST',
    body: form,
    credentials: 'include',
  })
  const json = (await res.json()) as { error?: { code: string; message: string; details?: Record<string, unknown> } }
  if (!res.ok) {
    const err = json.error ?? { code: 'UNKNOWN', message: 'Upload failed' }
    throw new ApiError(err.code, err.message, res.status, err.details ?? {})
  }
  return json as ImportJob
}

export async function validateImportJob(
  jobId: string,
  body?: { columnMapping?: Record<string, string>; preferDayFirst?: boolean },
): Promise<ImportJob> {
  return apiRequest<ImportJob>(`/imports/${jobId}/validate`, { method: 'POST', body: body ?? {} })
}

export async function commitImportJob(
  jobId: string,
  commitToken: string,
  skipPossibleDuplicates = true,
): Promise<ImportJob> {
  return apiRequest<ImportJob>(`/imports/${jobId}/commit`, {
    method: 'POST',
    body: { commitToken, skipPossibleDuplicates },
  })
}

export function importIssuesDownloadUrl(jobId: string, format: 'csv' | 'xlsx' = 'xlsx'): string {
  return `${getApiBaseUrl()}/imports/${jobId}/issues?format=${format}`
}

export async function exportImportIssues(jobId: string, format: 'csv' | 'xlsx' = 'xlsx'): Promise<void> {
  const res = await fetch(importIssuesDownloadUrl(jobId, format), {
    credentials: 'include',
  })
  if (!res.ok) throw new ApiError('EXPORT_FAILED', 'Could not download import issues.', res.status)
  const blob = await res.blob()
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `import-issues-${jobId.slice(0, 8)}.${format === 'csv' ? 'csv' : 'xlsx'}`
  a.click()
  URL.revokeObjectURL(url)
}
