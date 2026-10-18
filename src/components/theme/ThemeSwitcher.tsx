import { useEffect, useRef, useState } from 'react'
import { Check, Monitor, Moon, Sun } from 'lucide-react'
import { useTheme, type ThemePreference } from '../../app/providers/ThemeProvider'
import { cn } from '../../lib/cn'

const OPTIONS: Array<{ value: ThemePreference; label: string; hint: string; icon: typeof Sun }> = [
  { value: 'light', label: 'Light', hint: 'Bright, for well-lit offices', icon: Sun },
  { value: 'dark', label: 'Dark', hint: 'Easier on the eyes at night', icon: Moon },
  { value: 'system', label: 'System', hint: 'Follow this device', icon: Monitor },
]

/** One small button. It shows the theme in use and opens Light / Dark / System. */
export function ThemeSwitcher({ className, align = 'right' }: { className?: string; align?: 'left' | 'right' }) {
  const { preference, resolved, setPreference } = useTheme()
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  const Icon = resolved === 'dark' ? Moon : Sun
  return (
    <div ref={ref} className={cn('relative', className)}>
      <button
        type="button"
        aria-label={`Theme: ${preference === 'system' ? `System (${resolved})` : preference}. Change theme`}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="group/icon inline-flex size-[var(--control-height-sm)] items-center justify-center rounded-[var(--radius-md)] border border-transparent text-[var(--color-text-muted)] transition-[background-color,color,transform] duration-[var(--motion-fast)] hover:bg-[var(--color-surface-muted)] hover:text-[var(--color-text-primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-brand-primary)] active:scale-[0.94] motion-reduce:transform-none"
      >
        <Icon className="size-4 transition-transform duration-[var(--motion-base)] group-hover/icon:rotate-12 motion-reduce:transform-none" aria-hidden />
      </button>
      {open ? (
        <div
          role="menu"
          aria-label="Theme"
          className={cn(
            'modal-enter absolute top-full z-40 mt-2 w-60 overflow-hidden rounded-[var(--radius-lg)] border border-[var(--color-border)] bg-[var(--color-surface)] p-1 shadow-[var(--shadow-dropdown)]',
            align === 'right' ? 'right-0' : 'left-0',
          )}
        >
          {OPTIONS.map(({ value, label, hint, icon: OptionIcon }) => {
            const active = preference === value
            return (
              <button
                key={value}
                type="button"
                role="menuitemradio"
                aria-checked={active}
                onClick={() => {
                  setPreference(value)
                  setOpen(false)
                }}
                className={cn(
                  'flex w-full items-center gap-2.5 rounded-[var(--radius-sm)] px-2.5 py-2 text-left transition-colors',
                  active ? 'bg-[var(--color-info-bg)]' : 'hover:bg-[var(--color-surface-muted)]',
                )}
              >
                <OptionIcon className="size-4 shrink-0 text-[var(--color-text-secondary)]" aria-hidden />
                <span className="min-w-0 flex-1">
                  <span className="block text-[13px] font-semibold text-[var(--color-text-primary)]">{label}</span>
                  <span className="block text-[11.5px] text-[var(--color-text-muted)]">{hint}</span>
                </span>
                {active ? <Check className="size-4 shrink-0 text-[var(--color-brand-link)]" aria-hidden /> : null}
              </button>
            )
          })}
        </div>
      ) : null}
    </div>
  )
}
