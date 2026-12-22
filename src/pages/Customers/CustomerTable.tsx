import { Archive, ArchiveRestore, Eye, MoreHorizontal, Pencil, Trash2 } from 'lucide-react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useEffect, useState, useSyncExternalStore } from 'react'
import { useNavigate } from 'react-router-dom'
import { apiErrorMessage } from '../../api/client'
import { customersApi, type UpdateCustomerInput } from '../../api/customers'
import { useCustomer } from '../../hooks/queries/useCustomers'
import { useAreas } from '../../hooks/queries/useMasterData'
import { EditCustomerDrawer } from '../CustomerProfile/EditCustomerDrawer'
import { useApp } from '../../app/providers/AppProvider'
import { useAuth } from '../../app/providers/AuthProvider'
import { ActionMenu, type ActionMenuItem } from '../../components/ui/ActionMenu'
import { Button } from '../../components/ui/Button'
import { EmptyState } from '../../components/ui/EmptyState'
import { Modal } from '../../components/ui/Modal'
import { RightDrawer } from '../../components/ui/RightDrawer'
import { StatusBadge } from '../../components/ui/StatusBadge'
import type { Customer } from '../../data/types/entities'
import { queryKeys } from '../../hooks/queries/keys'
import { customerStatusMap } from '../../lib/statusMaps'
import { cn } from '../../lib/cn'
import type { CustomerMoneyRow } from '../../api/operationsFlow'
import { CustomerBalanceCell, MoneyStack } from '../../components/customers/MoneyCells'

type MoneyKey = 'goodsOwed' | 'shippingAtDoor' | 'unusedCredit'
const MONEY_COLUMNS: Array<{ label: string; key: MoneyKey; tone: 'owed' | 'good' }> = [
  { label: 'Goods owed', key: 'goodsOwed', tone: 'owed' },
  { label: 'Shipping to collect', key: 'shippingAtDoor', tone: 'owed' },
  { label: 'Money left in balance', key: 'unusedCredit', tone: 'good' },
]
const moneyIn = (money: CustomerMoneyRow[] | null | undefined, key: MoneyKey) => (money ?? []).filter((m) => m[key] != null).map((m) => ({ code: m.currency, amount: m[key]! }))

interface CustomerTableProps {
  customers: Customer[]
  selectedIds: Set<string>
  onToggle: (id: string) => void
  onToggleAll: (ids: string[]) => void
}

type ConfirmState =
  | { type: 'archive'; customer: Customer }
  | { type: 'restore'; customer: Customer }
  | { type: 'delete'; customer: Customer; blockers: string[] }
  | null

const MD_QUERY = '(min-width: 768px)'

function subscribeMd(onStoreChange: () => void) {
  const mq = window.matchMedia(MD_QUERY)
  mq.addEventListener('change', onStoreChange)
  return () => mq.removeEventListener('change', onStoreChange)
}

function getMdSnapshot() {
  return window.matchMedia(MD_QUERY).matches
}

function customerMenuItems(
  customer: Customer,
  canWrite: boolean,
  rights: { archive: boolean; delete: boolean },
  actions: {
    view: (id: string) => void
    edit: (id: string) => void
    archive: (id: string) => void
    restore: (id: string) => void
    remove: (id: string) => void
  },
): ActionMenuItem[] {
  const id = customer.id
  const items: ActionMenuItem[] = [{ label: 'View', icon: Eye, onClick: () => actions.view(id) }]
  if (!canWrite) return items

  items.push({ label: 'Edit', icon: Pencil, onClick: () => actions.edit(id) })
  if (rights.archive) {
    if (customer.status !== 'inactive') {
      items.push({ label: 'Archive', icon: Archive, onClick: () => actions.archive(id) })
    } else {
      items.push({ label: 'Restore', icon: ArchiveRestore, onClick: () => actions.restore(id) })
    }
  }
  if (rights.delete) {
    items.push({
      label: 'Delete',
      icon: Trash2,
      destructive: true,
      separatorBefore: true,
      onClick: () => actions.remove(id),
    })
  }
  return items
}

function CustomerRowMenu({
  customer,
  canWrite,
  rights,
  open,
  onOpen,
  onClose,
  actions,
}: {
  customer: Customer
  canWrite: boolean
  rights: { archive: boolean; delete: boolean }
  open: boolean
  onOpen: () => void
  onClose: () => void
  actions: {
    view: (id: string) => void
    edit: (id: string) => void
    archive: (id: string) => void
    restore: (id: string) => void
    remove: (id: string) => void
  }
}) {
  return (
    <ActionMenu
      open={open}
      onClose={onClose}
      trigger={
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation()
            onOpen()
          }}
          className="rounded-[var(--radius-md)] p-1.5 hover:bg-[var(--color-surface-muted)]"
          aria-label="Customer actions"
        >
          <MoreHorizontal className="size-4 text-[var(--color-text-muted)]" />
        </button>
      }
      items={customerMenuItems(customer, canWrite, rights, actions)}
    />
  )
}

export function CustomerTable({
  customers,
  selectedIds,
  onToggle,
  onToggleAll,
}: CustomerTableProps) {
  const navigate = useNavigate()
  const { showToast } = useApp()
  const { can } = useAuth()
  const canWrite = can('customers:write')
  const rights = { archive: can('records:archive'), delete: can('records:delete') }
  const queryClient = useQueryClient()
  const isDesktop = useSyncExternalStore(subscribeMd, getMdSnapshot, () => true)
  const [menuId, setMenuId] = useState<string | null>(null)
  const [confirm, setConfirm] = useState<ConfirmState>(null)
  const [editCustomerId, setEditCustomerId] = useState<string | null>(null)
  const { data: areas = [] } = useAreas()
  const editCustomerQuery = useCustomer(editCustomerId ?? undefined)

  const updateCustomer = useMutation({
    mutationFn: ({ id, ...input }: UpdateCustomerInput & { id: string }) =>
      customersApi.update(id, input),
    onSuccess: (_data, vars) => {
      queryClient.invalidateQueries({ queryKey: queryKeys.customers.all })
      queryClient.invalidateQueries({ queryKey: queryKeys.customers.detail(vars.id) })
    },
  })

  const deleteCustomer = useMutation({
    mutationFn: (id: string) => customersApi.delete(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.customers.all })
    },
  })

  useEffect(() => {
    setMenuId(null)
  }, [isDesktop])

  useEffect(() => {
    if (!editCustomerId || !editCustomerQuery.isError) return
    showToast(apiErrorMessage(editCustomerQuery.error, 'Could not load customer for edit.'), 'error')
    setEditCustomerId(null)
  }, [editCustomerId, editCustomerQuery.isError, editCustomerQuery.error, showToast])

  const findCustomer = (id: string) => customers.find((c) => c.id === id)

  const actions = {
    view: (id: string) => {
      navigate(`/customers/${id}`)
    },
    edit: (id: string) => {
      setEditCustomerId(id)
    },
    archive: (id: string) => {
      const customer = findCustomer(id)
      if (!customer) {
        showToast('Customer is no longer on this page.', 'error')
        return
      }
      setConfirm({ type: 'archive', customer })
    },
    restore: (id: string) => {
      const customer = findCustomer(id)
      if (!customer) {
        showToast('Customer is no longer on this page.', 'error')
        return
      }
      setConfirm({ type: 'restore', customer })
    },
    remove: (id: string) => {
      const customer = findCustomer(id)
      if (!customer) {
        showToast('Customer is no longer on this page.', 'error')
        return
      }
      void (async () => {
        try {
          const elig = await customersApi.deleteEligibility(id)
          setConfirm({
            type: 'delete',
            customer,
            blockers: elig.canHardDelete ? [] : elig.blockers,
          })
        } catch (error) {
          showToast(apiErrorMessage(error, 'Could not check delete eligibility.'), 'error')
        }
      })()
    },
  }

  const allSelected = customers.length > 0 && customers.every((c) => selectedIds.has(c.id))

  if (customers.length === 0) {
    return <EmptyState title="No customers found" message="Try adjusting your search or filters." />
  }

  return (
    <div className="min-w-0 w-full max-w-full">
      {!isDesktop ? (
        <div className="flex flex-col gap-3 p-4">
          {customers.map((customer) => {
            const status = customerStatusMap[customer.status]
            return (
              <article
                key={customer.id}
                className={cn(
                  'ui-card ui-card-interactive p-4',
                  selectedIds.has(customer.id) && 'ring-2 ring-[var(--color-brand-primary)]/30',
                )}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <button
                      type="button"
                      onClick={() => navigate(`/customers/${customer.id}`)}
                      className="truncate text-left font-semibold text-[var(--color-brand-link)] hover:underline"
                    >
                      {customer.name}
                    </button>
                    <p className="mt-0.5 truncate text-[12px] text-[var(--color-text-muted)]">
                      {customer.code} · {customer.area}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <StatusBadge label={status.label} variant={status.variant} />
                    <CustomerRowMenu
                      customer={customer}
                      canWrite={canWrite}
                      rights={rights}
                      open={menuId === customer.id}
                      onOpen={() => setMenuId((current) => (current === customer.id ? null : customer.id))}
                      onClose={() => setMenuId(null)}
                      actions={actions}
                    />
                  </div>
                </div>
                <dl className="mt-3 grid grid-cols-2 gap-2 text-[12px]">
                  <div>
                    <dt className="text-[var(--color-text-muted)]">Balance</dt>
                    <dd><CustomerBalanceCell money={customer.money} /></dd>
                  </div>
                  <div>
                    <dt className="text-[var(--color-text-muted)]">Orders open · shipments</dt>
                    <dd className="font-semibold">{customer.orders ? customer.orders.open : '—'} · {customer.activeShipments}</dd>
                  </div>
                  {customer.money ? MONEY_COLUMNS.map((m) => (
                    <div key={m.label}>
                      <dt className="text-[var(--color-text-muted)]">{m.label}</dt>
                      <dd className="[&>span]:items-start"><MoneyStack rows={moneyIn(customer.money, m.key)} tone={m.tone} /></dd>
                    </div>
                  )) : null}
                  <div className="min-w-0">
                    <dt className="text-[var(--color-text-muted)]">Phone</dt>
                    <dd className="truncate">{customer.phone}</dd>
                  </div>
                  <div className="min-w-0">
                    <dt className="text-[var(--color-text-muted)]">Last activity</dt>
                    <dd className="truncate">{customer.lastActivity}</dd>
                  </div>
                </dl>
              </article>
            )
          })}
        </div>
      ) : (
        <table className="ui-table w-full min-w-[1250px] text-left text-[13px]">
          <thead>
            <tr className="border-b border-[var(--color-border)]">
              <th className="w-10 px-4 py-3">
                <input
                  type="checkbox"
                  checked={allSelected}
                  onChange={() =>
                    onToggleAll(allSelected ? [] : customers.map((c) => c.id))
                  }
                  aria-label="Select all"
                />
              </th>
              <th className="px-4 py-3">Code</th>
              <th className="px-4 py-3">Customer</th>
              <th className="px-4 py-3">Open orders</th>
              <th className="px-4 py-3">Balance</th>
              {MONEY_COLUMNS.map((m) => <th key={m.label} className="col-numeric px-4 py-3">{m.label}</th>)}
              <th className="px-4 py-3">Phone</th>
              <th className="px-4 py-3">Area</th>
              <th className="px-4 py-3">Active Shipments</th>
              <th className="px-4 py-3">Created</th>
              <th className="px-4 py-3">Last Activity</th>
              <th className="px-4 py-3">Status</th>
              <th className="w-12 px-2 py-3" />
            </tr>
          </thead>
          <tbody>
            {customers.map((customer) => {
              const status = customerStatusMap[customer.status]
              return (
                <tr
                  key={customer.id}
                  className={cn(
                    'border-b border-[var(--color-border)]',
                    selectedIds.has(customer.id) && 'is-selected',
                  )}
                >
                  <td className="px-4 py-3">
                    <input
                      type="checkbox"
                      checked={selectedIds.has(customer.id)}
                      onChange={() => onToggle(customer.id)}
                      aria-label={`Select ${customer.name}`}
                    />
                  </td>
                  <td className="max-w-[140px] truncate px-4 py-3 font-medium text-[var(--color-brand-link)]">
                    <button type="button" onClick={() => navigate(`/customers/${customer.id}`)} className="hover:underline">
                      {customer.code}
                    </button>
                  </td>
                  <td className="max-w-[220px] truncate px-4 py-3 font-medium text-[var(--color-text-primary)]">
                    {customer.name}
                  </td>
                  <td className="px-4 py-3 whitespace-nowrap text-[var(--color-text-secondary)]">{customer.orders ? `${customer.orders.open} of ${customer.orders.total}` : '—'}</td>
                  <td className="px-4 py-3"><CustomerBalanceCell money={customer.money} /></td>
                  {MONEY_COLUMNS.map((m) => <td key={m.label} className="col-numeric px-4 py-3"><MoneyStack rows={moneyIn(customer.money, m.key)} tone={m.tone} /></td>)}
                  <td className="max-w-[140px] truncate px-4 py-3 text-[var(--color-text-secondary)]">{customer.phone}</td>
                  <td className="max-w-[140px] truncate px-4 py-3 text-[var(--color-text-secondary)]">{customer.area}</td>
                  <td className="px-4 py-3 text-[var(--color-text-secondary)]">{customer.activeShipments}</td>
                  <td className="px-4 py-3 text-[var(--color-text-secondary)]">{customer.created}</td>
                  <td className="max-w-[140px] truncate px-4 py-3 text-[var(--color-text-muted)]">{customer.lastActivity}</td>
                  <td className="px-4 py-3">
                    <StatusBadge label={status.label} variant={status.variant} />
                  </td>
                  <td className="w-12 px-2 py-3">
                    <CustomerRowMenu
                      customer={customer}
                      canWrite={canWrite}
                      rights={rights}
                      open={menuId === customer.id}
                      onOpen={() => setMenuId((current) => (current === customer.id ? null : customer.id))}
                      onClose={() => setMenuId(null)}
                      actions={actions}
                    />
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      )}

      <Modal
        open={confirm?.type === 'archive'}
        onClose={() => setConfirm(null)}
        title="Archive customer?"
        description={
          confirm?.type === 'archive'
            ? `Historical records will remain available. ${confirm.customer.code} – ${confirm.customer.name} will no longer appear in active selectors.`
            : ''
        }
        footer={
          <>
            <Button variant="secondary" onClick={() => setConfirm(null)}>Cancel</Button>
            <Button
              loading={updateCustomer.isPending}
              onClick={async () => {
                if (confirm?.type !== 'archive') return
                try {
                  await updateCustomer.mutateAsync({ id: confirm.customer.id, status: 'INACTIVE' })
                  showToast('Customer archived.', 'success')
                  setConfirm(null)
                } catch (error) {
                  showToast(apiErrorMessage(error, 'Archive failed.'), 'error')
                }
              }}
            >
              Archive
            </Button>
          </>
        }
      >
        <span className="sr-only">Confirm archive</span>
      </Modal>

      <Modal
        open={confirm?.type === 'restore'}
        onClose={() => setConfirm(null)}
        title="Restore customer?"
        description={
          confirm?.type === 'restore'
            ? `${confirm.customer.code} – ${confirm.customer.name} will appear in active selectors again.`
            : ''
        }
        footer={
          <>
            <Button variant="secondary" onClick={() => setConfirm(null)}>Cancel</Button>
            <Button
              loading={updateCustomer.isPending}
              onClick={async () => {
                if (confirm?.type !== 'restore') return
                try {
                  await updateCustomer.mutateAsync({ id: confirm.customer.id, status: 'ACTIVE' })
                  showToast('Customer restored.', 'success')
                  setConfirm(null)
                } catch (error) {
                  showToast(apiErrorMessage(error, 'Restore failed.'), 'error')
                }
              }}
            >
              Restore
            </Button>
          </>
        }
      >
        <span className="sr-only">Confirm restore</span>
      </Modal>

      <Modal
        open={confirm?.type === 'delete'}
        onClose={() => setConfirm(null)}
        title={
          confirm?.type === 'delete' && confirm.blockers.length
            ? 'Cannot delete customer'
            : 'Delete customer?'
        }
        description={
          confirm?.type === 'delete'
            ? confirm.blockers.length
              ? `This customer has ${confirm.blockers.join(', ')}. Archive instead to hide them from active lists.`
              : `This permanently deletes ${confirm.customer.code} – ${confirm.customer.name}. This action cannot be undone.`
            : ''
        }
        footer={
          confirm?.type === 'delete' ? (
            <>
              <Button variant="secondary" onClick={() => setConfirm(null)}>Cancel</Button>
              {confirm.blockers.length ? (
                <Button
                  onClick={() => {
                    setConfirm({ type: 'archive', customer: confirm.customer })
                  }}
                >
                  Archive instead
                </Button>
              ) : (
                <Button
                  loading={deleteCustomer.isPending}
                  onClick={async () => {
                    try {
                      await deleteCustomer.mutateAsync(confirm.customer.id)
                      showToast('Customer deleted.', 'success')
                      setConfirm(null)
                    } catch (error) {
                      showToast(apiErrorMessage(error, 'Delete failed.'), 'error')
                    }
                  }}
                >
                  Delete
                </Button>
              )}
            </>
          ) : null
        }
      >
        <span className="sr-only">Confirm delete</span>
      </Modal>

      {editCustomerId && editCustomerQuery.data ? (
        <EditCustomerDrawer
          open
          onClose={() => setEditCustomerId(null)}
          customer={editCustomerQuery.data}
          areas={areas}
          submitting={updateCustomer.isPending}
          onSubmit={async (input) => {
            try {
              await updateCustomer.mutateAsync({ id: editCustomerId, ...input })
              showToast('Customer updated successfully.', 'success')
              setEditCustomerId(null)
            } catch (error) {
              showToast(apiErrorMessage(error, 'Failed to update customer.'), 'error')
              throw error
            }
          }}
        />
      ) : editCustomerId && editCustomerQuery.isFetching ? (
        <RightDrawer
          open
          onClose={() => setEditCustomerId(null)}
          title="Edit Customer"
          subtitle="Loading record…"
        >
          <p className="text-[13px] text-[var(--color-text-muted)]">Loading customer details…</p>
        </RightDrawer>
      ) : null}
    </div>
  )
}
