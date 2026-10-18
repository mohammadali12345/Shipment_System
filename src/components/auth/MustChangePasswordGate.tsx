import { useNavigate } from 'react-router-dom'
import { Anchor } from 'lucide-react'
import { useAuth } from '../../app/providers/AuthProvider'
import { Button } from '../ui/Button'
import { ChangePasswordForm } from './ChangePasswordForm'

/** Shown instead of the application until a person with a temporary password chooses their own. */
export function MustChangePasswordGate() {
  const { user, logout } = useAuth()
  const navigate = useNavigate()
  return (
    <div className="app-canvas flex min-h-screen items-center justify-center p-6">
      <div className="ui-card panel-enter w-full max-w-md p-8 shadow-[var(--shadow-lg)]">
        <div className="mb-6 flex items-center gap-3">
          <span className="flex size-10 items-center justify-center rounded-[var(--radius-lg)] bg-[linear-gradient(145deg,#38bdf8,#0284c7)]">
            <Anchor className="size-5 text-[var(--navy-900)]" strokeWidth={2.5} aria-hidden />
          </span>
          <div>
            <h1 className="text-xl font-bold text-[var(--color-text-primary)]">Choose your password</h1>
            <p className="text-[12.5px] text-[var(--color-text-muted)]">{user?.email}</p>
          </div>
        </div>
        <ChangePasswordForm forced />
        <div className="mt-4 border-t border-[var(--color-border)] pt-4 text-right">
          <Button variant="secondary" size="sm" onClick={() => void logout().then(() => navigate('/login'))}>
            Sign out
          </Button>
        </div>
      </div>
    </div>
  )
}
