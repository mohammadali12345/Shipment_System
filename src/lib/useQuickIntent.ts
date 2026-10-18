import { useEffect, useRef } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'

/**
 * Runs `onIntent` once when the page was opened by a quick action with `{ state: { quick: name } }`
 * (for example to open the "new" form straight away), then clears that state so a refresh or the
 * Back button does not open it again.
 */
export function useQuickIntent(name: string, onIntent: () => void, ready = true) {
  const location = useLocation()
  const navigate = useNavigate()
  const handler = useRef(onIntent)
  handler.current = onIntent

  useEffect(() => {
    const state = location.state as { quick?: string } | null
    if (!ready || state?.quick !== name) return
    handler.current()
    navigate({ pathname: location.pathname, search: location.search }, { replace: true, state: null })
  }, [ready, name, location.pathname, location.search, location.state, navigate])
}
