/** Not a secret: only remembers, for this tab, that someone signed in. The real session is an httpOnly cookie. */
const SIGNED_IN_KEY = 'ship_erp_signed_in'

export class ApiError extends Error {
  code: string
  status: number
  details: Record<string, unknown>

  constructor(
    code: string,
    message: string,
    status: number,
    details: Record<string, unknown> = {},
  ) {
    super(message)
    this.name = 'ApiError'
    this.code = code
    this.status = status
    this.details = details
  }
}

/** True when this tab has a signed-in person (the server decides whether the session is still valid). */
export function hasSession(): boolean {
  try {
    return sessionStorage.getItem(SIGNED_IN_KEY) === '1'
  } catch {
    return false
  }
}

export function markSignedIn(): void {
  try {
    sessionStorage.setItem(SIGNED_IN_KEY, '1')
  } catch {
    // private mode: the cookie still keeps the session
  }
}

export function markSignedOut(): void {
  try {
    sessionStorage.removeItem(SIGNED_IN_KEY)
  } catch {
    // ignore
  }
}

// Same-origin by default: the screens call /api on their own address (the dev server and the hosting proxy forward it).
const API_BASE = import.meta.env.VITE_API_BASE_URL ?? '/api'

export function getApiBaseUrl(): string {
  return API_BASE.replace(/\/$/, '')
}

export function buildQuery(params: Record<string, string | number | undefined | null>): string {
  const sp = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== '') sp.set(key, String(value))
  }
  const q = sp.toString()
  return q ? `?${q}` : ''
}

type OnUnauthorized = () => void
let onUnauthorized: OnUnauthorized | null = null

export function setUnauthorizedHandler(handler: OnUnauthorized): void {
  onUnauthorized = handler
}

interface RequestOptions extends Omit<RequestInit, 'body'> {
  body?: unknown
  auth?: boolean
}

/**
 * Saving the same thing twice at once (a double click, a tap on both buttons) must not send two requests.
 * While an identical change is still on its way, a second identical call simply waits for the first and
 * shares its answer. The server also protects every money change on its own; this just avoids the noise.
 * The retry key is ignored when comparing, because every call makes a new one.
 */
const inFlightChanges = new Map<string, Promise<unknown>>()

function changeFingerprint(path: string, options: RequestOptions): string | null {
  const method = (options.method ?? 'GET').toUpperCase()
  if (method === 'GET' || method === 'HEAD') return null
  const body = options.body
  let stable = ''
  if (body && typeof body === 'object' && !Array.isArray(body)) {
    const { clientMutationId: _ignored, ...rest } = body as Record<string, unknown>
    void _ignored
    stable = JSON.stringify(rest)
  } else {
    stable = JSON.stringify(body ?? null)
  }
  return `${method} ${path} ${stable}`
}

export function apiRequest<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const fingerprint = changeFingerprint(path, options)
  if (!fingerprint) return executeRequest<T>(path, options)
  const running = inFlightChanges.get(fingerprint)
  if (running) return running as Promise<T>
  const call = executeRequest<T>(path, options).finally(() => {
    inFlightChanges.delete(fingerprint)
  })
  inFlightChanges.set(fingerprint, call)
  return call
}

async function executeRequest<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { body, headers, auth = true, ...rest } = options
  const response = await fetch(`${getApiBaseUrl()}${path}`, {
    ...rest,
    credentials: 'include',
    headers: {
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(headers ?? {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  })

  if (response.status === 204) return undefined as T

  const payload = await response.json().catch(() => ({}))
  if (!response.ok) {
    const err = payload?.error
    const apiError = new ApiError(
      err?.code ?? 'REQUEST_FAILED',
      err?.message ?? response.statusText,
      response.status,
      err?.details ?? {},
    )
    if (response.status === 401 && err?.code === 'GATE_REQUIRED') {
      // The staging gate cookie ran out: ask for the gate password again (this is not a sign-out).
      window.dispatchEvent(new Event('ship-erp-gate-required'))
      throw apiError
    }
    if (response.status === 401 && auth) {
      markSignedOut()
      onUnauthorized?.()
    }
    throw apiError
  }
  return payload as T
}

export async function checkApiHealth(): Promise<boolean> {
  try {
    const base = getApiBaseUrl().replace(/\/api$/, '')
    const res = await fetch(`${base}/health`, { method: 'GET' })
    if (!res.ok) return false
    const data = await res.json().catch(() => null)
    return Boolean(data?.ok)
  } catch {
    return false
  }
}

/** "creditLimit" -> "Credit limit" */
function fieldLabel(path: unknown): string {
  const last = Array.isArray(path) && path.length > 0 ? String(path[path.length - 1]) : ''
  if (!last) return ''
  const words = last.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/Id$/, '').trim().toLowerCase()
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : ''
}

/** The first problem the server found in the form, in plain words (the rules are the same ones the screens use). */
function validationMessage(error: ApiError): string | null {
  const issues = (error.details as { issues?: Array<{ message?: string; path?: unknown }> }).issues
  const first = Array.isArray(issues) ? issues[0] : undefined
  if (!first?.message) return null
  const label = fieldLabel(first.path)
  const message = first.message
  // Messages that already name the field ("The phone ...") are shown as they are.
  return label && !message.toLowerCase().startsWith(label.toLowerCase()) && !/^the |^this |^weight|^enter |^amount/i.test(message) ? `${label}: ${message}` : message
}

export function apiErrorMessage(error: unknown, fallback = 'Something went wrong.'): string {
  if (error instanceof ApiError) {
    if (error.status >= 500) {
      return 'The server is not responding. Please try again in a moment.'
    }
    switch (error.code) {
      case 'FORBIDDEN':
        return 'You do not have permission to perform this action.'
      case 'UNAUTHORIZED':
      case 'INVALID_CREDENTIALS':
        return error.message
      case 'VALIDATION_ERROR':
        return validationMessage(error) ?? 'Please check the form and try again.'
      case 'TOO_MANY_REQUESTS':
        return 'Too many requests. Wait a moment and try again.'
      default:
        return error.message || fallback
    }
  }
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return 'No internet connection. This needs a connection: try again when you are back online.'
  }
  // A request that never reached the server (each browser words this differently).
  if (error instanceof TypeError || (error instanceof Error && /fetch|network|load failed/i.test(error.message))) {
    return 'Unable to reach the server. Check your connection.'
  }
  return fallback
}

export function newMutationId(prefix: string): string {
  return `${prefix}-${crypto.randomUUID()}`
}

export const newClientMutationId = () => newMutationId('client')
