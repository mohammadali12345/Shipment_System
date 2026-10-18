import { useCallback, useRef, useState } from 'react'
import { Upload } from 'lucide-react'
import { Modal } from '../ui/Modal'
import { useApp } from '../../app/providers/AppProvider'
import { apiErrorMessage } from '../../api/client'
import {
  commitImportJob,
  exportImportIssues,
  fetchImportMapping,
  uploadImportFile,
  validateImportJob,
} from '../../api/imports'
import type { ImportJob } from '../../types/import'

export type ImportEntityTypeKey = 'CUSTOMERS' | 'MERCHANTS' | 'RECEIVINGS' | 'SHIPMENTS' | 'LOADS'

const ENTITY_LABELS: Record<
  ImportEntityTypeKey,
  { title: string; hint: string; successNoun: string }
> = {
  CUSTOMERS: {
    title: 'Import Customers',
    hint: 'Required after mapping: Name, Phone. Optional: code, area, notes, status.',
    successNoun: 'customer',
  },
  MERCHANTS: {
    title: 'Import Merchants',
    hint: 'Map merchant name, phone, type, and optional opening references.',
    successNoun: 'merchant',
  },
  RECEIVINGS: {
    title: 'Import Goods Received',
    hint: 'Historical receivings: preserve dates and external document numbers where mapped.',
    successNoun: 'receiving',
  },
  SHIPMENTS: {
    title: 'Import Shipments',
    hint: 'Historical shipments: customer codes, weights, charges, and document numbers.',
    successNoun: 'shipment',
  },
  LOADS: {
    title: 'Import Loads',
    hint: 'Load manifests with method, dates, and linked shipment references.',
    successNoun: 'load',
  },
}

interface ImportEntityModalProps {
  open: boolean
  onClose: () => void
  entityType: ImportEntityTypeKey
  onSuccess?: () => void
}

type Step = 'upload' | 'mapping' | 'preview' | 'result'

export function ImportEntityModal({ open, onClose, entityType, onSuccess }: ImportEntityModalProps) {
  const meta = ENTITY_LABELS[entityType]
  const { showToast } = useApp()
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [step, setStep] = useState<Step>('upload')
  const [busy, setBusy] = useState(false)
  const [job, setJob] = useState<ImportJob | null>(null)
  const [columnMapping, setColumnMapping] = useState<Record<string, string>>({})
  const [fieldDefs, setFieldDefs] = useState<Array<{ key: string; label: string; required: boolean }>>([])
  const [detectedColumns, setDetectedColumns] = useState<Array<{ sourceHeader: string; sampleValues: string[] }>>([])

  const reset = useCallback(() => {
    setStep('upload')
    setJob(null)
    setColumnMapping({})
    setFieldDefs([])
    setDetectedColumns([])
  }, [])

  const handleClose = () => {
    reset()
    onClose()
  }

  const handleFile = async (file: File) => {
    setBusy(true)
    try {
      const uploaded = await uploadImportFile(entityType, file)
      setJob(uploaded)
      const mapping = await fetchImportMapping(uploaded.id)
      setColumnMapping(mapping.columnMapping)
      setFieldDefs(mapping.fieldDefs)
      setDetectedColumns(mapping.detectedColumns)
      setStep('mapping')
    } catch (e) {
      showToast(apiErrorMessage(e), 'error')
    } finally {
      setBusy(false)
    }
  }

  const handleValidate = async () => {
    if (!job) return
    setBusy(true)
    try {
      const validated = await validateImportJob(job.id, { columnMapping })
      setJob(validated)
      setStep('preview')
    } catch (e) {
      showToast(apiErrorMessage(e), 'error')
    } finally {
      setBusy(false)
    }
  }

  const handleCommit = async () => {
    if (!job?.commitToken) {
      showToast('Preview expired — run validation again.', 'error')
      return
    }
    setBusy(true)
    try {
      const result = await commitImportJob(job.id, job.commitToken, true)
      setJob(result)
      setStep('result')
      showToast(`Imported ${result.insertedRows} ${meta.successNoun}(s).`, 'success')
      onSuccess?.()
    } catch (e) {
      showToast(apiErrorMessage(e), 'error')
    } finally {
      setBusy(false)
    }
  }

  const preview = job?.metadata?.preview
  const previewColumns = fieldDefs.length
    ? fieldDefs.slice(0, 4)
    : preview?.rows[0]
      ? Object.keys(preview.rows[0].mapped)
          .slice(0, 4)
          .map((k) => ({ key: k, label: k, required: false }))
      : []

  return (
    <Modal
      open={open}
      onClose={handleClose}
      title={meta.title}
      description="Upload CSV or Excel, map columns, preview, then confirm."
      className="max-w-2xl"
      footer={
        <>
          <button
            type="button"
            onClick={handleClose}
            className="rounded-[var(--radius-md)] border border-[var(--color-border)] px-4 py-2 text-[13px] font-semibold text-[var(--color-text-secondary)]"
          >
            {step === 'result' ? 'Close' : 'Cancel'}
          </button>
          {step === 'preview' && job && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void exportImportIssues(job.id)}
              className="rounded-[var(--radius-md)] border border-[var(--color-border)] px-4 py-2 text-[13px] font-semibold"
            >
              Export issues
            </button>
          )}
          {step === 'mapping' && (
            <button
              type="button"
              disabled={busy}
              onClick={handleValidate}
              className="rounded-[var(--radius-md)] bg-[var(--color-action)] px-4 py-2 text-[13px] font-semibold text-[var(--color-text-inverse)] disabled:opacity-50"
            >
              Preview
            </button>
          )}
          {step === 'preview' && (
            <button
              type="button"
              disabled={busy || !job?.commitToken || (preview?.counts.valid ?? 0) === 0}
              onClick={handleCommit}
              className="rounded-[var(--radius-md)] bg-[var(--color-action)] px-4 py-2 text-[13px] font-semibold text-[var(--color-text-inverse)] disabled:opacity-50"
            >
              Confirm Import
            </button>
          )}
        </>
      }
    >
      {step === 'upload' && (
        <div className="flex flex-col gap-4">
          <input
            ref={fileInputRef}
            type="file"
            accept=".csv,.xlsx"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0]
              if (f) void handleFile(f)
            }}
          />
          <div className="flex flex-col items-center justify-center gap-3 rounded-[var(--radius-lg)] border-2 border-dashed border-[var(--color-border)] bg-[var(--color-surface-muted)] px-6 py-10">
            <Upload className="size-8 text-[var(--color-text-muted)]" />
            <p className="text-[13px] text-[var(--color-text-secondary)]">Drag & drop .csv or .xlsx, or browse</p>
            <button
              type="button"
              disabled={busy}
              onClick={() => fileInputRef.current?.click()}
              className="rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-1.5 text-[12px] font-semibold"
            >
              {busy ? 'Uploading…' : 'Choose File'}
            </button>
          </div>
          <p className="text-[12px] text-[var(--color-text-muted)]">{meta.hint}</p>
        </div>
      )}

      {step === 'mapping' && (
        <div className="flex max-h-[420px] flex-col gap-3 overflow-y-auto">
          <p className="text-[12px] text-[var(--color-text-muted)]">Map spreadsheet columns to system fields.</p>
          {fieldDefs.map((f) => (
            <label key={f.key} className="flex flex-col gap-1 text-[12px]">
              <span className="font-semibold">
                {f.label}
                {f.required ? ' *' : ''}
              </span>
              <select
                className="rounded-[var(--radius-md)] border border-[var(--color-border)] px-2 py-1.5"
                value={columnMapping[f.key] ?? ''}
                onChange={(e) => setColumnMapping((m) => ({ ...m, [f.key]: e.target.value }))}
              >
                <option value="">— not mapped —</option>
                {detectedColumns.map((c) => (
                  <option key={c.sourceHeader} value={c.sourceHeader}>
                    {c.sourceHeader}
                    {c.sampleValues[0] ? ` (e.g. ${c.sampleValues[0]})` : ''}
                  </option>
                ))}
              </select>
            </label>
          ))}
        </div>
      )}

      {step === 'preview' && preview && (
        <div className="flex flex-col gap-3 text-[13px]">
          <div className="grid grid-cols-2 gap-2 rounded-[var(--radius-md)] bg-[var(--color-surface-muted)] p-3 sm:grid-cols-4">
            <span>Total: {preview.counts.total}</span>
            <span>Valid: {preview.counts.valid}</span>
            <span>Invalid: {preview.counts.invalid}</span>
            <span>New: {preview.counts.new}</span>
            <span>Matched: {preview.counts.matched}</span>
            <span>Duplicates: {preview.counts.possibleDuplicate}</span>
            <span>Warnings: {preview.counts.warnings}</span>
          </div>
          {job?.issues && job.issues.length > 0 && (
            <div className="max-h-40 overflow-y-auto rounded border border-[var(--color-border)] p-2 text-[12px]">
              {job.issues.slice(0, 20).map((i) => (
                <div key={i.id} className="border-b border-[var(--color-border)] py-1 last:border-0">
                  Row {i.rowNumber}: {i.message}
                </div>
              ))}
            </div>
          )}
          <div className="max-h-48 overflow-y-auto rounded border border-[var(--color-border)]">
            <table className="w-full text-left text-[12px]">
              <thead>
                <tr className="border-b bg-[var(--color-surface-muted)]">
                  <th className="p-2">Row</th>
                  <th className="p-2">Status</th>
                  {previewColumns.map((c) => (
                    <th key={c.key} className="p-2">
                      {c.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {preview.rows.slice(0, 50).map((r) => (
                  <tr key={r.rowNumber} className="border-b border-[var(--color-border)]">
                    <td className="p-2">{r.rowNumber}</td>
                    <td className="p-2">{r.classification}</td>
                    {previewColumns.map((c) => (
                      <td key={c.key} className="p-2">
                        {r.mapped[c.key] ?? '—'}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {step === 'result' && job && (
        <div className="text-[13px] text-[var(--color-text-secondary)]">
          <p>Status: {job.status}</p>
          <p>Inserted: {job.insertedRows}</p>
          <p>Skipped: {job.skippedRows}</p>
          <p>Possible duplicates skipped: {job.duplicateRows}</p>
        </div>
      )}
    </Modal>
  )
}
