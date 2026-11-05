import { ThemeSwitcher } from '../../components/theme/ThemeSwitcher'
import { Anchor } from 'lucide-react'
import { useState } from 'react'
import { Navigate, useLocation, useNavigate } from 'react-router-dom'
import { useApp } from '../../app/providers/AppProvider'
import { useAuth } from '../../app/providers/AuthProvider'
import { apiErrorMessage } from '../../api/client'
import { Button } from '../../components/ui/Button'
import { FormField, inputClassName } from '../../components/ui/FormField'

export function LoginPage() {
  const navigate = useNavigate()
  const location = useLocation()
  const { showToast } = useApp()
  const { login, isAuthenticated, isLoading } = useAuth()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [submitting, setSubmitting] = useState(false)

  const from = (location.state as { from?: string } | null)?.from ?? '/'

  if (!isLoading && isAuthenticated) {
    return <Navigate to={from} replace />
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (submitting) return
    setSubmitting(true)
    try {
      await login(email.trim(), password)
      showToast('Signed in successfully.', 'success')
      navigate(from, { replace: true })
    } catch (error) {
      showToast(apiErrorMessage(error, 'Sign in failed. Please try again.'), 'error')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="app-canvas flex min-h-screen">
      <ThemeSwitcher className="absolute top-4 right-4 z-10" />
      <div className="relative hidden w-[min(440px,42%)] flex-col justify-between overflow-hidden p-10 lg:flex">
        <div
          className="absolute inset-0"
          style={{
            background:
              'radial-gradient(620px 320px at 20% 8%, rgba(56,189,248,0.22), transparent 62%), linear-gradient(165deg, var(--navy-700) 0%, var(--navy-800) 55%, var(--navy-900) 100%)',
          }}
          aria-hidden
        />
        <div className="relative flex items-center gap-3">
          <div className="flex size-11 items-center justify-center rounded-[var(--radius-lg)] bg-[linear-gradient(145deg,#38bdf8,#0284c7)] shadow-[0_8px_22px_-8px_rgba(56,189,248,0.75),inset_0_1px_0_rgba(255,255,255,0.35)]">
            <Anchor className="size-5 text-[var(--navy-900)]" strokeWidth={2.5} />
          </div>
          <div>
            <p className="text-lg font-extrabold tracking-[-0.01em] text-[var(--color-text-inverse)]">
              SKY CARGO SERVICES
            </p>
            <p className="text-[10.5px] font-semibold tracking-[0.08em] text-[var(--color-sidebar-section)] uppercase">
              AIR · SEA · LOGISTICS
            </p>
          </div>
        </div>
        <div className="relative flex flex-col gap-5">
          <p className="max-w-sm text-[15px] leading-relaxed font-medium text-[var(--color-text-inverse)]">
            Sign in to manage shipments, deliveries, collections, and financial accounts across Turkey and Lebanon operations.
          </p>
          <div className="flex flex-wrap gap-2">
            {['Turkey Receiving', 'Air / Sea Loads', 'Lebanon Arrival', 'Payments', 'Money'].map(
              (item) => (
                <span
                  key={item}
                  className="rounded-[var(--radius-pill)] border border-white/10 bg-white/[0.06] px-2.5 py-1 text-[11px] font-semibold text-[var(--color-sidebar-icon-active)]"
                >
                  {item}
                </span>
              ),
            )}
          </div>
        </div>
      </div>

      <div className="flex min-w-0 flex-1 items-center justify-center p-6">
        <div className="ui-card panel-enter w-full max-w-md p-8 shadow-[var(--shadow-lg)]">
          <div className="mb-8 lg:hidden">
            <p className="text-xl font-extrabold text-[var(--color-text-primary)]">SKY CARGO SERVICES</p>
            <p className="text-sm text-[var(--color-text-secondary)]">Sign in to continue</p>
          </div>
          <h1 className="text-2xl font-bold text-[var(--color-text-primary)]">Welcome back</h1>
          <p className="mt-1 text-sm text-[var(--color-text-secondary)]">
            Enter your credentials to access the system.
          </p>

          <form onSubmit={handleSubmit} className="mt-8 flex flex-col gap-4">
            <FormField label="Email" required>
              <input
                type="email"
                autoComplete="username"
                className={inputClassName}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@company.local"
                required
              />
            </FormField>
            <FormField label="Password" required>
              <input
                type="password"
                autoComplete="current-password"
                className={inputClassName}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
            </FormField>
            <Button type="submit" className="mt-2 w-full" disabled={submitting || isLoading}>
              {submitting ? 'Signing in…' : 'Sign in'}
            </Button>
          </form>
        </div>
      </div>
    </div>
  )
}
