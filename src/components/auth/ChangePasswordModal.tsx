import { useApp } from '../../app/providers/AppProvider'
import { Modal } from '../ui/Modal'
import { ChangePasswordForm } from './ChangePasswordForm'

export function ChangePasswordModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { showToast } = useApp()
  return (
    <Modal open={open} onClose={onClose} title="Change my password" description="Other places where you are signed in will be signed out.">
      <ChangePasswordForm
        onCancel={onClose}
        onDone={() => {
          showToast('Your password was changed.', 'success')
          onClose()
        }}
      />
    </Modal>
  )
}
