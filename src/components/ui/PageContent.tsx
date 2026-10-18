import { useEffect, useState, type ReactNode } from 'react'
import { useLocation } from 'react-router-dom'

interface PageContentProps {
  children: ReactNode
}

/**
 * Routed page wrapper. The keyed child replays the enter animation on every
 * navigation (major sections stagger via CSS), and a thin rail signals the
 * route change without delaying the new content.
 */
export function PageContent({ children }: PageContentProps) {
  const location = useLocation()
  const [progressKey, setProgressKey] = useState(0)

  useEffect(() => {
    setProgressKey((k) => k + 1)
  }, [location.pathname])

  return (
    <>
      {progressKey > 0 && <span key={progressKey} className="route-progress" aria-hidden />}
      <div key={location.pathname} className="page-enter min-h-full">
        {children}
      </div>
    </>
  )
}
