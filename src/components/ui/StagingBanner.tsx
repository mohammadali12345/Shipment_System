import { useEffect, useState } from 'react'
import { getApiBaseUrl } from '../../api/client'

/**
 * Shown on every page (including the sign-in page) when the server says it is the STAGING copy, so nobody mistakes the
 * test system for the real one. Nothing is shown on the real system or on a developer machine.
 */
export function StagingBanner() {
  const [staging, setStaging] = useState(false)

  useEffect(() => {
    let cancelled = false
    const base = getApiBaseUrl().replace(/\/api$/, '')
    fetch(`${base}/health`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { environment?: string } | null) => {
        if (!cancelled && data?.environment === 'staging') setStaging(true)
      })
      .catch(() => undefined)
    return () => {
      cancelled = true
    }
  }, [])

  if (!staging) return null
  return (
    <>
      <div aria-hidden className="pointer-events-none fixed inset-x-0 top-0 z-[100] h-1.5 bg-amber-500" />
      <div
        role="status"
        className="pointer-events-none fixed bottom-3 left-3 z-[100] rounded-full border border-amber-600 bg-amber-100 px-3 py-1 text-[12px] font-bold tracking-wide text-amber-900 shadow-md"
      >
        STAGING — test data only
      </div>
    </>
  )
}
