import { useEffect, useState } from 'react'
import type { ApiDriverDetail, ApiDriverListItem } from '../../api/types'
import { FormField, inputClassName } from '../../components/ui/FormField'
import { RightDrawer, DrawerFooterActions } from '../../components/ui/RightDrawer'
import { useAreas } from '../../hooks/queries/useMasterData'
import { useApp } from '../../app/providers/AppProvider'
import { firstError, nameError, phoneError } from '../../lib/inputRules'

interface EditDriverDrawerProps {
  open: boolean
  onClose: () => void
  driver: ApiDriverListItem | ApiDriverDetail | null
  submitting?: boolean
  onSubmit: (data: {
    name: string
    phone: string
    areaIds: string[]
    defaultDeliveryEarning?: string | null
  }) => Promise<void>
}

export function EditDriverDrawer({ open, onClose, driver, submitting, onSubmit }: EditDriverDrawerProps) {
  const { showToast } = useApp()
  const { data: areas = [] } = useAreas()
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [areaIds, setAreaIds] = useState<string[]>([])
  const [defaultDeliveryEarning, setDefaultDeliveryEarning] = useState('')

  useEffect(() => {
    if (!open || !driver) return
    setName(driver.name)
    setPhone(driver.phone)
    setAreaIds(driver.areas?.map((a) => a.area.id) ?? [])
    setDefaultDeliveryEarning(driver.defaultDeliveryEarning ?? '')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, driver?.id]) // only on open or a different record: a background refresh must not wipe typing

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    if (!driver) return
    if (!areaIds.length) return
    const problem = firstError(nameError(name, 'The name'), phoneError(phone))
    if (problem) {
      showToast(problem, 'error')
      return
    }
    try {
      await onSubmit({
        name: name.trim(),
        phone: phone.trim(),
        areaIds,
        defaultDeliveryEarning: defaultDeliveryEarning.trim() === '' ? null : defaultDeliveryEarning.trim(),
      })
    } catch {
      /* parent shows toast */
    }
  }

  return (
    <RightDrawer
      open={open}
      onClose={onClose}
      title="Edit Driver"
      subtitle={driver ? `${driver.code} · ${driver.name}` : undefined}
      footer={
        <DrawerFooterActions
          onCancel={onClose}
          submitFormId="edit-driver-form"
          submitLabel="Save"
          pendingLabel="Saving…"
          pending={submitting}
        />
      }
    >
      <form id="edit-driver-form" onSubmit={handleSubmit} className="flex flex-col gap-4">
        <FormField label="Full Name" required>
          <input
            className={inputClassName}
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
            disabled={submitting}
          />
        </FormField>
        <FormField label="Phone" required>
          <input
            className={inputClassName}
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            required
            disabled={submitting}
          />
        </FormField>
        <FormField
          label="Default delivery earning"
          hint="Amount the company owes this driver per delivered shipment. Separate from cash collected from customers."
        >
          <input
            type="number"
            min="0"
            step="0.01"
            className={inputClassName}
            value={defaultDeliveryEarning}
            onChange={(e) => setDefaultDeliveryEarning(e.target.value)}
            disabled={submitting}
            placeholder="0.00"
          />
        </FormField>
        <FormField label="Areas Covered" required>
          <div className="flex flex-col gap-2">
            {areas.map((area) => (
              <label key={area.id} className="flex items-center gap-2 text-[13px]">
                <input
                  type="checkbox"
                  checked={areaIds.includes(area.id)}
                  disabled={submitting}
                  onChange={() => {
                    setAreaIds((current) =>
                      current.includes(area.id)
                        ? current.filter((id) => id !== area.id)
                        : [...current, area.id],
                    )
                  }}
                />
                {area.name}
              </label>
            ))}
          </div>
        </FormField>
      </form>
    </RightDrawer>
  )
}
