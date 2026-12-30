import { useEffect, useMemo, useState } from 'react'
import {
  ArrowLeftRight,
  Boxes,
  Building2,
  CircleDollarSign,
  FileSpreadsheet,
  Hash,
  MapPinned,
  PlaneTakeoff,
  RefreshCw,
  Ship,
  Tags,
  Users,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { apiErrorMessage } from '../../api/client'
import { useExpenseCategories, useGoodsCommission, useTransferFee } from '../../hooks/queries/useMasterData'
import { useApp } from '../../app/providers/AppProvider'
import { useSettings } from '../../app/providers/SettingsProvider'
import { Button } from '../../components/ui/Button'
import { DataTable } from '../../components/ui/DataTable'
import { EmptyState } from '../../components/ui/EmptyState'
import { FormField, inputClassName, selectClassName } from '../../components/ui/FormField'
import { IconChip } from '../../components/ui/IconChip'
import { StatusBadge, type StatusBadgeVariant } from '../../components/ui/StatusBadge'
import type { ImportJobStatus } from '../../types/import'
import { cardAccentVars, type AccentFamily } from '../../lib/accents'
import { TableSkeleton } from '../../components/ui/Skeleton'
import { TabPanel, Tabs } from '../../components/ui/Tabs'
import { formatDateTime } from '../../lib/formatters'
import {
  useCreateAirportPort,
  useCreateArea,
  useCreateGoodsType,
  useCreateExpenseCategory,
  useUpdateExpenseCategory,
  useSettingsBundle,
  useUpdateAirportPort,
  useUpdateArea,
  useUpdateCurrency,
  useUpdateGeneralSetting,
  useUpdateGoodsType,
  useUpdateNumberSequencePrefix,
  useUpdatePricingRule,
} from '../../hooks/queries/useSettingsApi'
import { useAuth } from '../../app/providers/AuthProvider'
import { UsersAccessSection } from './UsersAccessSection'
import { ApprovalLimitsSection } from './ApprovalLimitsSection'
import { SettingsMasterList } from './SettingsMasterList'
import { cn } from '../../lib/cn'
import { useQuery } from '@tanstack/react-query'
import { listImportJobs } from '../../api/imports'
import { hasSession } from '../../api/client'
import { useOffline } from '../../app/providers/OfflineProvider'

const SECTIONS = [
  'General',
  'Pricing',
  'Areas & Drivers',
  'Goods Types',
  'Expense Categories',
  'Airports / Ports',
  'Currencies',
  'Numbering',
  'Import / Export',
  'Offline & Sync',
  'Users & Access',
  'Approval Limits',
] as const

type Section = (typeof SECTIONS)[number]

function visibleSections(canManageUsers: boolean) {
  return SECTIONS.filter((s) => (s !== 'Users & Access' && s !== 'Approval Limits') || canManageUsers)
}

const SECTION_ICONS: Record<Section, LucideIcon> = {
  General: Building2,
  Pricing: Tags,
  'Areas & Drivers': MapPinned,
  'Goods Types': Boxes,
  'Expense Categories': Tags,
  'Airports / Ports': PlaneTakeoff,
  Currencies: CircleDollarSign,
  Numbering: Hash,
  'Import / Export': ArrowLeftRight,
  'Offline & Sync': RefreshCw,
  'Users & Access': Users,
  'Approval Limits': CircleDollarSign,
}

/** Shared panel header so every settings surface reads as part of one system. */
function PanelHead({
  icon,
  title,
  family = 'system',
}: {
  icon: LucideIcon
  title: string
  family?: AccentFamily
}) {
  return (
    <div className="mb-4 flex items-center gap-3">
      <IconChip icon={icon} family={family} size="lg" motion="none" />
      <h2 className="text-[15px] font-semibold">{title}</h2>
    </div>
  )
}

function Toggle({
  checked,
  onChange,
  label,
}: {
  checked: boolean
  onChange: () => void
  label: string
}) {
  return (
    <label className="flex items-center justify-between gap-4 rounded-[var(--radius-md)] bg-[var(--color-surface-inset)] px-3.5 py-3 text-[13px] font-medium">
      {label}
      <button
        type="button"
        onClick={onChange}
        aria-pressed={checked}
        aria-label={label}
        className={cn(
          'relative h-6 w-11 shrink-0 rounded-[var(--radius-pill)] border',
          'transition-[background-color,border-color,box-shadow] duration-[var(--motion-base)] ease-[var(--ease-hover)]',
          checked
            ? 'border-transparent bg-[var(--color-brand-primary)] shadow-[0_2px_8px_-2px_var(--color-focus-ring)]'
            : 'border-[var(--color-border-strong)] bg-[var(--color-surface-sunken)]',
        )}
      >
        <span
          className={cn(
            'absolute top-1/2 left-0.5 block size-5 -translate-y-1/2 rounded-[var(--radius-pill)] bg-white shadow-sm',
            'transition-transform duration-[var(--motion-base)] ease-[var(--ease-spring)]',
            checked && 'translate-x-5',
          )}
        />
      </button>
    </label>
  )
}

/** Presentation-only mapping of the existing import pipeline states to badge tones. */
const IMPORT_STATUS_VARIANT: Record<ImportJobStatus, StatusBadgeVariant> = {
  UPLOADED: 'neutral',
  VALIDATING: 'info',
  PREVIEW_READY: 'info',
  FAILED_VALIDATION: 'danger',
  IMPORTING: 'info',
  COMPLETED: 'success',
  FAILED: 'danger',
  CANCELLED: 'neutral',
}

export function SettingsPage() {
  const { showToast } = useApp()
  const { can } = useAuth()
  const settingsQuery = useSettingsBundle()
  const updateGeneral = useUpdateGeneralSetting()
  const createArea = useCreateArea()
  const updateArea = useUpdateArea()
  const createGoodsType = useCreateGoodsType()
  const updateGoodsType = useUpdateGoodsType()
  const createExpenseCategory = useCreateExpenseCategory()
  const commissionQuery = useGoodsCommission()
  const transferFeeQuery = useTransferFee()
  const [transferFeeInput, setTransferFeeInput] = useState<string | null>(null)
  const [commissionInput, setCommissionInput] = useState<string | null>(null)
  const updateExpenseCategory = useUpdateExpenseCategory()
  const { data: expenseCategories = [] } = useExpenseCategories()
  const createAirportPort = useCreateAirportPort()
  const updateAirportPort = useUpdateAirportPort()
  const updateCurrency = useUpdateCurrency()
  const updateSequencePrefix = useUpdateNumberSequencePrefix()
  const updatePricingRule = useUpdatePricingRule()

  const [section, setSection] = useState<Section>('General')
  const [newArea, setNewArea] = useState('')
  const [editingAreaId, setEditingAreaId] = useState<string | null>(null)
  const [editingAreaName, setEditingAreaName] = useState('')
  const [prefixEdits, setPrefixEdits] = useState<Record<string, string>>({})

  const bundle = settingsQuery.data
  const general = bundle?.general ?? {}

  const [generalForm, setGeneralForm] = useState({
    companyName: '',
    companyPhone: '',
    companyEmail: '',
    companyAddress: '',
    companyCountry: '',
    turkeyOffice: '',
    lebanonOffice: '',
    defaultCurrency: 'USD',
    timezone: 'Asia/Beirut (GMT+3)',
    manualOverride: true,
  })

  const [pricingForm, setPricingForm] = useState({ airRate: '', seaRate: '' })

  useEffect(() => {
    if (!bundle) return
    setGeneralForm({
      companyName: String(general.companyName ?? 'SHIP ERP'),
      companyPhone: String(general.companyPhone ?? ''),
      companyEmail: String(general.companyEmail ?? ''),
      companyAddress: String(general.companyAddress ?? ''),
      companyCountry: String(general.companyCountry ?? ''),
      turkeyOffice: String(general.turkeyOffice ?? ''),
      lebanonOffice: String(general.lebanonOffice ?? ''),
      defaultCurrency: String(general.defaultCurrency ?? 'USD'),
      timezone: String(general.timezone ?? 'Asia/Beirut (GMT+3)'),
      manualOverride: Boolean(general.manualOverride ?? true),
    })
    const airRule = bundle.pricingRules.find((r) => r.method === 'AIR')
    const seaRule = bundle.pricingRules.find((r) => r.method === 'SEA')
    setPricingForm({
      airRate: airRule?.ratePerKg ?? '4.5',
      seaRate: seaRule?.ratePerKg ?? '1.2',
    })
  }, [bundle, general.companyName, general.defaultCurrency, general.lebanonOffice, general.manualOverride, general.timezone, general.turkeyOffice])

  const areaRows = useMemo(
    () => [...(bundle?.areas ?? [])].sort((a, b) => a.name.localeCompare(b.name)),
    [bundle?.areas],
  )
  const goodsTypeRows = useMemo(
    () => [...(bundle?.goodsTypes ?? [])].sort((a, b) => a.name.localeCompare(b.name)),
    [bundle?.goodsTypes],
  )
  const airportRows = useMemo(
    () => (bundle?.airportsPorts ?? []).filter((a) => a.method === 'AIR').sort((a, b) => a.name.localeCompare(b.name)),
    [bundle?.airportsPorts],
  )
  const portRows = useMemo(
    () => (bundle?.airportsPorts ?? []).filter((a) => a.method === 'SEA').sort((a, b) => a.name.localeCompare(b.name)),
    [bundle?.airportsPorts],
  )

  const saveGeneral = async () => {
    try {
      await Promise.all([
        updateGeneral.mutateAsync({ key: 'companyName', value: generalForm.companyName }),
        updateGeneral.mutateAsync({ key: 'companyPhone', value: generalForm.companyPhone }),
        updateGeneral.mutateAsync({ key: 'companyEmail', value: generalForm.companyEmail }),
        updateGeneral.mutateAsync({ key: 'companyAddress', value: generalForm.companyAddress }),
        updateGeneral.mutateAsync({ key: 'companyCountry', value: generalForm.companyCountry }),
        updateGeneral.mutateAsync({ key: 'turkeyOffice', value: generalForm.turkeyOffice }),
        updateGeneral.mutateAsync({ key: 'lebanonOffice', value: generalForm.lebanonOffice }),
        updateGeneral.mutateAsync({ key: 'defaultCurrency', value: generalForm.defaultCurrency }),
        updateGeneral.mutateAsync({ key: 'timezone', value: generalForm.timezone }),
        updateGeneral.mutateAsync({ key: 'manualOverride', value: generalForm.manualOverride }),
      ])
      showToast('Settings saved.', 'success')
    } catch (error) {
      showToast(apiErrorMessage(error, 'Failed to save settings.'), 'error')
    }
  }

  const savePricing = async () => {
    const airRule = bundle?.pricingRules.find((r) => r.method === 'AIR')
    const seaRule = bundle?.pricingRules.find((r) => r.method === 'SEA')
    try {
      if (airRule) await updatePricingRule.mutateAsync({ id: airRule.id, ratePerKg: pricingForm.airRate })
      if (seaRule) await updatePricingRule.mutateAsync({ id: seaRule.id, ratePerKg: pricingForm.seaRate })
      await updateGeneral.mutateAsync({ key: 'manualOverride', value: generalForm.manualOverride })
      showToast('Pricing rules saved. Applies to new shipments only.', 'success')
    } catch (error) {
      showToast(apiErrorMessage(error, 'Failed to save pricing.'), 'error')
    }
  }

  if (settingsQuery.isLoading) {
    return (
      <div className="p-8">
        <TableSkeleton rows={6} />
      </div>
    )
  }

  if (settingsQuery.isError) {
    return (
      <div className="flex flex-col items-center gap-3 p-16">
        <p className="text-[13px] text-[var(--color-danger)]">
          {apiErrorMessage(settingsQuery.error, 'Unable to load settings.')}
        </p>
        <Button variant="secondary" onClick={() => settingsQuery.refetch()}>
          Retry
        </Button>
      </div>
    )
  }

  const sections = visibleSections(can('users:manage'))
  const tabItems = sections.map((s) => ({ value: s, label: s }))

  const sectionNav = (
    <>
      {sections.map((s) => {
        const active = section === s
        const Icon = SECTION_ICONS[s]
        return (
          <button
            key={s}
            type="button"
            onClick={() => setSection(s)}
            aria-current={active ? 'true' : undefined}
            className={cn(
              'group relative mb-1 flex w-full items-center gap-2.5 rounded-[var(--radius-md)] py-2 pr-3 pl-2.5 text-left text-[12.5px]',
              'transition-[background-color,color,transform,box-shadow] duration-[var(--motion-base)] ease-[var(--ease-hover)]',
              active
                ? 'bg-[var(--accent-system-bg)] font-bold text-[var(--color-text-primary)] shadow-[inset_0_0_0_1px_var(--accent-system-border)]'
                : cn(
                    'font-medium text-[var(--color-text-secondary)]',
                    'hover:translate-x-[2px] hover:bg-[var(--color-surface-muted)] hover:text-[var(--color-text-primary)]',
                    'motion-reduce:hover:translate-x-0',
                  ),
            )}
          >
            <span
              aria-hidden
              className={cn(
                'absolute top-1/2 left-0 w-[3px] -translate-y-1/2 rounded-r-full bg-[var(--accent-system-solid)]',
                'transition-[height,opacity] duration-[var(--motion-base)] ease-[var(--ease-spring)]',
                active ? 'h-5 opacity-100' : 'h-0 opacity-0',
              )}
            />
            <IconChip
              icon={Icon}
              family="system"
              size="sm"
              motion="lift"
              strong={active}
              className="ml-1"
            />
            <span className="min-w-0 truncate">{s}</span>
          </button>
        )
      })}
    </>
  )

  const content = (
    <TabPanel tabKey={section}>
      {section === 'General' && (
        <div className="ui-card ui-card-accent max-w-3xl p-6" style={cardAccentVars('system')}>
          <PanelHead icon={Building2} title="Company Information" />
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            <FormField label="Company Name">
              <input
                value={generalForm.companyName}
                onChange={(e) => setGeneralForm((f) => ({ ...f, companyName: e.target.value }))}
                className={inputClassName}
              />
            </FormField>
            <FormField label="Turkey Office">
              <input
                value={generalForm.turkeyOffice}
                onChange={(e) => setGeneralForm((f) => ({ ...f, turkeyOffice: e.target.value }))}
                className={inputClassName}
              />
            </FormField>
            <FormField label="Lebanon Office">
              <input
                value={generalForm.lebanonOffice}
                onChange={(e) => setGeneralForm((f) => ({ ...f, lebanonOffice: e.target.value }))}
                className={inputClassName}
              />
            </FormField>
          </div>
          <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
            <FormField label="Phone">
              <input
                value={generalForm.companyPhone}
                onChange={(e) => setGeneralForm((f) => ({ ...f, companyPhone: e.target.value }))}
                className={inputClassName}
              />
            </FormField>
            <FormField label="Email">
              <input
                type="email"
                value={generalForm.companyEmail}
                onChange={(e) => setGeneralForm((f) => ({ ...f, companyEmail: e.target.value }))}
                className={inputClassName}
              />
            </FormField>
            <FormField label="Address">
              <input
                value={generalForm.companyAddress}
                onChange={(e) => setGeneralForm((f) => ({ ...f, companyAddress: e.target.value }))}
                className={inputClassName}
              />
            </FormField>
            <FormField label="Country">
              <input
                value={generalForm.companyCountry}
                onChange={(e) => setGeneralForm((f) => ({ ...f, companyCountry: e.target.value }))}
                className={inputClassName}
              />
            </FormField>
          </div>
          <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
            <FormField label="Default Currency">
              <select
                value={generalForm.defaultCurrency}
                onChange={(e) => setGeneralForm((f) => ({ ...f, defaultCurrency: e.target.value }))}
                className={selectClassName}
              >
                {(bundle?.currencies ?? [{ code: 'USD' }, { code: 'LBP' }, { code: 'TRY' }]).map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.code}
                  </option>
                ))}
              </select>
            </FormField>
            <FormField label="Timezone">
              <select
                value={generalForm.timezone}
                onChange={(e) => setGeneralForm((f) => ({ ...f, timezone: e.target.value }))}
                className={selectClassName}
              >
                <option value="Asia/Beirut (GMT+3)">Asia/Beirut (GMT+3)</option>
                <option value="Europe/Istanbul (GMT+3)">Europe/Istanbul (GMT+3)</option>
              </select>
            </FormField>
          </div>
          <Button className="mt-6" onClick={saveGeneral} disabled={updateGeneral.isPending}>
            Save Changes
          </Button>
        </div>
      )}

      {section === 'Pricing' && (
        <div className="ui-card ui-card-accent max-w-md p-6" style={cardAccentVars('finance')}>
          <PanelHead icon={Tags} title="Pricing Defaults" family="finance" />
          <p className="mb-4 text-[12px] text-[var(--color-text-muted)]">
            Rate changes apply to new shipments only; historical charges are not modified.
          </p>
          <FormField label="Air Rate ($ / KG)">
            <input
              value={pricingForm.airRate}
              onChange={(e) => setPricingForm((f) => ({ ...f, airRate: e.target.value }))}
              className={inputClassName}
            />
          </FormField>
          <FormField label="Sea Rate ($ / KG)">
            <input
              value={pricingForm.seaRate}
              onChange={(e) => setPricingForm((f) => ({ ...f, seaRate: e.target.value }))}
              className={inputClassName}
            />
          </FormField>
          <div className="mt-4">
            <Toggle
              label="Allow Changing the Rate by Hand"
              checked={generalForm.manualOverride}
              onChange={() => setGeneralForm((f) => ({ ...f, manualOverride: !f.manualOverride }))}
            />
          </div>
          <Button className="mt-6" onClick={savePricing} disabled={updatePricingRule.isPending}>
            Save Changes
          </Button>
          <div className="mt-8 border-t border-[var(--color-border)] pt-5">
            <h4 className="text-[13px] font-bold text-[var(--color-text-primary)]">Goods Funding Commission</h4>
            <p className="mb-3 mt-1 text-[12px] text-[var(--color-text-muted)]">
              When we pay the merchant for a customer, we charge this percentage on the amount we fund only. It can be 0. Receivings already confirmed keep what was posted.
            </p>
            <FormField label="Standard commission (%)">
              <input
                value={commissionInput ?? String(commissionQuery.data?.percent ?? 1)}
                onChange={(e) => setCommissionInput(e.target.value)}
                inputMode="decimal"
                className={inputClassName}
              />
            </FormField>
            <Button
              className="mt-3"
              variant="secondary"
              disabled={updateGeneral.isPending || commissionInput === null}
              onClick={async () => {
                const n = Number((commissionInput ?? '').replace(',', '.'))
                if (!Number.isFinite(n) || n < 0 || n > 100) {
                  showToast('Enter a percentage from 0 to 100.', 'error')
                  return
                }
                try {
                  await updateGeneral.mutateAsync({ key: 'goodsCommissionPercent', value: n })
                  await commissionQuery.refetch()
                  setCommissionInput(null)
                  showToast('Standard commission saved.', 'success')
                } catch (error) {
                  showToast(apiErrorMessage(error, 'Could not save the commission.'), 'error')
                }
              }}
            >
              Save Commission
            </Button>
          </div>
          <div className="mt-8 border-t border-[var(--color-border)] pt-5">
            <h4 className="text-[13px] font-bold text-[var(--color-text-primary)]">Money Transfer Fee</h4>
            <p className="mb-3 mt-1 text-[12px] text-[var(--color-text-muted)]">
              When the company sends a customer’s money outside, the customer pays this percentage. It is added when goods are confirmed, on the amount we fund, and is its own line on the invoice and the receipt. 0 = no fee. What was already posted does not change.
            </p>
            <FormField label="Standard transfer fee (%)">
              <input
                name="transferFeePercent"
                value={transferFeeInput ?? String(transferFeeQuery.data?.percent ?? 0)}
                onChange={(e) => setTransferFeeInput(e.target.value)}
                inputMode="decimal"
                className={inputClassName}
              />
            </FormField>
            <Button
              className="mt-3"
              variant="secondary"
              disabled={updateGeneral.isPending || transferFeeInput === null}
              onClick={async () => {
                const n = (transferFeeInput ?? '').trim() === '' ? NaN : Number((transferFeeInput ?? '').replace(',', '.'))
                if (!Number.isFinite(n) || n < 0 || n > 100) {
                  showToast('Enter a percentage from 0 to 100.', 'error')
                  return
                }
                try {
                  await updateGeneral.mutateAsync({ key: 'transferFeePercent', value: n })
                  await transferFeeQuery.refetch()
                  setTransferFeeInput(null)
                  showToast('Transfer fee saved.', 'success')
                } catch (error) {
                  showToast(apiErrorMessage(error, 'Could not save the transfer fee.'), 'error')
                }
              }}
            >
              Save Transfer Fee
            </Button>
          </div>
        </div>
      )}

      {section === 'Areas & Drivers' && (
        <div className="ui-card ui-card-accent max-w-2xl p-6" style={cardAccentVars('delivery')}>
          <PanelHead icon={MapPinned} title="Service Areas" family="delivery" />
          <p className="mb-4 text-[12px] text-[var(--color-text-muted)]">
            Deactivate areas to hide them from new assignments; historical customer and delivery records keep their area.
            Areas are not deleted.
          </p>
          <ul className="ui-inset flex flex-col gap-1 p-2">
            {areaRows.length === 0 ? (
              <li className="px-2 py-3 text-[13px] text-[var(--color-text-muted)]">No areas yet.</li>
            ) : (
              areaRows.map((a) => (
                <li
                  key={a.id}
                  className="flex flex-wrap items-center gap-2 border-b border-[var(--color-border)] px-2 py-2 last:border-0"
                >
                  {editingAreaId === a.id ? (
                    <>
                      <input
                        value={editingAreaName}
                        onChange={(e) => setEditingAreaName(e.target.value)}
                        className={cn(inputClassName, 'min-w-[140px] flex-1')}
                        autoFocus
                      />
                      <Button
                        size="sm"
                        disabled={updateArea.isPending || !editingAreaName.trim()}
                        onClick={async () => {
                          try {
                            await updateArea.mutateAsync({ id: a.id, name: editingAreaName.trim() })
                            setEditingAreaId(null)
                            showToast('Area updated.', 'success')
                          } catch (error) {
                            showToast(apiErrorMessage(error, 'Failed to update area.'), 'error')
                          }
                        }}
                      >
                        Save
                      </Button>
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => {
                          setEditingAreaId(null)
                          setEditingAreaName('')
                        }}
                      >
                        Cancel
                      </Button>
                    </>
                  ) : (
                    <>
                      <span className="min-w-0 flex-1 truncate text-[13px] font-medium">{a.name}</span>
                      <StatusBadge label={a.active ? 'Active' : 'Inactive'} variant={a.active ? 'success' : 'neutral'} />
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => {
                          setEditingAreaId(a.id)
                          setEditingAreaName(a.name)
                        }}
                      >
                        Edit
                      </Button>
                      {a.active ? (
                        <Button
                          variant="secondary"
                          size="sm"
                          disabled={updateArea.isPending}
                          onClick={async () => {
                            try {
                              await updateArea.mutateAsync({ id: a.id, active: false })
                              showToast('Area deactivated.', 'success')
                            } catch (error) {
                              showToast(apiErrorMessage(error, 'Failed to deactivate area.'), 'error')
                            }
                          }}
                        >
                          Deactivate
                        </Button>
                      ) : (
                        <Button
                          size="sm"
                          disabled={updateArea.isPending}
                          onClick={async () => {
                            try {
                              await updateArea.mutateAsync({ id: a.id, active: true })
                              showToast('Area activated.', 'success')
                            } catch (error) {
                              showToast(apiErrorMessage(error, 'Failed to activate area.'), 'error')
                            }
                          }}
                        >
                          Activate
                        </Button>
                      )}
                    </>
                  )}
                </li>
              ))
            )}
          </ul>
          <div className="mt-4 flex flex-col gap-2 sm:flex-row">
            <input
              value={newArea}
              onChange={(e) => setNewArea(e.target.value)}
              placeholder="New area…"
              className={inputClassName}
            />
            <Button
              onClick={async () => {
                if (!newArea.trim()) return
                try {
                  await createArea.mutateAsync(newArea.trim())
                  setNewArea('')
                  showToast('Area added.', 'success')
                } catch (error) {
                  showToast(apiErrorMessage(error, 'Failed to add area.'), 'error')
                }
              }}
              disabled={createArea.isPending}
            >
              + Add
            </Button>
          </div>
        </div>
      )}

      {section === 'Goods Types' && (
        <div className="ui-card ui-card-accent max-w-2xl p-6" style={cardAccentVars('ops')}>
          <PanelHead icon={Boxes} title="Goods Classifications" family="ops" />
          <SettingsMasterList
            rows={goodsTypeRows}
            addPlaceholder="New goods type…"
            addPending={createGoodsType.isPending}
            updatePending={updateGoodsType.isPending}
            onAdd={async (name) => {
              await createGoodsType.mutateAsync(name)
              showToast('Goods type added.', 'success')
            }}
            onUpdate={async (id, input) => {
              await updateGoodsType.mutateAsync({ id, ...input })
              showToast('Goods type updated.', 'success')
            }}
          />
        </div>
      )}

      {section === 'Expense Categories' && (
        <div className="ui-card ui-card-accent max-w-2xl p-6" style={cardAccentVars('finance')}>
          <PanelHead icon={Tags} title="Expense Categories" family="finance" />
          <p className="mb-3 text-[13px] text-[var(--color-text-secondary)]">
            Add your own categories or switch one off. Old expenses keep their category, and switched-off categories no longer appear on new expenses.
          </p>
          <SettingsMasterList
            rows={expenseCategories.map((c) => ({ id: c.id, name: c.name, active: c.active, subtitle: c.key ? 'Built in' : undefined }))}
            addPlaceholder="New expense category…"
            addPending={createExpenseCategory.isPending}
            updatePending={updateExpenseCategory.isPending}
            onAdd={async (name) => {
              try {
                await createExpenseCategory.mutateAsync(name)
                showToast('Expense category added.', 'success')
              } catch (error) {
                showToast(apiErrorMessage(error, 'Could not add the category.'), 'error')
              }
            }}
            onUpdate={async (id, input) => {
              try {
                await updateExpenseCategory.mutateAsync({ id, ...input })
                showToast('Expense category updated.', 'success')
              } catch (error) {
                showToast(apiErrorMessage(error, 'Could not update the category.'), 'error')
              }
            }}
          />
        </div>
      )}

      {section === 'Airports / Ports' && (
        <div className="grid max-w-3xl grid-cols-1 gap-4 md:grid-cols-2">
          <div className="ui-card ui-card-accent p-6" style={cardAccentVars('transport')}>
            <PanelHead icon={PlaneTakeoff} title="Airports" family="transport" />
            <SettingsMasterList
              rows={airportRows}
              addPlaceholder="New airport…"
              addPending={createAirportPort.isPending}
              updatePending={updateAirportPort.isPending}
              onAdd={async (name) => {
                await createAirportPort.mutateAsync({ name, method: 'AIR' })
                showToast('Airport added.', 'success')
              }}
              onUpdate={async (id, input) => {
                await updateAirportPort.mutateAsync({ id, ...input })
                showToast('Airport updated.', 'success')
              }}
            />
          </div>
          <div className="ui-card ui-card-accent p-6" style={cardAccentVars('transport')}>
            <PanelHead icon={Ship} title="Ports" family="transport" />
            <SettingsMasterList
              rows={portRows}
              addPlaceholder="New port…"
              addPending={createAirportPort.isPending}
              updatePending={updateAirportPort.isPending}
              onAdd={async (name) => {
                await createAirportPort.mutateAsync({ name, method: 'SEA' })
                showToast('Port added.', 'success')
              }}
              onUpdate={async (id, input) => {
                await updateAirportPort.mutateAsync({ id, ...input })
                showToast('Port updated.', 'success')
              }}
            />
          </div>
        </div>
      )}

      {section === 'Currencies' && (
        <div className="ui-card ui-card-accent max-w-lg p-6" style={cardAccentVars('finance')}>
          <PanelHead icon={CircleDollarSign} title="Supported Currencies" family="finance" />
          <ul className="ui-inset flex flex-col gap-2 p-2 text-[13px]">
            {(bundle?.currencies ?? []).map((c) => (
              <li key={c.id} className="flex flex-wrap items-center gap-2 border-b border-[var(--color-border)] px-2 py-2 last:border-0">
                <span className="currency-chip">{c.code}</span>
                <input
                  className={cn(inputClassName, 'min-w-[120px] flex-1')}
                  defaultValue={c.name}
                  onBlur={async (e) => {
                    if (e.target.value === c.name) return
                    try {
                      await updateCurrency.mutateAsync({ id: c.id, name: e.target.value })
                      showToast('Currency updated.', 'success')
                    } catch (error) {
                      showToast(apiErrorMessage(error, 'Failed to update currency.'), 'error')
                    }
                  }}
                />
                <StatusBadge label={c.active ? 'Active' : 'Inactive'} variant={c.active ? 'success' : 'neutral'} />
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={async () => {
                    try {
                      await updateCurrency.mutateAsync({ id: c.id, active: !c.active })
                      showToast(c.active ? 'Currency deactivated.' : 'Currency activated.', 'success')
                    } catch (error) {
                      showToast(apiErrorMessage(error, 'Cannot change currency — may be used in payment history.'), 'error')
                    }
                  }}
                >
                  {c.active ? 'Deactivate' : 'Activate'}
                </Button>
              </li>
            ))}
          </ul>
          <p className="mt-4 text-[12px] text-[var(--color-text-muted)]">
            Currency codes are fixed for historical ledger integrity. Balances are never converted between currencies.
          </p>
        </div>
      )}

      {section === 'Numbering' && (
        <div className="ui-card ui-card-accent max-w-2xl p-6" style={cardAccentVars('system')}>
          <PanelHead icon={Hash} title="Document Numbering" />
          <p className="mb-4 text-[12px] text-[var(--color-text-muted)]">
            Edit prefixes for future documents only. Existing numbers never change. Sequence counters remain server-controlled.
          </p>
          <div className="flex flex-col gap-3">
            {(bundle?.numberSequences ?? []).map((seq) => {
              const next = seq.lastValue + 1
              const draft = prefixEdits[seq.id] ?? seq.prefix
              const preview = `${draft}${String(next).padStart(seq.padLength, '0')}`
              return (
                <div key={seq.id} className="ui-inset rounded-[var(--radius-md)] p-3">
                  <p className="text-[12px] font-bold uppercase tracking-wide text-[var(--color-text-muted)]">{seq.entityKey}</p>
                  <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-[1fr_auto_auto] sm:items-end">
                    <FormField label="Prefix">
                      <input
                        className={inputClassName}
                        value={draft}
                        onChange={(e) => setPrefixEdits((p) => ({ ...p, [seq.id]: e.target.value }))}
                      />
                    </FormField>
                    <FormField label="Next #">
                      <input className={inputClassName} readOnly value={String(next)} />
                    </FormField>
                    <Button
                      size="sm"
                      disabled={updateSequencePrefix.isPending || draft === seq.prefix}
                      onClick={async () => {
                        try {
                          await updateSequencePrefix.mutateAsync({ id: seq.id, prefix: draft })
                          setPrefixEdits((p) => {
                            const nextEdits = { ...p }
                            delete nextEdits[seq.id]
                            return nextEdits
                          })
                          showToast('Prefix updated for future documents.', 'success')
                        } catch (error) {
                          showToast(apiErrorMessage(error, 'Invalid prefix.'), 'error')
                        }
                      }}
                    >
                      Save prefix
                    </Button>
                  </div>
                  <p className="mt-2 text-[11px] text-[var(--color-text-muted)]">Preview next: {preview}</p>
                </div>
              )
            })}
          </div>
        </div>
      )}

      {section === 'Import / Export' && <ImportExportSection />}

      {section === 'Offline & Sync' && <OfflineSyncSettings />}

      {section === 'Approval Limits' && (can('security:manage') ? <ApprovalLimitsSection /> : (
        <p className="text-[13px] text-[var(--color-danger)]">Only the Admin can change approval limits.</p>
      ))}

      {section === 'Users & Access' && (can('users:manage') ? <UsersAccessSection /> : (
        <p className="text-[13px] text-[var(--color-danger)]">You do not have permission to manage users.</p>
      ))}
    </TabPanel>
  )

  return (
    <div className="flex min-h-[calc(100vh-var(--header-height))] min-w-0 w-full max-w-full flex-col lg:flex-row">
      <nav className="ui-card sticky top-[150px] my-[var(--page-padding)] ml-[var(--page-padding)] hidden h-fit w-[248px] shrink-0 self-start p-3 lg:block">
        <p className="section-eyebrow mb-3 px-1" style={{ '--section-accent': 'var(--accent-system-solid)' } as React.CSSProperties}>
          Settings
        </p>
        {sectionNav}
      </nav>

      <div className="flex min-w-0 flex-1 flex-col">
        <div className="border-b border-[var(--color-border)] bg-[var(--color-surface)] px-4 pt-3 lg:hidden">
          <Tabs items={tabItems} value={section} onChange={(v) => setSection(v as Section)} />
        </div>
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 lg:p-8">{content}</div>
      </div>
    </div>
  )
}

function ImportExportSection() {
  const navigate = useNavigate()
  const jobsQuery = useQuery({
    queryKey: ['import-jobs'],
    queryFn: listImportJobs,
    enabled: hasSession(),
  })

  return (
    <div className="ui-card ui-card-accent max-w-3xl p-6" style={cardAccentVars('system')}>
      <PanelHead icon={ArrowLeftRight} title="Import / Export" />
      <p className="mb-4 text-[13px] text-[var(--color-text-muted)]">
        Use the Import Center for customers, merchants, receivings, shipments, and loads. Exports remain on operational
        list pages (filters apply). Opening-balance imports stay finance-only.
      </p>
      <Button className="mb-4" onClick={() => navigate('/import-center')}>
        Open Import Center
      </Button>
      <p className="mb-4 text-[12px] text-[var(--color-text-muted)]">
        Before real migration: see <code className="text-[11px]">docs/POSTGRES_BACKUP_RESTORE.md</code>.
      </p>
      <p className="section-eyebrow mb-2">Recent import jobs</p>
      {jobsQuery.isLoading && <TableSkeleton rows={3} />}
      {jobsQuery.isError && (
        <p className="text-[13px] text-[var(--color-danger-text)]">{apiErrorMessage(jobsQuery.error)}</p>
      )}
      {jobsQuery.data && jobsQuery.data.length === 0 && (
        <EmptyState
          icon={FileSpreadsheet}
          accent="system"
          title="No imports yet"
          message="Customer and merchant imports appear here once a workbook has been processed."
        />
      )}
      {jobsQuery.data && jobsQuery.data.length > 0 && (
        <DataTable>
          <table className="ui-table">
            <thead>
              <tr>
                <th>File</th>
                <th>Type</th>
                <th>Status</th>
                <th className="col-numeric">Rows</th>
                <th>Date</th>
              </tr>
            </thead>
            <tbody>
              {jobsQuery.data.map((job) => (
                <tr key={job.id}>
                  <td className="font-semibold text-[var(--color-text-primary)]">{job.fileName}</td>
                  <td>{job.entityType}</td>
                  <td>
                    <StatusBadge
                      label={job.status.replace(/_/g, ' ')}
                      variant={IMPORT_STATUS_VARIANT[job.status]}
                    />
                  </td>
                  <td className="col-numeric tabular-nums">
                    +{job.insertedRows} / {job.totalRows}
                    <span className="block text-[11px] text-[var(--color-text-muted)]">
                      {job.invalidRows} invalid
                    </span>
                  </td>
                  <td>{formatDateTime(job.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </DataTable>
      )}
      <div className="mt-4">
        <Button variant="secondary" onClick={() => navigate('/customers')}>
          Import customers
        </Button>
      </div>
    </div>
  )
}

function OfflineSyncSettings() {
  const { offlineMode, setOfflineMode } = useSettings()
  const { pendingCount, browserOnline, apiReachable, triggerSync } = useOffline()
  const { showToast } = useApp()

  return (
    <div className="ui-card ui-card-accent max-w-lg p-6" style={cardAccentVars('system')}>
      <PanelHead icon={RefreshCw} title="Offline & Sync" />
      <p className="mb-4 text-[13px] text-[var(--color-text-muted)]">
        When enabled, selected operations (e.g. new customers) can be queued while the API is unreachable. Financial
        actions always require a live server connection. Cached lists may be shown for continuity — balances are not
        authoritative offline.
      </p>
      <div className="mb-4">
        <Toggle
          label="Allow offline queue & cache"
          checked={offlineMode}
          onChange={() => {
            setOfflineMode(!offlineMode)
            showToast(offlineMode ? 'Offline queue disabled.' : 'Offline queue enabled.', 'info')
          }}
        />
      </div>
      <dl className="ui-inset grid grid-cols-3 gap-2 p-3 text-center">
        <div>
          <dt className="metric-label">Network</dt>
          <dd className="mt-1 text-[12.5px] font-semibold">{browserOnline ? 'Online' : 'Offline'}</dd>
        </div>
        <div>
          <dt className="metric-label">API</dt>
          <dd className="mt-1 text-[12.5px] font-semibold">{apiReachable ? 'Reachable' : 'Unreachable'}</dd>
        </div>
        <div>
          <dt className="metric-label">Pending sync</dt>
          <dd className="mt-1 text-[12.5px] font-semibold tabular-nums">{pendingCount}</dd>
        </div>
      </dl>
      <div className="mt-4">
        <Button variant="secondary" onClick={() => void triggerSync()}>
          Sync now
        </Button>
      </div>
      <p className="mt-4 text-[12px] text-[var(--color-text-muted)]">See docs/OFFLINE_PWA.md for full behavior.</p>
    </div>
  )
}
