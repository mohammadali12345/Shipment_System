import { FileSpreadsheet, Upload } from 'lucide-react'
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { listImportJobs } from '../../api/imports'
import { Button } from '../../components/ui/Button'
import { SectionHeading } from '../../components/ui/Card'
import { DataTable } from '../../components/ui/DataTable'
import { EmptyState } from '../../components/ui/EmptyState'
import { IconChip } from '../../components/ui/IconChip'
import { StatusBadge } from '../../components/ui/StatusBadge'
import { TableSkeleton } from '../../components/ui/Skeleton'
import { ImportEntityModal, type ImportEntityTypeKey } from '../../components/import/ImportEntityModal'
import { formatDateTime } from '../../lib/formatters'
import type { ImportJobStatus } from '../../types/import'
import { apiErrorMessage } from '../../api/client'

const IMPORT_TYPES: { key: ImportEntityTypeKey; label: string; description: string }[] = [
  { key: 'CUSTOMERS', label: 'Customers', description: 'Customer master data with phone and area.' },
  { key: 'MERCHANTS', label: 'Merchants', description: 'Suppliers and merchant accounts.' },
  { key: 'RECEIVINGS', label: 'Goods Received', description: 'Past goods received in Turkey, with their original dates.' },
  { key: 'SHIPMENTS', label: 'Shipments', description: 'Historical shipment rows linked to customers.' },
  { key: 'LOADS', label: 'Loads', description: 'Air/sea load manifests.' },
]

const STATUS_VARIANT: Record<ImportJobStatus, 'neutral' | 'info' | 'success' | 'warning' | 'danger'> = {
  UPLOADED: 'neutral',
  VALIDATING: 'info',
  PREVIEW_READY: 'info',
  FAILED_VALIDATION: 'danger',
  IMPORTING: 'info',
  COMPLETED: 'success',
  FAILED: 'danger',
  CANCELLED: 'neutral',
}

export function ImportCenterPage() {
  const [activeType, setActiveType] = useState<ImportEntityTypeKey | null>(null)
  const jobsQuery = useQuery({ queryKey: ['import-jobs'], queryFn: listImportJobs })

  return (
    <div className="page-container flex flex-col gap-5">
      <h1 className="sr-only">Import Data</h1>

      <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
        {IMPORT_TYPES.map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => setActiveType(t.key)}
            className="ui-card flex flex-col items-start gap-3 p-4 text-left transition-[transform,box-shadow,border-color] duration-[var(--motion-base)] ease-[var(--ease-hover)] hover:-translate-y-0.5 hover:shadow-[var(--shadow-md)] motion-reduce:hover:translate-y-0"
          >
            <IconChip icon={Upload} family="system" size="md" motion="lift" />
            <span className="font-semibold">{t.label}</span>
            <span className="text-[12px] text-[var(--color-text-muted)]">{t.description}</span>
          </button>
        ))}
      </div>

      <div className="ui-card p-4">
        <SectionHeading label="Import history" accent="system" className="mb-3" />
        {jobsQuery.isLoading && <TableSkeleton rows={4} />}
        {jobsQuery.isError && (
          <p className="text-sm text-[var(--color-danger-text)]">{apiErrorMessage(jobsQuery.error)}</p>
        )}
        {jobsQuery.data?.length === 0 && (
          <EmptyState icon={FileSpreadsheet} title="No imports yet" message="Completed import jobs appear here." />
        )}
        {jobsQuery.data && jobsQuery.data.length > 0 && (
          <DataTable>
            <table className="ui-table w-full">
              <thead>
                <tr>
                  <th>File</th>
                  <th>Type</th>
                  <th>Status</th>
                  <th className="col-numeric">Inserted</th>
                  <th className="col-numeric">Skipped</th>
                  <th>Date</th>
                </tr>
              </thead>
              <tbody>
                {jobsQuery.data.map((job) => (
                  <tr key={job.id}>
                    <td>{job.fileName}</td>
                    <td>{job.entityType}</td>
                    <td>
                      <StatusBadge label={job.status.charAt(0) + job.status.slice(1).toLowerCase().replace(/_/g, ' ')} variant={STATUS_VARIANT[job.status] ?? 'neutral'} />
                    </td>
                    <td className="col-numeric">{job.insertedRows}</td>
                    <td className="col-numeric">{job.skippedRows}</td>
                    <td>{formatDateTime(job.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </DataTable>
        )}
        {jobsQuery.data && jobsQuery.data.length > 0 && (
          <Button variant="secondary" size="sm" className="mt-3" onClick={() => jobsQuery.refetch()}>
            Refresh
          </Button>
        )}
      </div>

      {activeType && (
        <ImportEntityModal
          open
          entityType={activeType}
          onClose={() => setActiveType(null)}
          onSuccess={() => void jobsQuery.refetch()}
        />
      )}
    </div>
  )
}
