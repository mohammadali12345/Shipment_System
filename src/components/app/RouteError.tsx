import { AlertTriangle, Compass } from 'lucide-react'
import { Link, isRouteErrorResponse, useRouteError } from 'react-router-dom'

/** Shown when a page crashes: a calm message and a way back, instead of a blank screen. */
export function RouteError() {
  const error = useRouteError()
  const notFound = isRouteErrorResponse(error) && error.status === 404
  const detail = isRouteErrorResponse(error) ? `${error.status} ${error.statusText}` : error instanceof Error ? error.message : null
  return (
    <div className="page-enter grid min-h-[60vh] place-items-center p-6">
      <div className="ui-card max-w-md p-6 text-center">
        <span className="mx-auto mb-3 grid size-12 place-items-center rounded-full bg-[var(--color-warning-bg)] text-[var(--color-warning-text)]">
          {notFound ? <Compass className="size-6" /> : <AlertTriangle className="size-6" />}
        </span>
        <h1 className="text-[17px] font-semibold text-[var(--color-text-primary)]">{notFound ? 'Page not found' : 'Something went wrong on this page'}</h1>
        <p className="mt-1.5 text-[13.5px] text-[var(--color-text-secondary)]">
          {notFound ? 'The address does not match any page. It may have been moved.' : 'Nothing was saved by this error. Reload the page; if it happens again, tell the administrator what you were doing.'}
        </p>
        {detail && !notFound ? <p className="mt-2 truncate text-[12px] text-[var(--color-text-muted)]" title={detail}>{detail}</p> : null}
        <div className="mt-4 flex justify-center gap-2">
          {!notFound ? <button type="button" onClick={() => window.location.reload()} className="rounded-[var(--radius-md)] border border-[var(--color-border)] px-4 py-2 text-[13px] font-semibold transition-colors duration-150 hover:bg-[var(--color-surface-muted)]">Reload</button> : null}
          <Link to="/" className="rounded-[var(--radius-md)] bg-[var(--color-action)] px-4 py-2 text-[13px] font-semibold text-[var(--color-text-inverse)] transition-transform duration-150 hover:-translate-y-px">Go to the dashboard</Link>
        </div>
      </div>
    </div>
  )
}

/** Unknown address inside the app. */
export function NotFoundPage() {
  return (
    <div className="page-enter grid min-h-[60vh] place-items-center p-6">
      <div className="ui-card max-w-md p-6 text-center">
        <span className="mx-auto mb-3 grid size-12 place-items-center rounded-full bg-[var(--color-info-bg)] text-[var(--color-info-text)]"><Compass className="size-6" /></span>
        <h1 className="text-[17px] font-semibold text-[var(--color-text-primary)]">Page not found</h1>
        <p className="mt-1.5 text-[13.5px] text-[var(--color-text-secondary)]">The address does not match any page. Use the menu or search (Ctrl+K) to find what you need.</p>
        <Link to="/" className="mt-4 inline-block rounded-[var(--radius-md)] bg-[var(--color-action)] px-4 py-2 text-[13px] font-semibold text-[var(--color-text-inverse)] transition-transform duration-150 hover:-translate-y-px">Go to the dashboard</Link>
      </div>
    </div>
  )
}
