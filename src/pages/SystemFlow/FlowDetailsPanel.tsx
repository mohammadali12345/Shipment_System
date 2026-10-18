import { Link } from 'react-router-dom'
import { Button } from '../../components/ui/Button'
import type { FlowNodeDef } from './flowDefinition'
import { DEPARTMENT_LABELS } from './flowDefinition'

interface FlowDetailsPanelProps {
  node: FlowNodeDef | null
  onClose?: () => void
  mobile?: boolean
}

export function FlowDetailsPanel({ node, onClose, mobile }: FlowDetailsPanelProps) {
  if (!node) {
    return (
      <aside className="sf-details" data-testid="flow-details-empty" aria-live="polite">
        <div className="sf-details-scroll">
          <h2>System Flow</h2>
          <p className="sf-empty mt-3">
            Select a stage on the map to see how it works in this ERP — inputs, automatic system actions,
            outputs, and what happens next. Financial concepts stay separated exactly as the application
            enforces them.
          </p>
          <div className="sf-section">
            <h3>Tip</h3>
            <p className="sf-empty">
              Use <strong>Play Workflow</strong> to walk the main lifecycle, or switch views to focus
              Operations, Delivery, or Finance.
            </p>
          </div>
        </div>
      </aside>
    )
  }

  return (
    <aside
      className="sf-details"
      data-testid="flow-details"
      aria-live="polite"
      key={node.id}
    >
      {mobile && (
        <>
          <div className="sf-mobile-drawer-handle" aria-hidden />
          <div className="flex items-center justify-between px-4 pt-1">
            <span className="text-[11px] font-semibold tracking-[0.06em] text-[var(--color-text-muted)] uppercase">
              Stage details
            </span>
            {onClose && (
              <Button type="button" variant="ghost" size="sm" onClick={onClose} aria-label="Close details">
                Close
              </Button>
            )}
          </div>
        </>
      )}
      <div className="sf-details-scroll">
        <h2>{node.title}</h2>
        <p className="sf-meta">{node.description}</p>

        <div className="sf-section">
          <h3>Handled by</h3>
          <p className="text-[12.5px] text-[var(--color-text-secondary)]">{node.handledBy}</p>
          <p className="mt-1 text-[11px] text-[var(--color-text-muted)]">
            Department: {DEPARTMENT_LABELS[node.department]}
          </p>
        </div>

        <div className="sf-section">
          <h3>Roles</h3>
          <div className="sf-chips">
            {node.roles.map((r) => (
              <span key={r} className="sf-chip is-role">
                {r.replaceAll('_', ' ')}
              </span>
            ))}
          </div>
        </div>

        <div className="sf-section">
          <h3>Input</h3>
          <ul>
            {node.inputs.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </div>

        <div className="sf-section">
          <h3>System actions</h3>
          <ul>
            {node.systemActions.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </div>

        <div className="sf-section">
          <h3>Output</h3>
          <ul>
            {node.outputs.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </div>

        {node.next.length > 0 && (
          <div className="sf-section">
            <h3>Next step</h3>
            <ul>
              {node.next.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </div>
        )}

        {node.relatedModules.length > 0 && (
          <div className="sf-section">
            <h3>Related modules</h3>
            <div className="sf-chips">
              {node.relatedModules.map((m) => (
                <span key={m} className="sf-chip">
                  {m}
                </span>
              ))}
            </div>
          </div>
        )}

        {node.lifecycles?.map((lc) => (
          <div className="sf-section" key={lc.label}>
            <h3>{lc.label}</h3>
            <div className="sf-lifecycle" aria-label={lc.label}>
              {lc.steps.map((step, i) => (
                <span key={step}>
                  {i > 0 && <span className="sf-arrow">→</span>}
                  <span>{step.replaceAll('_', ' ')}</span>
                </span>
              ))}
            </div>
            {lc.note && <p className="sf-note">{lc.note}</p>}
          </div>
        ))}

        {node.financialNotes?.map((note) => (
          <p className="sf-note" key={note}>
            {note}
          </p>
        ))}

        {node.route && (
          <div className="sf-section">
            <Link
              to={node.route}
              className="text-[12.5px] font-semibold text-[var(--color-brand-link)] hover:text-[var(--color-brand-link-hover)]"
            >
              Open {node.title} module →
            </Link>
          </div>
        )}
      </div>
    </aside>
  )
}
