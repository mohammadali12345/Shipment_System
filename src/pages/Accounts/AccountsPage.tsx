import {
  ArrowLeftRight,
  Building2,
  CircleAlert,
  Download,
  Printer,
  Store,
  Truck,
  UserRound,
  Users,
  Wallet,
  X,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { useApp } from '../../app/providers/AppProvider'
import { useAuth } from '../../app/providers/AuthProvider'
import { apiErrorMessage } from '../../api/client'
import { exportsApi } from '../../api/exports'
import { documentsApi } from '../../api/documents'
import { useAsyncAction } from '../../hooks/useAsyncAction'
import type { ApiAccountListItem } from '../../api/types'
import { ActionMenu } from '../../components/ui/ActionMenu'
import { Button, IconButton } from '../../components/ui/Button'
import { Card, SectionHeading } from '../../components/ui/Card'
import { DataTable } from '../../components/ui/DataTable'
import { EmptyState } from '../../components/ui/EmptyState'
import { FilterSelect } from '../../components/ui/FilterSelect'
import { FilterToolbar, useActiveFilterCount } from '../../components/ui/FilterToolbar'
import { IconChip } from '../../components/ui/IconChip'
import { Money } from '../../components/ui/Money'
import { Pagination } from '../../components/ui/Pagination'
import { TableSkeleton } from '../../components/ui/Skeleton'
import { StatusBadge } from '../../components/ui/StatusBadge'
import { TabPanel, Tabs } from '../../components/ui/Tabs'
import { useAccounts, useAccountLedger, useCreateTransfer, useRecordCharge, useRecordPayment } from '../../hooks/queries/useAccounts'
import { useDebouncedValue } from '../../hooks/useDebouncedValue'
import { cardAccentVars, chipVars, type AccentFamily } from '../../lib/accents'
import { cn } from '../../lib/cn'
import { formatDateTime, formatMoney, isPositiveDecimal } from '../../lib/formatters'
import { ReverseModal, type ReverseTarget } from '../../components/finance/ReverseModal'
import { reversalTarget } from '../../lib/reversal'
import { AddChargeModal } from './AddChargeModal'
import { RecordPaymentModal } from './RecordPaymentModal'
import { TransferModal } from './TransferModal'

type AccountTab = 'all' | 'customer' | 'merchant' | 'driver' | 'employee'

const TABS: { value: AccountTab; label: string }[] = [
  { value: 'all', label: 'All Accounts' },
  { value: 'customer', label: 'Customers' },
  { value: 'merchant', label: 'Merchants' },
  { value: 'driver', label: 'Drivers' },
  { value: 'employee', label: 'Employees' },
]

const TAB_TYPE_MAP: Record<Exclude<AccountTab, 'all'>, string> = {
  customer: 'CUSTOMER',
  merchant: 'MERCHANT',
  driver: 'DRIVER',
  employee: 'EMPLOYEE',
}

const TYPE_LABELS: Record<ApiAccountListItem['type'], string> = {
  CUSTOMER: 'Customer',
  MERCHANT: 'Merchant',
  DRIVER: 'Driver',
  EMPLOYEE: 'Employee',
  INTERNAL: 'Internal',
}

/** Each account type keeps the accent + glyph of the domain it belongs to. */
const TYPE_ACCENTS: Record<ApiAccountListItem['type'], AccentFamily> = {
  CUSTOMER: 'ops',
  MERCHANT: 'ops',
  DRIVER: 'delivery',
  EMPLOYEE: 'finance',
  INTERNAL: 'system',
}

const TYPE_ICONS: Record<ApiAccountListItem['type'], LucideIcon> = {
  CUSTOMER: UserRound,
  MERCHANT: Store,
  DRIVER: Truck,
  EMPLOYEE: Users,
  INTERNAL: Building2,
}

const PAGE_SIZE = 25 // large volumes: fewer page turns

/** Navy feature surface for the single headline figure on this page. */
/**
 * Numeric column header with a colour key, so the debit / credit split reads
 * the same way as the amounts underneath it.
 */
function LedgerHeading({ label, side }: { label: string; side: 'debit' | 'credit' }) {
  return (
    <span className="inline-flex items-center justify-end gap-1.5">
      <span
        className="size-1.5 shrink-0 rounded-full"
        style={{
          background: side === 'debit' ? 'var(--color-negative)' : 'var(--color-positive)',
        }}
        aria-hidden
      />
      {label}
    </span>
  )
}

/** Small tinted type marker so the account domain is readable at a glance. */
function TypeChip({ type }: { type: ApiAccountListItem['type'] }) {
  const family = TYPE_ACCENTS[type]
  return (
    <span
      className="inline-flex items-center rounded-[var(--radius-xs)] border px-1.5 py-0.5 text-[11px] font-semibold whitespace-nowrap"
      style={{
        ...chipVars(family),
        color: 'var(--chip-fg)',
        backgroundColor: 'var(--chip-bg)',
        borderColor: 'var(--chip-border)',
      }}
    >
      {TYPE_LABELS[type]}
    </span>
  )
}

export function AccountsPage() {
  const { showToast } = useApp()
  const { can } = useAuth()
  const canFinanceWrite = can('finance:write')
  const canReverse = can('finance:reverse')
  const [reverseTarget, setReverseTarget] = useState<ReverseTarget | null>(null)

  const [tab, setTab] = useState<AccountTab>('all')
  const [search, setSearch] = useState('')
  const [typeFilter, setTypeFilter] = useState('all')
  const [balanceFilter, setBalanceFilter] = useState('all')
  const [page, setPage] = useState(1)
  const [selected, setSelected] = useState<ApiAccountListItem | null>(null)
  const [paymentOpen, setPaymentOpen] = useState(false)
  const [chargeOpen, setChargeOpen] = useState(false)
  const [transferOpen, setTransferOpen] = useState(false)
  const [transferFromId, setTransferFromId] = useState<string | null>(null)
  const [menuId, setMenuId] = useState<string | null>(null)
  const [actionTarget, setActionTarget] = useState<ApiAccountListItem | null>(null)
  const { run: runDoc, loading: docLoading } = useAsyncAction()

  const handleAccountExport = (account: ApiAccountListItem) =>
    runDoc(() => exportsApi.accountLedger(account.id), `${account.code} statement exported.`)

  const handleAccountPrint = (account: ApiAccountListItem) =>
    runDoc(() => documentsApi.accountStatementPdf(account.id, {}, true), 'Account statement opened for print.')

  const debouncedSearch = useDebouncedValue(search, 300)

  const apiType = useMemo(() => {
    if (typeFilter !== 'all') return TAB_TYPE_MAP[typeFilter as Exclude<AccountTab, 'all'>]
    if (tab !== 'all') return TAB_TYPE_MAP[tab]
    return undefined
  }, [tab, typeFilter])

  const outstanding =
    balanceFilter === 'outstanding' ? true : balanceFilter === 'settled' ? false : undefined

  const accountsQuery = useAccounts({
    page,
    pageSize: PAGE_SIZE,
    search: debouncedSearch || undefined,
    type: apiType,
    outstanding,
  })

  const recordPayment = useRecordPayment()
  const recordCharge = useRecordCharge()
  const createTransfer = useCreateTransfer()

  const accounts = accountsQuery.data?.data ?? []
  const pagination = accountsQuery.data?.pagination
  const totalPages = pagination?.totalPages ?? 1

  const ledgerQuery = useAccountLedger(selected?.id, { pageSize: 50 })
  const ledger = ledgerQuery.data?.data ?? []

  useEffect(() => {
    if (!selected) return
    const updated = accounts.find((a) => a.id === selected.id)
    if (updated) setSelected(updated)
  }, [accounts, selected?.id])

  const tableKey = `${tab}-${debouncedSearch}-${typeFilter}-${balanceFilter}-${page}`
  const activeFilterCount = useActiveFilterCount({ type: typeFilter, balance: balanceFilter }) + (search ? 1 : 0)

  const clearFilters = () => {
    setSearch('')
    setTypeFilter('all')
    setBalanceFilter('all')
    setTab('all')
    setPage(1)
  }

  const statusVariant = (status: ApiAccountListItem['balanceStatus']) => {
    if (status === 'settled') return 'success' as const
    if (status === 'outstanding') return 'warning' as const
    return 'info' as const
  }

  const statusLabel = (status: ApiAccountListItem['balanceStatus']) => {
    if (status === 'settled') return 'Nothing owed'
    if (status === 'outstanding') return 'Money owed'
    return 'Open'
  }

  const handleRecordPayment = async (data: {
    amount: string
    method: string
    notes: string
    cashboxAccountId?: string
    appliesTo?: 'SHIPPING' | 'GOODS'
    allowCredit?: boolean
    transferFee?: string
    feeBorneBy?: 'CUSTOMER' | 'COMPANY'
    addFeePercent?: number
  }) => {
    if (!actionTarget) return
    try {
      const saved = await recordPayment.mutateAsync({
        accountId: actionTarget.id,
        amount: data.amount,
        paymentMethod: data.method,
        notes: data.notes || undefined,
        cashboxAccountId: data.cashboxAccountId,
        appliesTo: data.appliesTo,
        allowCredit: data.allowCredit,
        transferFee: data.transferFee,
        feeBorneBy: data.feeBorneBy,
        addFeePercent: data.addFeePercent,
      })
      showToast(
        `Payment of ${formatMoney(data.amount, actionTarget.currency.code)} recorded.`,
        'success',
        actionTarget.type === 'CUSTOMER' ? [{ label: 'Receipt', onClick: () => { void documentsApi.paymentReceiptPdf(saved.id, true).catch((e) => showToast(apiErrorMessage(e, 'The receipt could not be opened.'), 'error')) } }] : undefined,
      )
      setPaymentOpen(false)
      setActionTarget(null)
    } catch (error) {
      showToast(apiErrorMessage(error, 'Failed to record payment.'), 'error')
      throw error
    }
  }

  const handleCreateTransfer = async (data: {
    fromAccountId: string
    toAccountId: string
    amount: string
    feeAmount?: string
    feeDescription?: string
    transferredAt?: string
    reference: string
    notes: string
  }) => {
    const from = accounts.find((a) => a.id === data.fromAccountId)
    try {
      const result = await createTransfer.mutateAsync({
        fromAccountId: data.fromAccountId,
        toAccountId: data.toAccountId,
        amount: data.amount,
        feeAmount: data.feeAmount,
        feeDescription: data.feeDescription,
        transferredAt: data.transferredAt,
        reference: data.reference || undefined,
        notes: data.notes || undefined,
      })
      showToast(
        `Transfer ${result.transferNumber ?? ''} of ${formatMoney(data.amount, from?.currency.code ?? 'USD')} completed.`,
        'success',
      )
      setTransferOpen(false)
      setTransferFromId(null)
    } catch (error) {
      showToast(apiErrorMessage(error, 'Could not move the money.'), 'error')
      throw error
    }
  }

  const handleAddCharge = async (data: { amount: string; description: string; reference: string; notes: string }) => {
    if (!actionTarget) return
    try {
      await recordCharge.mutateAsync({
        accountId: actionTarget.id,
        amount: data.amount,
        description: data.description,
        referenceType: data.reference ? 'MANUAL' : undefined,
        referenceId: data.reference || undefined,
        notes: data.notes || undefined,
      })
      showToast(
        `Charge of ${formatMoney(data.amount, actionTarget.currency.code)} added.`,
        'success',
      )
      setChargeOpen(false)
      setActionTarget(null)
    } catch (error) {
      showToast(apiErrorMessage(error, 'Could not add the charge.'), 'error')
      throw error
    }
  }

  if (accountsQuery.isError) {
    return (
      <div className="page-container">
        <Card
          accent="danger"
          accentEdge
          className="flex flex-col items-center gap-3 px-6 py-10 text-center"
        >
          <IconChip icon={CircleAlert} family="danger" size="lg" motion="none" />
          <p className="text-sm text-[var(--color-danger-text)]">
            {apiErrorMessage(accountsQuery.error, 'Could not load the list.')}
          </p>
        </Card>
      </div>
    )
  }

  return (
    <div className="page-container flex flex-col gap-5">
      {canFinanceWrite ? (
        <div className="flex justify-end">
          <Button
            variant="secondary"
            size="sm"
            icon={<ArrowLeftRight className="size-4" />}
            onClick={() => {
              setTransferFromId(null)
              setTransferOpen(true)
            }}
          >
            Transfer
          </Button>
        </div>
      ) : null}

      <Tabs items={TABS} value={tab} onChange={(v) => { setTab(v); setPage(1) }} />

      <TabPanel tabKey={tab}>
      <div className="ui-card overflow-hidden" style={cardAccentVars('finance')}>
        <div className="flex flex-col gap-3 border-b border-[var(--color-border)] bg-[var(--color-surface-header)] p-4">
          <FilterToolbar
            embedded
            search={search}
            onSearchChange={(v) => { setSearch(v); setPage(1) }}
            searchPlaceholder="Search code, name, phone, reference…"
            filters={
              <>
                <FilterSelect
                  label="Status"
                  value={balanceFilter}
                  onChange={(v) => { setBalanceFilter(v); setPage(1) }}
                  options={[
                    { value: 'all', label: 'All' },
                    { value: 'outstanding', label: 'Money owed' },
                    { value: 'settled', label: 'Nothing owed' },
                  ]}
                />
              </>
            }
            activeFilterCount={activeFilterCount}
            onClear={clearFilters}
          />
        </div>

        <div className="flex">
          <div className={cn('flex-1 overflow-x-auto transition-all', selected && 'lg:max-w-[calc(100%-360px)]')}>
            {accountsQuery.isLoading && !accountsQuery.data ? (
              <TableSkeleton rows={8} cols={10} />
            ) : accounts.length === 0 ? (
              <EmptyState
                title="Nobody found"
                message="Try adjusting your search or filters."
                icon={Wallet}
                accent="finance"
              />
            ) : (
              <>
                <DataTable animateKey={tableKey}>
                <table className="ui-table w-full min-w-[1000px] text-left text-[13px]">
                  <thead>
                    <tr>
                      <th className="text-left">Name</th>
                      <th className="text-left">Type</th>
                      <th className="text-left">Code</th>
                      <th className="text-left">Phone</th>
                      <th className="col-numeric">
                        <LedgerHeading label="Total Charged" side="debit" />
                      </th>
                      <th className="col-numeric">
                        <LedgerHeading label="Total Paid" side="credit" />
                      </th>
                      <th className="col-numeric">Current Balance</th>
                      <th className="text-left">Last Activity</th>
                      <th className="text-left">Status</th>
                      <th className="col-actions" />
                    </tr>
                  </thead>
                  <tbody>
                    {accounts.map((a) => (
                      <tr
                        key={a.id}
                        onClick={() => setSelected(a)}
                        className={cn('is-clickable', selected?.id === a.id && 'is-selected')}
                        style={cardAccentVars(TYPE_ACCENTS[a.type])}
                      >
                        <td>
                          <div className="flex min-w-0 items-center gap-2.5">
                            <IconChip
                              icon={TYPE_ICONS[a.type]}
                              family={TYPE_ACCENTS[a.type]}
                              size="sm"
                              motion="none"
                            />
                            <span className="cell-primary truncate">{a.name}</span>
                          </div>
                        </td>
                        <td><TypeChip type={a.type} /></td>
                        <td className="whitespace-nowrap"><span className="cell-secondary font-mono font-semibold">{a.code}</span></td>
                        <td><span className="cell-secondary">{a.phone}</span></td>
                        <td className="col-numeric">
                          <Money value={formatMoney(a.debit, a.currency.code)} size="sm" polarity="negative" />
                        </td>
                        <td className="col-numeric">
                          <Money value={formatMoney(a.credit, a.currency.code)} size="sm" polarity="positive" />
                        </td>
                        <td className="col-numeric">
                          <Money
                            value={formatMoney(a.balance, a.currency.code)}
                            size="md"
                            polarity={a.balanceStatus === 'outstanding' ? 'negative' : 'none'}
                          />
                        </td>
                        <td><span className="cell-secondary">{formatDateTime(a.lastActivityAt)}</span></td>
                        <td>
                          <StatusBadge label={statusLabel(a.balanceStatus)} variant={statusVariant(a.balanceStatus)} />
                        </td>
                        <td className="col-actions" onClick={(e) => e.stopPropagation()}>
                          <ActionMenu
                            open={menuId === a.id}
                            onClose={() => setMenuId(null)}
                            className={cn('row-actions', menuId === a.id && 'is-open')}
                            trigger={
                              <button
                                type="button"
                                onClick={() => setMenuId(menuId === a.id ? null : a.id)}
                                className="inline-flex size-[var(--control-height-sm)] items-center justify-center rounded-[var(--radius-md)] border border-transparent text-[15px] leading-none font-bold text-[var(--color-text-muted)] transition-[background-color,border-color,color,transform] duration-[var(--motion-fast)] ease-[var(--ease-hover)] hover:border-[var(--color-border)] hover:bg-[var(--color-surface-muted)] hover:text-[var(--color-text-primary)] active:scale-[0.94] motion-reduce:transform-none"
                              >⋯</button>
                            }
                            items={[
                              { label: 'See History', onClick: () => setSelected(a) },
                              ...(a.type === 'CUSTOMER' || a.type === 'MERCHANT'
                                ? [
                                    { label: a.type === 'CUSTOMER' ? 'Customer Pays Us' : 'Pay Merchant', onClick: () => { setActionTarget(a); setPaymentOpen(true) } },
                                    { label: 'Add Charge', onClick: () => { setActionTarget(a); setChargeOpen(true) } },
                                  ]
                                : []),
                              ...(canFinanceWrite
                                ? [{
                                    label: 'Move money from here',
                                    onClick: () => {
                                      setTransferFromId(a.id)
                                      setTransferOpen(true)
                                    },
                                  }]
                                : []),
                              { label: 'Print Statement', onClick: () => handleAccountPrint(a) },
                              { label: 'Export Statement', onClick: () => handleAccountExport(a) },
                            ]}
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                </DataTable>
                <Pagination
                  page={page}
                  totalPages={totalPages}
                  onPageChange={setPage}
                  totalItems={pagination?.total ?? accounts.length}
                  pageSize={PAGE_SIZE}
                />
              </>
            )}
          </div>

          {selected && (
            <aside
              className="hidden w-[360px] shrink-0 border-l border-[var(--color-border)] lg:flex lg:flex-col"
              style={cardAccentVars(TYPE_ACCENTS[selected.type])}
            >
              <div className="panel-head rounded-none">
                <div className="flex min-w-0 items-center gap-2.5">
                  <IconChip
                    icon={TYPE_ICONS[selected.type]}
                    family={TYPE_ACCENTS[selected.type]}
                    size="md"
                    motion="none"
                  />
                  <div className="min-w-0">
                    <h3 className="truncate font-semibold">{selected.name}</h3>
                    <p className="cell-secondary truncate">
                      {TYPE_LABELS[selected.type]} · {selected.code}
                    </p>
                  </div>
                </div>
                <IconButton
                  label="Close panel"
                  tooltip={false}
                  motion="rotate"
                  onClick={() => setSelected(null)}
                >
                  <X className="size-4" />
                </IconButton>
              </div>
              <div className="border-b border-[var(--color-border)] p-4">
                <div className="ui-inset flex flex-col gap-1.5 p-3.5">
                  <p className="metric-label">Current Balance</p>
                  <Money
                    value={formatMoney(selected.balance, selected.currency.code)}
                    size="lg"
                    polarity={selected.balanceStatus === 'outstanding' ? 'negative' : 'none'}
                  />
                </div>
                {selected.type === 'CUSTOMER' || selected.type === 'MERCHANT' ? (
                  <div className="mt-3 flex gap-2">
                    <Button className="flex-1" size="sm" onClick={() => { setActionTarget(selected); setPaymentOpen(true) }}>
                      {selected.type === 'CUSTOMER' ? 'Customer Pays Us' : 'Pay Merchant'}
                    </Button>
                    <Button variant="secondary" className="flex-1" size="sm" onClick={() => { setActionTarget(selected); setChargeOpen(true) }}>
                      Add Charge
                    </Button>
                  </div>
                ) : (
                  <p className="mt-3 text-[12px] text-[var(--color-text-muted)]">
                    Driver and employee money has its own screens: Hand Over Money, Give Advance and Money Back.
                  </p>
                )}
                <div className="mt-2 flex gap-2">
                  <Button variant="secondary" className="flex-1" size="sm" icon={<Printer className="size-3" />} disabled={docLoading} onClick={() => handleAccountPrint(selected)}>
                    Print
                  </Button>
                  <Button variant="secondary" className="flex-1" size="sm" icon={<Download className="size-3" />} disabled={docLoading} onClick={() => handleAccountExport(selected)}>
                    Export
                  </Button>
                </div>
              </div>
              <div className="flex-1 overflow-y-auto p-4">
                <SectionHeading label="Payment History" accent="finance" />
                {ledgerQuery.isLoading && !ledgerQuery.data ? (
                  <p className="text-[12px] text-[var(--color-text-muted)]">Loading history…</p>
                ) : ledger.length === 0 ? (
                  <p className="text-[12px] text-[var(--color-text-muted)]">No payments or charges yet.</p>
                ) : (
                  <div className="flex flex-col gap-2">
                    {ledger.map((entry) => {
                      const isDebit = isPositiveDecimal(entry.debit)
                      return (
                        <div
                          key={entry.id}
                          className="ui-inset p-3 text-[12px] transition-[border-color,box-shadow,transform] duration-[var(--motion-base)] ease-[var(--ease-hover)] hover:-translate-y-px hover:border-[var(--color-border-strong)] hover:shadow-[var(--shadow-sm)] motion-reduce:transform-none"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <span className="cell-primary min-w-0 truncate">{entry.description}</span>
                            <Money
                              size="sm"
                              polarity={isDebit ? 'negative' : 'positive'}
                              value={
                                isDebit
                                  ? `+${formatMoney(entry.debit, entry.currency.code)}`
                                  : `-${formatMoney(entry.credit, entry.currency.code)}`
                              }
                            />
                          </div>
                          <p className="cell-secondary mt-1">
                            {formatDateTime(entry.occurredAt)} · {entry.type.replace(/_/g, ' ')}
                            {entry.reversesEntryId ? ' · Reversal' : entry.reversalId ? ' · Reversed' : ''}
                          </p>
                          {canReverse && reversalTarget(entry) ? (
                            <button
                              type="button"
                              className="mt-1.5 text-[12px] font-semibold text-[var(--color-danger-text)] hover:underline"
                              onClick={() => {
                                const target = reversalTarget(entry)
                                if (target) setReverseTarget({ ...target, label: entry.description })
                              }}
                            >
                              Reverse…
                            </button>
                          ) : null}
                        </div>
                      )
                    })}
                  </div>
                )}
              </div>
            </aside>
          )}
        </div>
      </div>
      </TabPanel>

      <ReverseModal target={reverseTarget} onClose={() => setReverseTarget(null)} />
      <RecordPaymentModal
        open={paymentOpen}
        onClose={() => { setPaymentOpen(false); setActionTarget(null) }}
        account={actionTarget}
        submitting={recordPayment.isPending}
        onSubmit={handleRecordPayment}
      />
      <AddChargeModal
        open={chargeOpen}
        onClose={() => { setChargeOpen(false); setActionTarget(null) }}
        account={actionTarget}
        submitting={recordCharge.isPending}
        onSubmit={handleAddCharge}
      />
      <TransferModal
        open={transferOpen}
        onClose={() => { setTransferOpen(false); setTransferFromId(null) }}
        defaultFromAccount={accounts.find((a) => a.id === transferFromId) ?? null}
        submitting={createTransfer.isPending}
        onSubmit={handleCreateTransfer}
      />
    </div>
  )
}
