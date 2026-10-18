import type { ReactNode } from 'react'
import { Button } from './Button'

interface ModalFooterProps {
  onCancel: () => void
  onConfirm?: () => void
  cancelLabel?: string
  confirmLabel?: string
  confirmVariant?: 'primary' | 'danger'
  confirmType?: 'button' | 'submit'
  confirmForm?: string
  loading?: boolean
  children?: ReactNode
}

export function ModalFooter({
  onCancel,
  onConfirm,
  cancelLabel = 'Cancel',
  confirmLabel = 'Save',
  confirmVariant = 'primary',
  confirmType = 'button',
  confirmForm,
  loading = false,
  children,
}: ModalFooterProps) {
  return (
    <>
      <Button variant="secondary" onClick={onCancel}>
        {cancelLabel}
      </Button>
      {children}
      {(onConfirm || confirmForm) && (
        <Button
          variant={confirmVariant === 'danger' ? 'danger' : 'primary'}
          type={confirmType}
          form={confirmForm}
          loading={loading}
          onClick={onConfirm}
        >
          {confirmLabel}
        </Button>
      )}
    </>
  )
}
