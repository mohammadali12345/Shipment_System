import { CircleCheck, RefreshCw, ShieldCheck, TriangleAlert } from 'lucide-react'
import { RingGauge } from '../../components/dashboard/RingGauge'
import { IconChip } from '../../components/ui/IconChip'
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
      <section className="ui-card sc-insight relative flex flex-col gap-5 overflow-hidden p-5 sm:flex-row sm:items-center" aria-label="Money health">
        <span className="sc-insight-glow" aria-hidden />
        {(() => {
          const total = result.checks.length
          const clean = result.checks.filter((c) => c.count === 0).length
          return (
            <RingGauge
              value={total ? clean / total : 0}
              size={96}
              stroke={9}
              from={result.summary.errors > 0 ? 'var(--chart-6)' : 'var(--chart-4)'}
              to={result.summary.errors > 0 ? 'var(--chart-5)' : 'var(--chart-2)'}
              label={`${clean} of ${total} checks find nothing`}
            >
              <span className="text-center leading-tight">
                <span className="font-display block text-[1.35rem] font-extrabold text-[var(--color-text-primary)] tabular-nums">{clean}/{total}</span>
                <span className="block text-[10px] font-semibold text-[var(--color-text-muted)]">all good</span>
              </span>
            </RingGauge>
          )
        })()}
        <div className="relative min-w-0 flex-1">
          <div className="flex items-center gap-2.5">
            <IconChip icon={ShieldCheck} family={result.summary.errors > 0 ? 'danger' : 'finance'} size="md" motion="none" solid />
            <h1 className="section-title">Money health</h1>
          </div>
          <p className="mt-2 text-[13px] text-[var(--color-text-secondary)]">
            Last run {formatDateTime(result.ranAt)}. These checks only read; fixing is always a recorded action, never an edit.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <span className="sc-chip"><span className="ct-legend-dot" style={{ background: 'var(--chart-6)' }} />To fix <b className="text-[var(--color-text-primary)] tabular-nums">{result.summary.errors}</b></span>
            <span className="sc-chip"><span className="ct-legend-dot" style={{ background: 'var(--chart-5)' }} />To look at <b className="text-[var(--color-text-primary)] tabular-nums">{result.summary.warnings}</b></span>
            <span className="sc-chip"><span className="ct-legend-dot" style={{ background: 'var(--chart-1)' }} />For information <b className="text-[var(--color-text-primary)] tabular-nums">{result.summary.info}</b></span>
          </div>
        </div>
        <Button variant="secondary" size="sm" icon={<RefreshCw className={checks.isFetching ? 'size-3.5 sync-spin' : 'size-3.5'} />} onClick={() => checks.refetch()} disabled={checks.isFetching}>
          {checks.isFetching ? 'Checking…' : 'Run again'}
        </Button>
      </section>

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
