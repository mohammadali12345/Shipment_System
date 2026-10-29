import { useMemo, useState } from 'react'
import { CashboxSelect } from '../../components/finance/CashboxSelect'
import { apiErrorMessage } from '../../api/client'
import type { CreateExpenseInput } from '../../api/expenses'
import { useApp } from '../../app/providers/AppProvider'
import { useAuth } from '../../app/providers/AuthProvider'
import { FormField, inputClassName, textareaClassName } from '../../components/ui/FormField'
import { RightDrawer, DrawerFooterActions } from '../../components/ui/RightDrawer'
import { useCreateExpense } from '../../hooks/queries/useExpenses'
import { RemotePicker } from '../../components/forms/RemotePicker'
import { BusinessDateInput } from '../../components/forms/BusinessDateInput'
import { dateError } from '../../lib/inputRules'
import { useAllDrivers, useAllEmployees, useLoadSearch, useMerchantPicker } from '../../hooks/queries/usePickerOptions'
import { useCurrencies, useExpenseCategories } from '../../hooks/queries/useMasterData'
import { readSubmitForm, resetFormIfMounted } from '../../lib/formSubmit'
import { moneyInputError, parseMoneyInput } from '../../lib/moneyInput'
import { toBusinessDateIsoPayload, todayIsoDateLocal } from '../../lib/businessDates'

interface RecordExpenseDrawerProps {
  open: boolean
  onClose: () => void
  onSaved?: () => void
}

export function RecordExpenseDrawer({ open, onClose, onSaved }: RecordExpenseDrawerProps) {
  const { showToast } = useApp()
  const createExpense = useCreateExpense()

  const { data: currencies = [] } = useCurrencies()
  // Loads and merchants can grow without limit, so they are looked up by typing; drivers and employees are short lists loaded in full.
  // Only the lists this person is allowed to read are asked for (and shown).
  const { can } = useAuth()
  const canPickLoad = can('loads:read')
  const canPickMerchant = can('merchants:read')
  const canPickDriver = can('drivers:read')
  const canPickEmployee = can('finance:read')
  const { data: drivers = [] } = useAllDrivers({ status: 'ACTIVE' }, { enabled: canPickDriver })
  const { data: employees = [] } = useAllEmployees({}, { enabled: canPickEmployee })
  const [loadId, setLoadId] = useState('')
  const [merchantId, setMerchantId] = useState('')
  const [currencyId, setCurrencyId] = useState('')
  const [expenseDate, setExpenseDate] = useState(todayIsoDateLocal())

  const { data: categoryRows = [] } = useExpenseCategories()
  const activeCategories = categoryRows.filter((c) => c.active)
  const [pickedCategoryId, setPickedCategoryId] = useState('')
  const categoryId =
    pickedCategoryId || (activeCategories.find((c) => c.key === 'MISCELLANEOUS') ?? activeCategories[0])?.id || ''
  const [paidFromCash, setPaidFromCash] = useState(false)
  const [cashboxId, setCashboxId] = useState('')
  const [amountError, setAmountError] = useState<string | null>(null)
  const [expenseType, setExpenseType] = useState<'FIXED' | 'VARIABLE'>('VARIABLE')
  const [isRecurring, setIsRecurring] = useState(false)


  const defaultCurrencyId = useMemo(
    () => currencies.find((c) => c.code === 'USD')?.id ?? currencies[0]?.id ?? '',
    [currencies],
  )
  // The cashbox must be in the currency of the expense, so follow the currency picked on the form.
  const chosenCurrencyId = currencyId || defaultCurrencyId
  const pending = createExpense.isPending
  const showDriverSelect = activeCategories.find((c) => c.id === categoryId)?.key === 'DRIVER_COST'

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    const { form, fd } = readSubmitForm(e)

    const currencyId = String(fd.get('currencyId') ?? '')
    if (!currencyId) {
      showToast('Please select a currency.', 'error')
      return
    }

    const amountRaw = String(fd.get('amount') ?? '')
    const amountErr = moneyInputError(amountRaw)
    if (amountErr) {
      setAmountError(amountErr)
      return
    }
    const amount = parseMoneyInput(amountRaw)!
    setAmountError(null)

    const expenseDateRaw = expenseDate
    const dateProblem = dateError(expenseDateRaw, todayIsoDateLocal(), 1, 'The expense date')
    if (dateProblem) {
      showToast(dateProblem, 'error')
      return
    }

    const loadVal = loadId
    const merchantVal = merchantId
    const driverVal = String(fd.get('driverId') ?? '')
    const employeeVal = String(fd.get('employeeId') ?? '')

    if (showDriverSelect && canPickDriver && !driverVal) {
      showToast('Select a driver for driver cost expenses.', 'error')
      return
    }

    const cashboxAccountId = String(fd.get('cashboxAccountId') ?? cashboxId)
    if (paidFromCash && !cashboxAccountId) {
      showToast('Choose the cashbox the money was paid from.', 'error')
      return
    }

    const recurrenceDayRaw = String(fd.get('recurrenceDay') ?? '').trim()
    const input: CreateExpenseInput = {
      categoryId,
      amount,
      currencyId,
      expenseDate: toBusinessDateIsoPayload(expenseDateRaw),
      description: String(fd.get('description') ?? '').trim(),
      loadId: loadVal || undefined,
      merchantId: merchantVal || undefined,
      driverId: driverVal || undefined,
      employeeId: employeeVal || undefined,
      reference: String(fd.get('reference') ?? '').trim() || undefined,
      notes: String(fd.get('notes') ?? '').trim() || undefined,
      cashboxAccountId: paidFromCash ? cashboxAccountId : undefined,
      expenseType,
      isRecurring,
      recurrenceDay: isRecurring && recurrenceDayRaw ? parseInt(recurrenceDayRaw, 10) : undefined,
    }


    try {
      const expense = await createExpense.mutateAsync(input)
      resetFormIfMounted(form)
      setPickedCategoryId('')
      setPaidFromCash(false)
      setCashboxId('')
      setLoadId('')
      setMerchantId('')
      setCurrencyId('')
      setExpenseDate(todayIsoDateLocal())
      setAmountError(null)
      setExpenseType('VARIABLE')
      setIsRecurring(false)
      showToast(`Expense ${expense.expenseNumber} recorded.`, 'success')
      onSaved?.()
      onClose()
    } catch (error) {
      showToast(apiErrorMessage(error, 'Failed to record expense.'), 'error')
    }
  }

  return (
    <RightDrawer
      open={open}
      onClose={onClose}
      title="Record Expense"
      subtitle="Add a load-related or operating expense."
      footer={
        <DrawerFooterActions
          onCancel={onClose}
          submitFormId="record-expense-drawer-form"
          submitLabel="Record Expense"
          pending={pending}
        />
      }
    >
      <form id="record-expense-drawer-form" onSubmit={handleSubmit} className="flex flex-col gap-4">
        <FormField label="Category" required>
          <select
            name="categoryId"
            className={inputClassName}
            required
            value={categoryId}
            onChange={(e) => setPickedCategoryId(e.target.value)}
          >
            {activeCategories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </FormField>
        <FormField label="Currency" required>
          <select name="currencyId" className={inputClassName} required value={chosenCurrencyId} onChange={(e) => { setCurrencyId(e.target.value); setCashboxId('') }}>
            <option value="" disabled>
              Select currency…
            </option>
            {currencies.map((c) => (
              <option key={c.id} value={c.id}>
                {c.code} — {c.name}
              </option>
            ))}
          </select>
        </FormField>
        <FormField label="Amount" required error={amountError ?? undefined}>
          <input
            name="amount"
            type="text"
            inputMode="decimal"
            className={inputClassName}
            placeholder="e.g. 200 or 50.50"
            required
            onChange={() => setAmountError(null)}
          />
        </FormField>
        {canPickLoad ? (
          <RemotePicker
            label="Linked Load (optional)"
            value={loadId}
            onChange={setLoadId}
            useOptions={useLoadSearch}
            clearLabel="General operating expense"
          />
        ) : null}
        {canPickMerchant ? (
          <RemotePicker
            label="Merchant (optional)"
            value={merchantId}
            onChange={setMerchantId}
            useOptions={useMerchantPicker}
            clearLabel="None"
          />
        ) : null}
        {canPickDriver ? (
        <FormField label={showDriverSelect ? 'Driver' : 'Driver (optional)'} required={showDriverSelect}>
          <select name="driverId" className={inputClassName} required={showDriverSelect} defaultValue="">
            {showDriverSelect ? (
              <option value="" disabled>
                Select driver…
              </option>
            ) : (
              <option value="">None</option>
            )}
            {drivers.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name} ({d.code})
              </option>
            ))}
          </select>
        </FormField>
        ) : null}
        {canPickEmployee ? (
        <FormField label="Employee (optional)">
          <select name="employeeId" className={inputClassName} defaultValue="">
            <option value="">None</option>
            {employees.map((emp) => (
              <option key={emp.id} value={emp.id}>
                {emp.name} ({emp.code})
              </option>
            ))}
          </select>
        </FormField>
        ) : null}
        <FormField label="Expense type">
          <select name="expenseType" className={inputClassName} value={expenseType} onChange={(e) => setExpenseType(e.target.value as 'FIXED' | 'VARIABLE')}>
            <option value="VARIABLE">Variable (one-time or irregular)</option>
            <option value="FIXED">Fixed (recurring: rent, salaries, etc.)</option>
          </select>
        </FormField>
        {expenseType === 'FIXED' && (
          <>
            <label className="flex items-center gap-2 text-[13px] font-medium">
              <input type="checkbox" checked={isRecurring} onChange={(e) => setIsRecurring(e.target.checked)} />
              Mark as recurring each month
            </label>
            {isRecurring && (
              <FormField label="Day of month (1–31)" hint="Day this expense recurs each month.">
                <input name="recurrenceDay" type="number" min={1} max={31} className={inputClassName} placeholder="e.g. 1" />
              </FormField>
            )}
          </>
        )}
        <label className="flex items-center gap-2 text-[13px] font-medium">
          <input type="checkbox" checked={paidFromCash} onChange={(e) => setPaidFromCash(e.target.checked)} />
          Paid from cashbox (creates cash-out ledger movement)
        </label>
        {paidFromCash && (
          <CashboxSelect currencyId={chosenCurrencyId} value={cashboxId} onChange={setCashboxId} required />
        )}
        <FormField label="Description" hint="Optional">
          <input name="description" className={inputClassName} placeholder="e.g. Office rent" maxLength={500} />
        </FormField>
        <BusinessDateInput label="Expense date" required valueIso={expenseDate} hint="DD/MM/YYYY. Not in the future." onChangeIso={setExpenseDate} />
        <FormField label="Reference">
          <input name="reference" className={inputClassName} placeholder="Invoice or receipt #" maxLength={100} />
        </FormField>
        <FormField label="Notes">
          <textarea name="notes" className={textareaClassName} rows={3} placeholder="Optional details…" maxLength={500} />
        </FormField>
      </form>
    </RightDrawer>
  )
}
