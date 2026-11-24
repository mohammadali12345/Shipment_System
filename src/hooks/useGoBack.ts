import { useCallback } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'

/**
 * "Back" that returns to where the person came from (with that page's filters, which now live in the URL), and only
 * falls back to the list when the page was opened directly (a typed or shared link, a new tab).
 */
export function useGoBack(fallback: string, fallbackLabel: string) {
  const navigate = useNavigate()
  const location = useLocation()
  const hasHistory = location.key !== 'default'
  const go = useCallback(() => {
    if (hasHistory) navigate(-1)
    else navigate(fallback)
  }, [hasHistory, navigate, fallback])
  return { go, label: hasHistory ? 'Back' : fallbackLabel }
}
