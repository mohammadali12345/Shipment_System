import { DrawerFooterActions, RightDrawer } from '../../components/ui/RightDrawer'
import { FormField, inputClassName } from '../../components/ui/FormField'
import { readSubmitForm } from '../../lib/formSubmit'
import { useApp } from '../../app/providers/AppProvider'
import { firstError, nameError, phoneError } from '../../lib/inputRules'

interface AddEmployeeDrawerProps {
  open: boolean
  onClose: () => void
  submitting?: boolean
  onSubmit: (data: { name: string; phone: string; roleTitle: string; department: string }) => void | Promise<void>
}

export function AddEmployeeDrawer({ open, onClose, onSubmit, submitting }: AddEmployeeDrawerProps) {
  const { showToast } = useApp()
  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    const { fd } = readSubmitForm(e)
    const problem = firstError(nameError(String(fd.get('name') ?? ''), 'The name'), phoneError(String(fd.get('phone') ?? '')), nameError(String(fd.get('role') ?? ''), 'The role', 80))
    if (problem) {
      showToast(problem, 'error')
      return
    }
    try {
      await onSubmit({
        name: String(fd.get('name') ?? '').trim(),
        phone: String(fd.get('phone') ?? '').trim(),
        roleTitle: String(fd.get('role') ?? '').trim(),
        department: String(fd.get('department') ?? '').trim(),
      })
    } catch {
      /* parent handles errors */
    }
  }

  return (
    <RightDrawer open={open} onClose={onClose} title="Add Employee" subtitle="Register a new employee record."
      footer={
        <DrawerFooterActions
          onCancel={onClose}
          submitFormId="add-employee-form"
          submitLabel="Add Employee"
          pending={submitting}
        />
      }
    >
      <form id="add-employee-form" onSubmit={handleSubmit} className="flex flex-col gap-4">
        <FormField label="Full Name" required><input name="name" className={inputClassName} required /></FormField>
        <FormField label="Phone" required><input name="phone" className={inputClassName} required /></FormField>
        <FormField label="Role" required><input name="role" className={inputClassName} placeholder="e.g. Warehouse Staff" required /></FormField>
        <FormField label="Department" required>
          <select name="department" className={inputClassName} defaultValue="Operations">
            <option value="Operations">Operations</option>
            <option value="Finance">Finance</option>
            <option value="Admin">Admin</option>
            <option value="Delivery">Delivery</option>
          </select>
        </FormField>
      </form>
    </RightDrawer>
  )
}
