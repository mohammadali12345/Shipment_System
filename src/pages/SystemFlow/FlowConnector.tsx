import { useId, useMemo } from 'react'
import { cn } from '../../lib/cn'
import type { FlowEdgeDef, FlowNodeDef } from './flowDefinition'
import { edgeLabelPoint, edgePath } from './flowGeometry'

interface FlowConnectorProps {
  edge: FlowEdgeDef
  from: FlowNodeDef
  to: FlowNodeDef
  active: boolean
  related: boolean
  completed: boolean
  dimmed: boolean
  animateFlow: boolean
  draw: boolean
  showParticles: boolean
}

export function FlowConnector({
  edge,
  from,
  to,
  active,
  related,
  completed,
  dimmed,
  animateFlow,
  draw,
  showParticles,
}: FlowConnectorProps) {
  const markerId = useId().replace(/:/g, '')
  const path = useMemo(() => edgePath(from, to, edge), [from, to, edge])
  const labelPt = edgeLabelPoint(from, to)
  const highlight = active || related

  return (
    <g data-testid={`flow-edge-${edge.id}`}>
      <defs>
        <marker
          id={`arrow-${markerId}`}
          viewBox="0 0 10 10"
          refX="9"
          refY="5"
          markerWidth="6"
          markerHeight="6"
          orient="auto-start-reverse"
        >
          <path
            d="M 0 0 L 10 5 L 0 10 z"
            fill={highlight ? 'var(--color-brand-primary)' : 'var(--color-border-strong)'}
          />
        </marker>
      </defs>
      <path
        d={path}
        className={cn(
          'sf-edge',
          edge.kind === 'branch' && 'is-branch',
          edge.kind === 'finance' && 'is-finance',
          edge.kind === 'secondary' && 'is-secondary',
          active && 'is-active',
          related && !active && 'is-related',
          completed && !active && 'is-completed',
          dimmed && 'is-dim',
          animateFlow && highlight && 'sf-edge-flow',
          draw && 'sf-edge-draw',
        )}
        markerEnd={`url(#arrow-${markerId})`}
      />
      {edge.label && (
        <text className="sf-edge-label" x={labelPt.x} y={labelPt.y} textAnchor="middle">
          {edge.label}
        </text>
      )}
      {showParticles && highlight && animateFlow && (
        <circle r="3.5" className="sf-particle">
          <animateMotion dur="2.4s" repeatCount="indefinite" path={path} />
        </circle>
      )}
    </g>
  )
}
