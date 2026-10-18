import { ImportEntityModal } from '../../components/import/ImportEntityModal'

interface ImportCustomersModalProps {
  open: boolean
  onClose: () => void
  onSuccess?: () => void
}

export function ImportCustomersModal({ open, onClose, onSuccess }: ImportCustomersModalProps) {
  return <ImportEntityModal open={open} onClose={onClose} entityType="CUSTOMERS" onSuccess={onSuccess} />
}
