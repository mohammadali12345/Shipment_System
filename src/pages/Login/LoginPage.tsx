import { ThemeSwitcher } from '../../components/theme/ThemeSwitcher'
import { Eye, EyeOff, Lock, Mail, PlaneTakeoff, ShieldCheck, Ship, Wallet } from 'lucide-react'
import { useState } from 'react'
import { Navigate, useLocation, useNavigate } from 'react-router-dom'
import { useApp } from '../../app/providers/AppProvider'
import { useAuth } from '../../app/providers/AuthProvider'
import { apiErrorMessage } from '../../api/client'
import { Button } from '../../components/ui/Button'
import { FormField, inputClassName } from '../../components/ui/FormField'
import { SkyCargoMark } from '../../components/brand/SkyCargoMark'
import { RouteCorridor } from '../../components/dashboard/RouteCorridor'
import { cn } from '../../lib/cn'

const FEATURES = [
  { icon: PlaneTakeoff, title: 'Air and sea loads', text: 'From the Turkey warehouse to the Lebanon depot.' },
  { icon: Ship, title: 'Every parcel tracked', text: 'Receiving, shipment, load, arrival, delivery.' },
  { icon: Wallet, title: 'Money that adds up', text: 'Collections, cashboxes, expenses and balances.' },
]

export function LoginPage() {
  const navigate = useNavigate()
  const location = useLocation()
  const { showToast } = useApp()
  const { login, isAuthenticated, isLoading } = useAuth()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [failed, setFailed] = useState(false)

  const from = (location.state as { from?: string } | null)?.from ?? '/'

  if (!isLoading && isAuthenticated) {
    return <Navigate to={from} replace />
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (submitting) return
    setSubmitting(true)
    setFailed(false)
    try {
      await login(email.trim(), password)
      showToast('Signed in successfully.', 'success')
      navigate(from, { replace: true })
    } catch (error) {
      setFailed(true)
      showToast(apiErrorMessage(error, 'Sign in failed. Please try again.'), 'error')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="app-canvas flex min-h-screen">
      <div className="absolute top-4 right-4 z-10">
        <ThemeSwitcher />
      </div>

      {/* Brand panel */}
      <aside className="ct-hero relative m-3 hidden w-[min(560px,46%)] flex-col justify-between rounded-[28px] p-10 lg:flex" aria-label="SKY CARGO">
        <div className="flex items-center gap-3">
          <SkyCargoMark className="size-12 drop-shadow-[0_12px_22px_rgba(47,99,255,0.55)]" animated />
          <div>
            <p className="font-display text-[20px] leading-none font-extrabold tracking-[-0.02em] text-white">SKY CARGO</p>
            <p className="mt-1.5 text-[10.5px] font-bold tracking-[0.18em] text-[#b8c9ee] uppercase">Services · Control Tower</p>
          </div>
        </div>

        <div className="flex flex-col gap-6">
          <div>
            <h2 className="font-display text-[2.4rem] leading-[1.05] font-extrabold tracking-[-0.035em] text-white">
              Turkey to Lebanon,
              <br />
              in one view.
            </h2>
            <p className="mt-3 max-w-[42ch] text-[14px] leading-relaxed text-[#c7d6f5]">
              Shipping, deliveries and money for both offices, live.
            </p>
          </div>
          <div className="ct-glass rounded-[20px] px-3 pt-3 pb-1">
            <RouteCorridor air={null} sea={null} decorative />
          </div>
          <ul className="grid gap-3">
            {FEATURES.map(({ icon: Icon, title, text }) => (
              <li key={title} className="flex items-start gap-3">
                <span className="flex size-8 shrink-0 items-center justify-center rounded-[10px] bg-white/15 text-white ring-1 ring-white/20" aria-hidden>
                  <Icon className="size-4" />
                </span>
                <span>
                  <span className="block text-[13px] font-bold text-white">{title}</span>
                  <span className="block text-[12px] text-[#a9bce4]">{text}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>
      </aside>

      {/* Sign-in */}
      <main className="flex min-w-0 flex-1 items-center justify-center p-5 sm:p-8">
        <div className="w-full max-w-[420px]">
          <div className="mb-6 flex items-center gap-3 lg:hidden">
            <SkyCargoMark className="size-11" animated />
            <div>
              <p className="font-display text-[19px] leading-none font-extrabold tracking-[-0.02em] text-[var(--color-text-primary)]">SKY CARGO</p>
              <p className="mt-1 text-[10px] font-bold tracking-[0.16em] text-[var(--color-text-muted)] uppercase">Control Tower</p>
            </div>
          </div>

          <div className={cn('ui-card panel-enter relative overflow-hidden p-7 sm:p-8 shadow-[var(--shadow-lg)]', failed && 'feedback-shake')}>
            <span className="absolute inset-x-0 top-0 h-[3px] bg-[image:var(--brand-gradient)]" aria-hidden />
            <h1 className="font-display text-[1.65rem] font-extrabold tracking-[-0.03em] text-[var(--color-text-primary)]">Welcome back</h1>
            <p className="mt-1 text-[13.5px] text-[var(--color-text-secondary)]">Staff: your work email. Customers: your customer code (for example C-024).</p>

            <form onSubmit={handleSubmit} className="mt-7 flex flex-col gap-4" noValidate={false}>
              <FormField label="Email or customer code" required>
                <div className="relative">
                  <Mail className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-[var(--color-text-faint)]" aria-hidden />
                  <input
                    type="text"
                    autoCapitalize="none"
                    autoComplete="username"
                    className={cn(inputClassName, 'pl-9')}
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@company.local or C-024"
                    required
                  />
                </div>
              </FormField>
              <FormField label="Password" required>
                <div className="relative">
                  <Lock className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-[var(--color-text-faint)]" aria-hidden />
                  <input
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    className={cn(inputClassName, 'pr-10 pl-9')}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    className="absolute top-1/2 right-1.5 flex size-8 -translate-y-1/2 items-center justify-center rounded-[var(--radius-sm)] text-[var(--color-text-muted)] hover:bg-[var(--color-surface-muted)] hover:text-[var(--color-text-primary)]"
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    aria-pressed={showPassword}
                  >
                    {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                  </button>
                </div>
              </FormField>
              <Button type="submit" size="lg" className="sc-sheen mt-2 w-full" disabled={submitting || isLoading} loading={submitting}>
                {submitting ? 'Signing in…' : 'Sign in'}
              </Button>
            </form>

            <p className="mt-6 flex items-center gap-2 border-t border-[var(--color-border-soft)] pt-4 text-[11.5px] text-[var(--color-text-muted)]">
              <ShieldCheck className="size-4 shrink-0 text-[var(--color-success)]" aria-hidden />
              Protected sign-in. Repeated wrong passwords lock the account for a while.
            </p>
          </div>
        </div>
      </main>
    </div>
  )
}
