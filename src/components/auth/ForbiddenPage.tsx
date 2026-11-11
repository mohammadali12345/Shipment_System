import { ArrowLeft, ShieldAlert } from 'lucide-react'
import { Link } from 'react-router-dom'
import { Button } from '../ui/Button'
import { SkyCargoMark } from '../brand/SkyCargoMark'

/** Shown when the signed-in person's role may not open this page. Nothing on the page is loaded. */
export function ForbiddenPage() {
  return (
    <div className="app-canvas flex min-h-[70vh] items-center justify-center p-6">
      <div className="ui-card panel-enter relative w-full max-w-md overflow-hidden p-8 text-center">
        <span className="absolute inset-x-0 top-0 h-[3px] bg-[image:var(--accent-warning-grad)]" aria-hidden />
        <div className="mx-auto mb-5 flex w-fit items-center gap-3">
          <SkyCargoMark className="size-9" />
          <span className="icon-chip icon-chip-lg icon-chip-solid" style={{ ['--chip-grad' as string]: 'var(--accent-warning-grad)' }}>
            <ShieldAlert className="size-5" aria-hidden />
          </span>
        </div>
        <h1 className="font-display text-[1.4rem] font-extrabold tracking-[-0.02em] text-[var(--color-text-primary)]">This page is not part of your role</h1>
        <p className="mt-2 text-[13.5px] leading-relaxed text-[var(--color-text-secondary)]">
          Your account does not have permission to open it. If you need it for your work, ask the Administrator to grant it.
        </p>
        <Link to="/" className="mt-6 inline-block">
          <Button variant="secondary" icon={<ArrowLeft className="size-4" />}>
            Back to the dashboard
          </Button>
        </Link>
      </div>
    </div>
  )
}
