import { FormField, inputClassName } from '../../components/ui/FormField'
import { RightDrawer, DrawerFooterActions } from '../../components/ui/RightDrawer'
import { useAreas } from '../../hooks/queries/useMasterData'
import { readSubmitForm } from '../../lib/formSubmit'
import { useApp } from '../../app/providers/AppProvider'
import { firstError, nameError, phoneError } from '../../lib/inputRules'

interface AddDriverDrawerProps {
  open: boolean
  onClose: () => void
  submitting?: boolean
  onSubmit: (data: {
    name: string
    phone: string
    areaIds: string[]
    defaultDeliveryEarning?: string
  }) => void | Promise<void>
}

export function AddDriverDrawer({ open, onClose, onSubmit, submitting }: AddDriverDrawerProps) {
  const { showToast } = useApp()
  const { data: areas = [] } = useAreas()
  const defaultAreaId = areas[0]?.id

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    const { fd } = readSubmitForm(e)
    const areaIds = fd.getAll('areaIds').map(String)
    const problem = firstError(nameError(String(fd.get('name') ?? ''), 'The name'), phoneError(String(fd.get('phone') ?? '')))
    if (problem) {
      showToast(problem, 'error')
      return
    }
    try {
      const earning = String(fd.get('defaultDeliveryEarning') ?? '').trim()
      await onSubmit({
        name: String(fd.get('name') ?? '').trim(),
        phone: String(fd.get('phone') ?? '').trim(),
        areaIds: areaIds.length ? areaIds : defaultAreaId ? [defaultAreaId] : [],
        defaultDeliveryEarning: earning || undefined,
      })
    } catch {
      /* parent shows toast; keep form data */
    }
  }

  return (
    <RightDrawer
      open={open}
      onClose={onClose}
      title="Add Driver"
      subtitle="Register a new delivery driver."
      footer={
        <DrawerFooterActions
          onCancel={onClose}
          submitFormId="add-driver-form"
          submitLabel="Add Driver"
          pendingLabel="Adding…"
          pending={submitting}
        />
      }
    >
      <form id="add-driver-form" onSubmit={handleSubmit} className="flex flex-col gap-4">
        <FormField label="Full Name" required>
          <input name="name" className={inputClassName} required disabled={submitting} maxLength={120} />
        </FormField>
        <FormField label="Phone" required>
          <input name="phone" className={inputClassName} required disabled={submitting} inputMode="tel" maxLength={30} />
        </FormField>
        <FormField
          label="Default delivery earning"
          hint="Company cost owed to the driver per delivered shipment. Not customer cash collected."
        >
          <input
            name="defaultDeliveryEarning"
            type="number"
            min="0"
            step="0.01"
            className={inputClassName}
            placeholder="0.00"
            disabled={submitting}
          />
        </FormField>
        <FormField label="Areas Covered" required>
          <div className="flex flex-col gap-2">
            {areas.map((area) => (
              <label key={area.id} className="flex items-center gap-2 text-[13px]">
                <input
                  type="checkbox"
                  name="areaIds"
                  value={area.id}
                  defaultChecked={area.id === defaultAreaId}
                  disabled={submitting}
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
