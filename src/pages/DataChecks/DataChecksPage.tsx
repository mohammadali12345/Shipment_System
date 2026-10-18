import { CircleCheck, TriangleAlert } from 'lucide-react'
import { apiErrorMessage } from '../../api/client'
import type { DataCheck } from '../../api/cashControl'
import { Button } from '../../components/ui/Button'
import { TableSkeleton } from '../../components/ui/Skeleton'
import { useDataChecks } from '../../hooks/queries/useCashControl'
import { formatDateTime } from '../../lib/formatters'

const SEVERITY_LABEL: Record<DataCheck['severity'], string> = {
  ERROR: 'Needs fixing',
  WARNING: 'Look at this',
  INFO: 'For your information',
}

/**
 * Looks for money that does not add up. Read only: it never changes anything. A problem is explained in plain words
 * with a few examples; fixing it is always a recorded action (a reversal or a new entry), never an edit.
 */
export function DataChecksPage() {
  const checks = useDataChecks()

  if (checks.isLoading && !checks.data) {
    return (
      <div className="page-container">
        <TableSkeleton rows={6} />
      </div>
    )
  }
  if (checks.isError) {
    return (
      <div className="page-container">
        <p className="text-[13px] text-[var(--color-danger-text)]">{apiErrorMessage(checks.error, 'Could not run the checks.')}</p>
      </div>
    )
  }
  const result = checks.data!
  return (
    <div className="page-container flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-bold">Data checks</h1>
          <p className="text-[13px] text-[var(--color-text-secondary)]">
            Last run {formatDateTime(result.ranAt)} · {result.summary.errors} to fix, {result.summary.warnings} to look at, {result.summary.info} for information.
          </p>
        </div>
        <Button variant="secondary" size="sm" onClick={() => checks.refetch()} disabled={checks.isFetching}>
          {checks.isFetching ? 'Checking…' : 'Run again'}
        </Button>
      </div>

      <ul className="flex flex-col gap-3">
        {result.checks.map((c) => (
          <li key={c.id} className="ui-card flex flex-col gap-1.5 p-4">
            <div className="flex items-center gap-2">
              {c.count === 0 ? (
                <CircleCheck className="size-4 text-[var(--color-positive)]" aria-hidden />
              ) : (
                <TriangleAlert className="size-4 text-[var(--color-danger-text)]" aria-hidden />
              )}
              <h2 className="text-[14px] font-semibold">{c.title}</h2>
              <span className="ml-auto text-[12px] text-[var(--color-text-muted)]">
                {c.count === 0 ? 'All good' : `${c.count} found · ${SEVERITY_LABEL[c.severity]}`}
              </span>
            </div>
            <p className="text-[12.5px] text-[var(--color-text-secondary)]">{c.explanation}</p>
            {c.count > 0 ? (
              <ul className="mt-1 list-disc pl-5 text-[12.5px]">
                {c.examples.map((ex, i) => (
                  <li key={i}>{Object.entries(ex).map(([k, v]) => `${k}: ${v}`).join(' · ')}</li>
                ))}
                {c.count > c.examples.length ? <li className="list-none text-[var(--color-text-muted)]">…and {c.count - c.examples.length} more</li> : null}
              </ul>
            ) : null}
          </li>
        ))}
      </ul>
    </div>
  )
}
