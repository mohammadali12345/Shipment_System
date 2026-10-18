import { useEffect, useRef } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'

/** Opens a drawer when navigated with `{ state: { openEdit: true } }`, then clears state. */
export function useOpenEditFromNavigation(onOpen: () => void) {
  const location = useLocation()
  const navigate = useNavigate()
  const onOpenRef = useRef(onOpen)
  onOpenRef.current = onOpen

  useEffect(() => {
    const state = location.state as { openEdit?: boolean } | null
    if (!state?.openEdit) return
    onOpenRef.current()
    navigate({ pathname: location.pathname, search: location.search }, { replace: true, state: null })
  }, [location.pathname, location.search, location.state, navigate])
}
