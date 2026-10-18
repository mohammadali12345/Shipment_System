import { ApiError, apiErrorMessage, getApiBaseUrl, markSignedOut } from './client'

export interface DownloadOptions {
  path: string
  method?: 'GET' | 'POST'
  body?: unknown
  auth?: boolean
  defaultFilename?: string
}

function parseFilename(contentDisposition: string | null, fallback: string): string {
  if (!contentDisposition) return fallback
  const match = /filename="([^"]+)"/i.exec(contentDisposition)
  if (match?.[1]) return match[1]
  const starMatch = /filename\*=UTF-8''([^;]+)/i.exec(contentDisposition)
  if (starMatch?.[1]) return decodeURIComponent(starMatch[1])
  return fallback
}

export async function downloadFromApi(options: DownloadOptions): Promise<string> {
  if (!navigator.onLine) {
    throw new ApiError('OFFLINE', 'This operation requires a connection to the server.', 0)
  }
  const { path, method = 'GET', body, auth = true, defaultFilename = 'download' } = options
  const response = await fetch(`${getApiBaseUrl()}${path}`, {
    method,
    credentials: 'include',
    headers: {
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  })

  if (!response.ok) {
    const contentType = response.headers.get('Content-Type') ?? ''
    if (contentType.includes('application/json')) {
      const payload = await response.json().catch(() => ({}))
      const err = payload?.error
      const apiError = new ApiError(
        err?.code ?? 'REQUEST_FAILED',
        err?.message ?? response.statusText,
        response.status,
        err?.details ?? {},
      )
      if (response.status === 401 && auth) markSignedOut()
      throw apiError
    }
    throw new ApiError('REQUEST_FAILED', response.statusText || 'Download failed.', response.status)
  }

  const blob = await response.blob()
  const filename = parseFilename(response.headers.get('Content-Disposition'), defaultFilename)
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  URL.revokeObjectURL(url)
  return filename
}

export async function openDocumentFromApi(options: DownloadOptions): Promise<string> {
  if (!navigator.onLine) {
    throw new ApiError('OFFLINE', 'This operation requires a connection to the server.', 0)
  }
  const { path, method = 'GET', body, auth = true, defaultFilename = 'document.pdf' } = options
  const response = await fetch(`${getApiBaseUrl()}${path}`, {
    method,
    credentials: 'include',
    headers: {
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  })

  if (!response.ok) {
    const contentType = response.headers.get('Content-Type') ?? ''
    if (contentType.includes('application/json')) {
      const payload = await response.json().catch(() => ({}))
      const err = payload?.error
      if (response.status === 401 && auth) markSignedOut()
      throw new ApiError(err?.code ?? 'REQUEST_FAILED', err?.message ?? response.statusText, response.status)
    }
    throw new ApiError('REQUEST_FAILED', response.statusText || 'Failed to open document.', response.status)
  }

  const blob = await response.blob()
  const filename = parseFilename(response.headers.get('Content-Disposition'), defaultFilename)
  const url = URL.createObjectURL(blob)
  window.open(url, '_blank', 'noopener,noreferrer')
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
  return filename
}

export { apiErrorMessage }
