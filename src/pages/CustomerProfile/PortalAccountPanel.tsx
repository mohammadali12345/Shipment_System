import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Copy, KeyRound, MessageCircle } from 'lucide-react'
import { apiErrorMessage } from '../../api/client'
import { portalAdminApi } from '../../api/portal'
import { useApp } from '../../app/providers/AppProvider'
import { useAuth } from '../../app/providers/AuthProvider'
import { Button } from '../../components/ui/Button'
import { ConfirmModal } from '../../components/ui/ConfirmModal'
import { Modal } from '../../components/ui/Modal'
import { StatusBadge } from '../../components/ui/StatusBadge'
import { formatDateTime } from '../../lib/formatters'
import { whatsAppNumber } from '../../lib/driverMessage'
import { buildWhatsAppChatUrl } from '../../lib/whatsappShare'

/** The customer's own login: they sign in with their customer code and see their goods, orders and money. */
export function PortalAccountPanel({ customerId, phone }: { customerId: string; phone: string }) {
  const { can } = useAuth()
  const { showToast } = useApp()
  const qc = useQueryClient()
  const [issued, setIssued] = useState<{ loginName: string; temporaryPassword: string } | null>(null)
  const [ask, setAsk] = useState<'issue' | 'off' | null>(null)
  const q = useQuery({ queryKey: ['portal-account', customerId], queryFn: ({ signal }) => portalAdminApi.account(customerId, signal) })
  const refresh = () => void qc.invalidateQueries({ queryKey: ['portal-account', customerId] })
  const issue = useMutation({ mutationFn: () => portalAdminApi.issuePassword(customerId), onSuccess: (r) => { setIssued(r); refresh() }, onError: (e) => showToast(apiErrorMessage(e, 'The login could not be made.'), 'error') })
  const toggle = useMutation({ mutationFn: (active: boolean) => portalAdminApi.setActive(customerId, active), onSuccess: (_, active) => { showToast(active ? 'Login turned on.' : 'Login turned off.', 'success'); refresh() }, onError: (e) => showToast(apiErrorMessage(e, 'The login could not be changed.'), 'error') })
  const manage = can('customers:override')
  const a = q.data?.account
  const site = window.location.origin
  const message = issued ? `SKY CARGO: see your goods and account at ${site}\nLogin: ${issued.loginName}\nTemporary password: ${issued.temporaryPassword}\nYou will choose your own password the first time.` : ''
  return (
    <section className="ui-card flex flex-col gap-3 p-4 sm:p-5" aria-label="Customer page login">
      <header className="flex flex-wrap items-center gap-2">
        <KeyRound className="size-5 text-[var(--color-brand-primary)]" aria-hidden />
        <h3 className="flex-1 font-semibold">Customer page login</h3>
        {a ? <StatusBadge label={!a.active ? 'Off' : a.locked ? 'Locked' : a.mustChangePassword ? 'Not used yet' : 'Active'} variant={!a.active ? 'neutral' : a.locked ? 'danger' : a.mustChangePassword ? 'warning' : 'success'} /> : <StatusBadge label="No login" variant="neutral" />}
      </header>
      <p className="text-[13px] text-[var(--color-text-secondary)]">
        The customer signs in with the code <b>{q.data?.loginName ?? '…'}</b> and sees only their own goods, orders, statement and payments. They can tell the office about a payment; Finance checks it before it counts.
        {a?.lastLoginAt ? ` Last sign in ${formatDateTime(a.lastLoginAt)}.` : ''}
      </p>
      {manage ? (
        <div className="flex flex-wrap gap-2">
          <Button size="sm" onClick={() => setAsk('issue')} loading={issue.isPending}>{a ? 'New temporary password' : 'Give a login'}</Button>
          {a ? <Button size="sm" variant="secondary" loading={toggle.isPending} onClick={() => (a.active ? setAsk('off') : toggle.mutate(true))}>{a.active ? 'Turn off' : 'Turn on'}</Button> : null}
        </div>
      ) : null}
      <ConfirmModal open={ask === 'issue'} onClose={() => setAsk(null)} onConfirm={() => issue.mutate()} title={a ? 'Give a new temporary password?' : 'Give this customer a login?'}
        description={a ? 'The old password stops working and the customer is signed out.' : 'You will see a temporary password once. Send it to the customer; they choose their own at the first sign in.'} confirmLabel={a ? 'New password' : 'Give a login'} />
      <ConfirmModal open={ask === 'off'} onClose={() => setAsk(null)} onConfirm={() => toggle.mutate(false)} title="Turn off this login?" description="The customer is signed out and cannot sign in until you turn it on again." confirmLabel="Turn off" confirmVariant="danger" />
      <Modal open={Boolean(issued)} onClose={() => setIssued(null)} title="Send this to the customer" description="The password is shown only now."
        footer={<Button onClick={() => setIssued(null)}>Done</Button>}>
        {issued ? (
          <div className="flex flex-col gap-3 text-sm">
            <p>Login: <b>{issued.loginName}</b></p>
            <p>Temporary password: <b className="select-all font-mono" data-testid="temporary-password">{issued.temporaryPassword}</b></p>
            <div className="flex flex-wrap gap-2">
              <a className="inline-flex h-8 items-center gap-1.5 rounded-[var(--radius-md)] bg-[var(--color-brand-primary)] px-3 text-[12.5px] font-semibold text-white" target="_blank" rel="noreferrer" href={buildWhatsAppChatUrl(whatsAppNumber(phone), message)}><MessageCircle className="size-4" aria-hidden />Send by WhatsApp</a>
              <Button size="sm" variant="secondary" icon={<Copy className="size-4" />} onClick={() => navigator.clipboard.writeText(message).then(() => showToast('Copied.', 'success'), () => showToast('Could not copy.', 'error'))}>Copy message</Button>
            </div>
          </div>
        ) : null}
      </Modal>
    </section>
  )
}
