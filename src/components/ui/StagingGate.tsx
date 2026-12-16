import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { getApiBaseUrl } from '../../api/client'
import { loadOfflineUser } from '../../offline/offlineIdentity'

type GateState = 'checking' | 'locked' | 'open' | 'waking'

/** Remembered in this browser once the server has said it is a gated staging system. */
const KNOWN_KEY = 'ship_erp_staging_gate'

/**
 * No connection (or the server is still asleep), but this device was already let in and someone signed in here with
 * offline saving on: open the app on its saved lists so work can go on. Nothing new can be read from the server this
 * way; the gate and the sign-in are checked again as soon as the server answers.
 */
function canOpenOffline(): boolean {
  return loadOfflineUser() !== null
}

function isKnownStaging(): boolean {
  try {
    return localStorage.getItem(KNOWN_KEY) === '1'
  } catch {
    return false
  }
}

/**
 * First lock of the STAGING system. The API itself refuses every request until the shared gate password has been
 * entered, so this screen is only the way to enter it: nothing else loads (and nothing is requested) behind it.
 * On the normal system, and on a developer computer, the API says "no gate required" and the app opens at once.
 */
export function StagingGate({ children }: { children: ReactNode }) {
  const [state, setState] = useState<GateState>('checking')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const check = useCallback(async () => {
    try {
      const res = await fetch(`${getApiBaseUrl()}/gate/status`, { credentials: 'include' })
      if (res.status === 404) return setState('open') // older server without a gate
      if (res.ok) {
        const data = (await res.json()) as { required?: boolean; open?: boolean }
        try {
          if (data.required) localStorage.setItem(KNOWN_KEY, '1')
          else localStorage.removeItem(KNOWN_KEY)
        } catch {
          /* private mode */
        }
        return setState(!data.required || data.open ? 'open' : 'locked')
      }
      // Server asleep or not answering through the hosting proxy (502/503/504): work on saved data if allowed.
      if ([502, 503, 504].includes(res.status) && canOpenOffline()) return setState('open')
      // Any other non-ok response (429, 500 …): cannot confirm whether the gate is needed.
      // Stay in waking state and keep polling — never open the gate based on an error response.
      setState('waking')
    } catch {
      // No connection at all: work on saved data if this device may; otherwise wait for the server.
      setState(canOpenOffline() ? 'open' : 'waking')
    }
  }, [])

  useEffect(() => {
    void check()
    const relock = () => setState('locked')
    window.addEventListener('ship-erp-gate-required', relock)
    return () => window.removeEventListener('ship-erp-gate-required', relock)
  }, [check])

  // The hosting service may be asleep: keep asking until it answers.
  useEffect(() => {
    if (state !== 'waking') return
    const id = window.setInterval(() => void check(), 5000)
    return () => window.clearInterval(id)
  }, [state, check])

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      const res = await fetch(`${getApiBaseUrl()}/gate/unlock`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ password }),
      })
      if (res.ok) {
        setPassword('')
        setState('open')
      } else if (res.status === 429) {
        setError('Too many tries. Wait a minute and try again.')
      } else if (res.status === 401) {
        setError('That gate password is not correct.')
      } else {
        setError('The staging server did not answer. Try again in a minute.')
      }
    } catch {
      setError('The staging server did not answer. Try again in a minute.')
    } finally {
      setBusy(false)
    }
  }

  if (state === 'open') return <>{children}</>

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-100 px-4 text-slate-900">
      <div className="w-full max-w-sm rounded-xl border border-amber-500 bg-white p-6 shadow-lg">
        {isKnownStaging() || state === 'locked' ? (
          <p className="mb-1 inline-block rounded-full bg-amber-100 px-3 py-0.5 text-[12px] font-bold tracking-wide text-amber-900">STAGING — test data only</p>
        ) : null}
        <h1 className="mt-2 text-xl font-bold">{state === 'locked' ? 'Staging access' : 'Connecting'}</h1>
        {state === 'checking' && <p className="mt-3 text-sm text-slate-600">Checking…</p>}
        {state === 'waking' && (
          <p role="status" className="mt-3 text-sm text-slate-600">
            {typeof navigator !== 'undefined' && !navigator.onLine
              ? 'No internet connection. This page opens by itself when the connection is back.'
              : 'The server is waking up. This can take up to a minute; this page keeps trying by itself.'}
          </p>
        )}
        {state === 'locked' && (
          <form onSubmit={submit} className="mt-3 flex flex-col gap-3">
            <p className="text-sm text-slate-600">This is a private test system. Enter the access password you were given.</p>
            <label className="flex flex-col gap-1 text-[13px] font-semibold" htmlFor="gate-password">
              Access password
              <input
                id="gate-password"
                type="password"
                autoComplete="off"
                autoFocus
                required
                value={password}
                onChange={(ev) => setPassword(ev.target.value)}
                className="rounded-md border border-slate-300 px-3 py-2 text-[14px] font-normal"
              />
            </label>
            {error ? <p role="alert" className="text-[13px] font-medium text-red-700">{error}</p> : null}
            <button type="submit" disabled={busy} className="rounded-md bg-slate-900 px-4 py-2 text-[14px] font-semibold text-white disabled:opacity-60">
              {busy ? 'Checking…' : 'Continue'}
            </button>
          </form>
        )}
      </div>
    </div>
  )
}
