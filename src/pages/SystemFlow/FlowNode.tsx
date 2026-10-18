import { cn } from '../../lib/cn'
import type { FlowNodeDef } from './flowDefinition'
import { DEPARTMENT_LABELS } from './flowDefinition'
import { NODE_H, NODE_W, nodeRect } from './flowGeometry'

interface FlowNodeProps {
  node: FlowNodeDef
  selected: boolean
  related: boolean
  dimmed: boolean
  enter: boolean
  onSelect: (id: string) => void
}

export function FlowNode({ node, selected, related, dimmed, enter, onSelect }: FlowNodeProps) {
  const { x, y, w, h } = nodeRect(node)
  const label = node.shortLabel ?? node.title

  return (
    <g
      className={cn(
        'sf-node',
        node.secondary && 'is-secondary',
        selected && 'is-selected',
        related && !selected && 'is-related',
        dimmed && 'is-dim',
        enter && 'sf-node-enter',
      )}
      transform={`translate(${x}, ${y})`}
      data-dept={node.department}
      role="button"
      tabIndex={0}
      aria-pressed={selected}
      aria-label={`${node.title}. ${DEPARTMENT_LABELS[node.department]}`}
      data-testid={`flow-node-${node.id}`}
      onClick={() => onSelect(node.id)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          onSelect(node.id)
        }
      }}
    >
      <title>{node.title}</title>
      <rect className="sf-node-shadow" width={w} height={h} />
      <rect className="sf-node-body" width={w} height={h} />
      {/* Department accent rail — mirrors the app-wide accent-edge card */}
      <rect className="sf-node-accent" width={3.5} height={h - 16} x={0} y={8} />
      <text className="sf-node-dept" x={w / 2} y={16} textAnchor="middle">
        {DEPARTMENT_LABELS[node.department]}
      </text>
      <text className="sf-node-title" x={w / 2} y={34} textAnchor="middle">
        {label.length > 16 ? `${label.slice(0, 15)}…` : label}
      </text>
      {/* hit target already covered by rect */}
      <rect width={w} height={h} fill="transparent" />
    </g>
  )
}

export { NODE_H, NODE_W }
