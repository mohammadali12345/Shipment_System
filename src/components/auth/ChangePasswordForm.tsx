import { useState } from 'react'
import { apiErrorMessage } from '../../api/client'
import { authApi } from '../../api/auth'
import { useAuth } from '../../app/providers/AuthProvider'
import { Button } from '../ui/Button'
import { FormField, inputClassName } from '../ui/FormField'

/** Mirrors the server rule so people get the message before they send. The server always checks again. */
export function newPasswordHint(password: string): string | null {
  if (password.length < 12) return 'Use at least 12 characters. A few words in a row make a strong password.'
  if (new Set(password).size < 6) return 'Use more different characters.'
  return null
}

interface ChangePasswordFormProps {
  /** The person has no choice: they must set a new password before using the system. */
  forced?: boolean
  onDone?: () => void
  onCancel?: () => void
}

export function ChangePasswordForm({ forced = false, onDone, onCancel }: ChangePasswordFormProps) {
  const { refreshUser } = useAuth()
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [repeat, setRepeat] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (busy) return
    setError(null)
    const hint = newPasswordHint(next)
    if (hint) return setError(hint)
    if (next !== repeat) return setError('The two new passwords are not the same.')
    if (next === current) return setError('Choose a password that is different from the current one.')
    setBusy(true)
    try {
      await authApi.changePassword(current, next)
      await refreshUser()
      onDone?.()
    } catch (err) {
      setError(apiErrorMessage(err, 'Could not change the password.'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-4" aria-label="Change password">
      {forced ? (
        <p className="rounded-[var(--radius-md)] bg-[var(--color-warning-bg)] p-3 text-[13px] text-[var(--color-warning-text)]">
          Your account uses a temporary password. Choose your own password to continue.
        </p>
      ) : null}
      <FormField label={forced ? 'Temporary password' : 'Current password'} required>
        <input
          className={inputClassName}
          type="password"
          autoComplete="current-password"
          value={current}
          onChange={(e) => setCurrent(e.target.value)}
          required
        />
      </FormField>
      <FormField label="New password" required hint="At least 12 characters. Do not use your name, your email, or common words.">
        <input
          className={inputClassName}
          type="password"
          autoComplete="new-password"
          value={next}
          onChange={(e) => setNext(e.target.value)}
          required
        />
      </FormField>
      <FormField label="Repeat the new password" required>
        <input
          className={inputClassName}
          type="password"
          autoComplete="new-password"
          value={repeat}
          onChange={(e) => setRepeat(e.target.value)}
          required
        />
      </FormField>
      {error ? (
        <p role="alert" className="text-[13px] font-medium text-[var(--color-danger-text)]">
          {error}
        </p>
      ) : null}
      <div className="flex justify-end gap-2">
        {onCancel ? (
          <Button type="button" variant="secondary" onClick={onCancel} disabled={busy}>
            Cancel
          </Button>
        ) : null}
        <Button type="submit" loading={busy} disabled={!current || !next || !repeat}>
          Save new password
        </Button>
      </div>
    </form>
  )
}
