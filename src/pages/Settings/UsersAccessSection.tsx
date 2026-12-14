import { useEffect, useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Lock } from 'lucide-react'
import { apiErrorMessage } from '../../api/client'
import { usersApi, type ApiRecordPolicy, type ApiUserAdmin } from '../../api/users'
import { useApp } from '../../app/providers/AppProvider'
import { useAuth } from '../../app/providers/AuthProvider'
import type { Permission, UserRole } from '../../auth/permissions'
import { permissionsForRole } from '../../auth/permissions'
import {
  FINANCIAL_EXTRA,
  PERMISSION_MODULES,
  applyModuleAccess,
  moduleAccessFromPermissions,
  type ModuleAccess,
} from '../../auth/permissionModules'
import { Button } from '../../components/ui/Button'
import { SectionHeading } from '../../components/ui/Card'
import { ConfirmModal } from '../../components/ui/ConfirmModal'
import { DataTable } from '../../components/ui/DataTable'
import { FormField, inputClassName, selectClassName } from '../../components/ui/FormField'
import { Modal } from '../../components/ui/Modal'
import { StatusBadge } from '../../components/ui/StatusBadge'
import { formatDateTime } from '../../lib/formatters'

const ROLES: UserRole[] = ['OWNER', 'ADMIN', 'TURKEY_OPERATIONS', 'LEBANON_OPERATIONS', 'FINANCE', 'DRIVER']
const POLICY_ROLES: UserRole[] = ['OWNER', 'ADMIN', 'TURKEY_OPERATIONS', 'LEBANON_OPERATIONS', 'FINANCE']

const ROLE_LABEL: Record<UserRole, string> = {
  OWNER: 'Owner',
  ADMIN: 'Admin',
  TURKEY_OPERATIONS: 'Turkey Operations',
  LEBANON_OPERATIONS: 'Lebanon Operations',
  FINANCE: 'Finance',
  DRIVER: 'Driver',
  CUSTOMER: 'Customer',
}

const RECORD_PERMISSIONS: Permission[] = ['records:archive', 'records:delete']

/** The extra rights a role starts with: its financial extras, plus archive/delete as the Admin's policy says. */
function defaultExtrasFor(role: UserRole, policy: ApiRecordPolicy | undefined): Set<Permission> {
  const base = permissionsForRole(role)
  const set = new Set<Permission>()
  for (const row of FINANCIAL_EXTRA) {
    if (RECORD_PERMISSIONS.includes(row.permission)) continue
    if (base.includes(row.permission)) set.add(row.permission)
  }
  if (policy?.archive.includes(role) || role === 'ADMIN') set.add('records:archive')
  if (policy?.delete.includes(role) || role === 'ADMIN') set.add('records:delete')
  return set
}

function buildPermissionsFromUi(role: UserRole, moduleAccess: Record<string, ModuleAccess>, extras: Set<Permission>): Permission[] {
  let perms = permissionsForRole(role)
  for (const mod of PERMISSION_MODULES) {
    const access = moduleAccess[mod.id] ?? moduleAccessFromPermissions(perms, mod)
    perms = applyModuleAccess(perms, mod, access)
  }
  const set = new Set(perms)
  for (const extra of FINANCIAL_EXTRA) {
    if (extras.has(extra.permission)) set.add(extra.permission)
    else set.delete(extra.permission)
  }
  // Managing users belongs to the Admin role alone. It is never a per-person choice.
  if (role === 'ADMIN') {
    set.add('users:manage')
    set.add('security:manage')
  } else {
    set.delete('users:manage')
    set.delete('security:manage')
  }
  return [...set]
}

/** Who may archive and who may permanently delete people records. Only the Admin sees this. */
function RecordPolicyCard() {
  const { showToast } = useApp()
  const queryClient = useQueryClient()
  const query = useQuery({ queryKey: ['record-policy'], queryFn: () => usersApi.getRecordPolicy() })
  const [draft, setDraft] = useState<ApiRecordPolicy | null>(null)
  useEffect(() => {
    if (query.data) setDraft(query.data.policy)
  }, [query.data])

  const save = useMutation({
    mutationFn: () => usersApi.saveRecordPolicy(draft!),
    onSuccess: (res) => {
      queryClient.setQueryData(['record-policy'], res)
      queryClient.invalidateQueries({ queryKey: ['admin-users'] })
      showToast('Saved. The new rights apply the next time each person signs in or reloads.', 'success')
    },
    onError: (e) => showToast(apiErrorMessage(e, 'Could not save.'), 'error'),
  })

  if (!draft) return null
  const toggle = (kind: keyof ApiRecordPolicy, role: UserRole) =>
    setDraft((d) => {
      if (!d || role === 'ADMIN') return d
      const has = d[kind].includes(role)
      return { ...d, [kind]: has ? d[kind].filter((r) => r !== role) : [...d[kind], role] }
    })
  const dirty = query.data ? JSON.stringify([...draft.archive].sort()) !== JSON.stringify([...query.data.policy.archive].sort()) ||
    JSON.stringify([...draft.delete].sort()) !== JSON.stringify([...query.data.policy.delete].sort()) : false

  return (
    <div className="ui-card ui-card-accent mt-5 max-w-4xl p-6">
      <SectionHeading label="Who may archive and delete records" accent="system" />
      <p className="mb-4 text-[12px] text-[var(--color-text-muted)]">
        Applies to customers, merchants, employees and drivers. Archiving hides a record and keeps its history. Deleting is only possible
        when a record has no history at all.
      </p>
      <div className="ui-inset overflow-x-auto">
        <table className="w-full min-w-[420px] text-[13px]">
          <thead>
            <tr>
              <th className="px-3 py-2 text-left">Role</th>
              <th className="px-3 py-2">Archive and restore</th>
              <th className="px-3 py-2">Delete</th>
            </tr>
          </thead>
          <tbody>
            {POLICY_ROLES.map((role) => (
              <tr key={role} className="border-t border-[var(--color-border)]">
                <td className="px-3 py-2 font-medium">{ROLE_LABEL[role]}</td>
                {(['archive', 'delete'] as const).map((kind) => (
                  <td key={kind} className="px-3 py-2 text-center">
                    {role === 'ADMIN' ? (
                      <span className="inline-flex items-center gap-1 text-[12px] text-[var(--color-text-muted)]">
                        <Lock className="size-3.5" aria-hidden /> Always
                      </span>
                    ) : (
                      <input
                        type="checkbox"
                        aria-label={`${ROLE_LABEL[role]} may ${kind === 'archive' ? 'archive and restore' : 'delete'} records`}
                        checked={draft[kind].includes(role)}
                        onChange={() => toggle(kind, role)}
                      />
                    )}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="mt-4 flex justify-end">
        <Button disabled={!dirty || save.isPending} onClick={() => save.mutate()}>
          {save.isPending ? 'Saving…' : 'Save'}
        </Button>
      </div>
    </div>
  )
}

export function UsersAccessSection() {
  const { showToast } = useApp()
  const { user: me } = useAuth()
  const queryClient = useQueryClient()
  const usersQuery = useQuery({ queryKey: ['admin-users'], queryFn: () => usersApi.list() })
  const policyQuery = useQuery({ queryKey: ['record-policy'], queryFn: () => usersApi.getRecordPolicy() })
  const policy = policyQuery.data?.policy

  const [editorOpen, setEditorOpen] = useState(false)
  const [editing, setEditing] = useState<ApiUserAdmin | null>(null)
  const [toggleTarget, setToggleTarget] = useState<ApiUserAdmin | null>(null)
  const [resetTarget, setResetTarget] = useState<ApiUserAdmin | null>(null)
  const [secret, setSecret] = useState<{ name: string; email: string; password: string } | null>(null)
  const [form, setForm] = useState({
    name: '',
    email: '',
    password: '',
    role: 'TURKEY_OPERATIONS' as UserRole,
    active: true,
  })
  const [moduleAccess, setModuleAccess] = useState<Record<string, ModuleAccess>>({})
  const [extras, setExtras] = useState<Set<Permission>>(new Set())

  const saveMutation = useMutation({
    mutationFn: async () => {
      const permissions = buildPermissionsFromUi(form.role, moduleAccess, extras)
      if (editing) {
        return usersApi.update(editing.id, {
          name: form.name,
          role: form.role,
          active: form.active,
          permissions,
        })
      }
      return usersApi.create({
        name: form.name,
        email: form.email,
        ...(form.password ? { password: form.password } : {}),
        role: form.role,
        active: form.active,
        permissions,
      })
    },
    onSuccess: (saved) => {
      queryClient.invalidateQueries({ queryKey: ['admin-users'] })
      setEditorOpen(false)
      showToast(editing ? 'User updated.' : 'User created.', 'success')
      // A password made for the person is shown once, here, and nowhere else.
      if (!editing && saved && 'temporaryPassword' in saved && saved.temporaryPassword) {
        setSecret({ name: saved.name, email: saved.email, password: saved.temporaryPassword })
      }
    },
    onError: (e) => showToast(apiErrorMessage(e, 'Failed to save user.'), 'error'),
  })

  const toggleActive = useMutation({
    mutationFn: (u: ApiUserAdmin) => usersApi.update(u.id, { active: !u.active }),
    onSuccess: (_res, u) => {
      queryClient.invalidateQueries({ queryKey: ['admin-users'] })
      setToggleTarget(null)
      showToast(u.active ? `${u.name} can no longer sign in.` : `${u.name} can sign in again.`, 'success')
    },
    onError: (e) => {
      setToggleTarget(null)
      showToast(apiErrorMessage(e, 'Could not change this account.'), 'error')
    },
  })

  const resetPassword = useMutation({
    mutationFn: (u: ApiUserAdmin) => usersApi.resetPassword(u.id),
    onSuccess: (res, u) => {
      queryClient.invalidateQueries({ queryKey: ['admin-users'] })
      setResetTarget(null)
      setSecret({ name: u.name, email: u.email, password: res.temporaryPassword })
    },
    onError: (e) => {
      setResetTarget(null)
      showToast(apiErrorMessage(e, 'Could not reset the password.'), 'error')
    },
  })

  const unlock = useMutation({
    mutationFn: (u: ApiUserAdmin) => usersApi.unlock(u.id),
    onSuccess: (_r, u) => {
      queryClient.invalidateQueries({ queryKey: ['admin-users'] })
      showToast(`${u.name} can sign in again.`, 'success')
    },
    onError: (e) => showToast(apiErrorMessage(e, 'Could not unlock this account.'), 'error'),
  })

  const signOutEverywhere = useMutation({
    mutationFn: (u: ApiUserAdmin) => usersApi.signOutEverywhere(u.id),
    onSuccess: (r, u) => showToast(`${u.name} was signed out of ${r.sessionsEnded} place(s).`, 'success'),
    onError: (e) => showToast(apiErrorMessage(e, 'Could not sign this person out.'), 'error'),
  })

  const accessFor = (role: UserRole) => {
    const base = permissionsForRole(role)
    const access: Record<string, ModuleAccess> = {}
    for (const mod of PERMISSION_MODULES) access[mod.id] = moduleAccessFromPermissions(base, mod)
    return access
  }

  const openCreate = () => {
    setEditing(null)
    setForm({ name: '', email: '', password: '', role: 'TURKEY_OPERATIONS', active: true })
    setModuleAccess(accessFor('TURKEY_OPERATIONS'))
    setExtras(defaultExtrasFor('TURKEY_OPERATIONS', policy))
    setEditorOpen(true)
  }

  const openEdit = (u: ApiUserAdmin) => {
    setEditing(u)
    setForm({ name: u.name, email: u.email, password: '', role: u.role, active: u.active })
    const access: Record<string, ModuleAccess> = {}
    for (const mod of PERMISSION_MODULES) access[mod.id] = moduleAccessFromPermissions(u.permissions, mod)
    setModuleAccess(access)
    const ex = new Set<Permission>()
    for (const row of FINANCIAL_EXTRA) {
      if (u.permissions.includes(row.permission)) ex.add(row.permission)
    }
    setExtras(ex)
    setEditorOpen(true)
  }

  const users = usersQuery.data ?? []
  const roleLabel = useMemo(() => ROLE_LABEL, [])

  return (
    <>
      <div className="ui-card ui-card-accent max-w-4xl p-6">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div>
            <SectionHeading label="Users & Access" accent="ops" />
            <p className="text-[12px] text-[var(--color-text-muted)]">
              Only the Admin creates logins, sets roles and rights, resets passwords and turns accounts on or off. Passwords are stored hashed only and shown once when you create or reset them.
            </p>
          </div>
          <Button onClick={openCreate}>Create user</Button>
        </div>

        <DataTable>
          <table className="ui-table w-full text-left text-[13px]">
            <thead>
              <tr className="border-b border-[var(--color-border)] bg-[var(--color-surface-muted)]">
                {['Name', 'Email', 'Role', 'Status', 'Last login', ''].map((h) => (
                  <th key={h} className="px-3 py-2 font-semibold text-[var(--color-text-muted)]">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {users.map((u) => (
                <tr key={u.id} className="border-b border-[var(--color-border)]">
                  <td className="px-3 py-2 font-medium">{u.name}</td>
                  <td className="px-3 py-2">{u.email}</td>
                  <td className="px-3 py-2">{roleLabel[u.role]}</td>
                  <td className="px-3 py-2">
                    <div className="flex flex-wrap gap-1">
                      <StatusBadge label={u.active ? 'Active' : 'Disabled'} variant={u.active ? 'success' : 'neutral'} />
                      {u.lockedUntil && new Date(u.lockedUntil).getTime() > Date.now() ? <StatusBadge label="Locked" variant="danger" /> : null}
                      {u.mustChangePassword ? <StatusBadge label="Temporary password" variant="warning" /> : null}
                    </div>
                  </td>
                  <td className="px-3 py-2 text-[var(--color-text-muted)]">
                    {u.lastLoginAt ? formatDateTime(u.lastLoginAt) : '—'}
                  </td>
                  <td className="px-3 py-2 text-right">
                    <div className="flex justify-end gap-2">
                      <Button variant="secondary" size="sm" onClick={() => openEdit(u)}>
                        Edit
                      </Button>
                      {u.lockedUntil && new Date(u.lockedUntil).getTime() > Date.now() ? (
                        <Button variant="secondary" size="sm" disabled={unlock.isPending} onClick={() => unlock.mutate(u)}>
                          Unlock
                        </Button>
                      ) : null}
                      <Button variant="secondary" size="sm" onClick={() => setResetTarget(u)}>
                        Reset password
                      </Button>
                      {u.id !== me?.id ? (
                        <Button variant="secondary" size="sm" disabled={signOutEverywhere.isPending} onClick={() => signOutEverywhere.mutate(u)}>
                          Sign out everywhere
                        </Button>
                      ) : null}
                      {u.id !== me?.id ? (
                        <Button variant="secondary" size="sm" onClick={() => setToggleTarget(u)}>
                          {u.active ? 'Disable' : 'Enable'}
                        </Button>
                      ) : null}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </DataTable>

        <ConfirmModal
          open={Boolean(toggleTarget)}
          onClose={() => setToggleTarget(null)}
          title={toggleTarget?.active ? 'Disable this account?' : 'Enable this account?'}
          description={
            toggleTarget?.active
              ? `${toggleTarget?.name} will be signed out and cannot sign in until you enable the account again. Their records stay.`
              : `${toggleTarget?.name} will be able to sign in again.`
          }
          confirmLabel={toggleTarget?.active ? 'Disable' : 'Enable'}
          confirmVariant={toggleTarget?.active ? 'danger' : 'primary'}
          onConfirm={() => toggleTarget && toggleActive.mutate(toggleTarget)}
        />

        <ConfirmModal
          open={Boolean(resetTarget)}
          onClose={() => setResetTarget(null)}
          title="Reset this password?"
          description={`${resetTarget?.name} will be signed out everywhere and their old password stops working. You get a new temporary password to give them, and they must choose their own at the next sign in.`}
          confirmLabel="Reset password"
          confirmVariant="danger"
          onConfirm={() => resetTarget && resetPassword.mutate(resetTarget)}
        />

        <Modal open={Boolean(secret)} onClose={() => setSecret(null)} title="Temporary password" description="Shown once. It is not saved anywhere readable.">
          <div className="flex flex-col gap-3">
            <p className="text-[13px]">
              Give this to <strong>{secret?.name}</strong> ({secret?.email}) in person or by a private message. They must choose their own password the first time they sign in.
            </p>
            <code className="select-all rounded-[var(--radius-md)] bg-[var(--color-surface-muted)] p-3 text-center text-[18px] font-bold tracking-wider" data-testid="temporary-password">
              {secret?.password}
            </code>
            <div className="flex justify-end gap-2">
              <Button
                variant="secondary"
                onClick={() => {
                  if (secret) void navigator.clipboard?.writeText(secret.password)
                  showToast('Copied.', 'success')
                }}
              >
                Copy
              </Button>
              <Button onClick={() => setSecret(null)}>I have given it to them</Button>
            </div>
          </div>
        </Modal>

        <Modal open={editorOpen} onClose={() => setEditorOpen(false)} title={editing ? 'Edit user' : 'Create user'}>
          <div className="flex max-h-[70vh] flex-col gap-4 overflow-y-auto p-1">
            <FormField label="Name" required>
              <input className={inputClassName} value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} />
            </FormField>
            {!editing && (
              <FormField label="Email" required>
                <input
                  className={inputClassName}
                  type="email"
                  value={form.email}
                  onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))}
                />
              </FormField>
            )}
            {!editing && (
              <FormField
                label="Temporary password (optional)"
                hint="Leave empty to make a strong one for you. The person must choose their own at first sign in."
              >
                <input
                  className={inputClassName}
                  type="password"
                  autoComplete="new-password"
                  value={form.password}
                  onChange={(e) => setForm((f) => ({ ...f, password: e.target.value }))}
                />
              </FormField>
            )}
            <FormField label="Role" hint="Only an Admin can manage users and permissions.">
              <select
                className={selectClassName}
                value={form.role}
                onChange={(e) => {
                  const role = e.target.value as UserRole
                  setForm((f) => ({ ...f, role }))
                  setModuleAccess(accessFor(role))
                  setExtras(defaultExtrasFor(role, policy))
                }}
              >
                {ROLES.map((r) => (
                  <option key={r} value={r}>
                    {roleLabel[r]}
                  </option>
                ))}
              </select>
            </FormField>
            <label className="flex items-center gap-2 text-[13px]">
              <input type="checkbox" checked={form.active} onChange={(e) => setForm((f) => ({ ...f, active: e.target.checked }))} />
              Account active
            </label>

            <div>
              <p className="mb-2 text-[12px] font-bold uppercase tracking-wide text-[var(--color-text-muted)]">Module access</p>
              <div className="ui-inset overflow-x-auto">
                <table className="w-full min-w-[420px] text-[12px]">
                  <thead>
                    <tr>
                      <th className="px-2 py-1 text-left">Module</th>
                      <th className="px-2 py-1">None</th>
                      <th className="px-2 py-1">View</th>
                      <th className="px-2 py-1">Edit</th>
                    </tr>
                  </thead>
                  <tbody>
                    {PERMISSION_MODULES.map((mod) => (
                      <tr key={mod.id} className="border-t border-[var(--color-border)]">
                        <td className="px-2 py-1.5 font-medium">{mod.label}</td>
                        {(['none', 'view', 'edit'] as ModuleAccess[]).map((level) => (
                          <td key={level} className="px-2 py-1.5 text-center">
                            <input
                              type="radio"
                              name={`mod-${mod.id}`}
                              checked={(moduleAccess[mod.id] ?? 'none') === level}
                              onChange={() => setModuleAccess((m) => ({ ...m, [mod.id]: level }))}
                            />
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div>
              <p className="mb-2 text-[12px] font-bold uppercase tracking-wide text-[var(--color-text-muted)]">Financial and record rights</p>
              <div className="flex flex-col gap-2">
                {FINANCIAL_EXTRA.map((row) => (
                  <label key={row.id} className="flex items-center gap-2 text-[13px]">
                    <input
                      type="checkbox"
                      checked={extras.has(row.permission)}
                      onChange={(e) => {
                        setExtras((prev) => {
                          const next = new Set(prev)
                          if (e.target.checked) next.add(row.permission)
                          else next.delete(row.permission)
                          return next
                        })
                      }}
                    />
                    {row.label}
                  </label>
                ))}
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <Button variant="secondary" onClick={() => setEditorOpen(false)}>
                Cancel
              </Button>
              <Button
                disabled={saveMutation.isPending || !form.name.trim() || (!editing && !form.email)}
                onClick={() => saveMutation.mutate()}
              >
                {saveMutation.isPending ? 'Saving…' : 'Save'}
              </Button>
            </div>
          </div>
        </Modal>
      </div>
      <RecordPolicyCard />
    </>
  )
}
