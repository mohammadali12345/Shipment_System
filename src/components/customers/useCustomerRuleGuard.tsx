import { useCallback, useRef, useState, type ReactNode } from 'react'
import { ShieldAlert } from 'lucide-react'
import { ApiError } from '../../api/client'
import { useAuth } from '../../app/providers/AuthProvider'
import { Button } from '../ui/Button'
import { FormField, inputClassName } from '../ui/FormField'
import { Modal } from '../ui/Modal'

/** True when the server refused an action because of a customer rule (hold, block, limit, pay first). */
export function isCustomerRuleError(error: unknown): error is ApiError {
  return error instanceof ApiError && error.status === 409 && typeof error.details?.exceptionKind === 'string'
}

/** The user chose not to approve. Callers should stop quietly, not show an error. */
export class RuleCancelled extends Error {
  constructor() {
    super('Cancelled. The customer rule was not overridden.')
    this.name = 'RuleCancelled'
  }
}

export function isRuleCancelled(error: unknown): error is RuleCancelled {
  return error instanceof RuleCancelled
}

type Pending = {
  message: string
  overridable: boolean
  retry: (reason: string) => Promise<unknown>
  resolve: (value: unknown) => void
  reject: (error: unknown) => void
}

/**
 * Wraps an action that a customer rule can stop.
 * When it is stopped, the user sees why. A manager can approve it with a written reason;
 * the action is then repeated once with that reason. Everyone else is told to ask a manager.
 */
export function useCustomerRuleGuard(): {
  run: <T>(action: (overrideReason?: string) => Promise<T>) => Promise<T>
  dialog: ReactNode
} {
  const { can } = useAuth()
  const canApprove = can('customers:override')
  const [pending, setPending] = useState<Pending | null>(null)
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const pendingRef = useRef<Pending | null>(null)

  const close = useCallback(() => {
    pendingRef.current = null
    setPending(null)
    setReason('')
    setError(null)
    setBusy(false)
  }, [])

  const run = useCallback(
    async <T,>(action: (overrideReason?: string) => Promise<T>): Promise<T> => {
      try {
        return await action(undefined)
      } catch (err) {
        if (!isCustomerRuleError(err)) throw err
        return new Promise<T>((resolve, reject) => {
          const next: Pending = {
            message: err.message,
            overridable: err.details.overridable === true,
            retry: (r) => action(r),
            resolve: resolve as (value: unknown) => void,
            reject,
          }
          pendingRef.current = next
          setPending(next)
        })
      }
    },
    [],
  )

  const cancel = () => {
    const current = pendingRef.current
    close()
    current?.reject(new RuleCancelled())
  }

  const approve = async () => {
    const current = pendingRef.current
    if (!current) return
    if (reason.trim().length < 3) {
      setError('Write a short reason (at least 3 characters).')
      return
    }
    setBusy(true)
    setError(null)
    try {
      const result = await current.retry(reason.trim())
      close()
      current.resolve(result)
    } catch (err) {
      setBusy(false)
      if (isCustomerRuleError(err)) {
        setError(err.message)
        return
      }
      close()
      current.reject(err)
    }
  }

  const mayApprove = Boolean(pending?.overridable && canApprove)

  const dialog = (
    <Modal
      open={pending != null}
      onClose={cancel}
      title="This customer needs approval"
      className="max-w-md"
      footer={
        <>
          <Button variant="secondary" onClick={cancel} disabled={busy}>
            {mayApprove ? 'Cancel' : 'Close'}
          </Button>
          {mayApprove ? (
            <Button onClick={approve} loading={busy}>
              Approve and continue
            </Button>
          ) : null}
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <p className="flex items-start gap-2 text-[14px] text-[var(--color-text-primary)]">
          <ShieldAlert className="mt-0.5 size-5 shrink-0 text-[var(--color-warning-text)]" aria-hidden />
          <span>{pending?.message}</span>
        </p>
        {mayApprove ? (
          <FormField label="Reason for approving" required error={error ?? undefined} hint="This is saved with your name and the date.">
            <input
              className={inputClassName}
              value={reason}
              autoFocus
              onChange={(e) => setReason(e.target.value)}
              placeholder="For example: customer paid by bank transfer"
            />
          </FormField>
        ) : (
          <p className="text-[13px] text-[var(--color-text-muted)]">
            {pending?.overridable
              ? 'Ask a manager who can approve exceptions.'
              : 'This cannot be approved. Fix the customer record first.'}
          </p>
        )}
      </div>
    </Modal>
  )

  return { run, dialog }
}
