import { useMemo } from 'react'
import {
  CANVAS,
  edgesForView,
  getNode,
  nodesForView,
  relatedEdgeIds,
  relatedNodeIds,
  zones,
  type FlowView,
} from './flowDefinition'
import { FlowConnector } from './FlowConnector'
import { FlowNode } from './FlowNode'
import { DEPARTMENT_LABELS } from './flowDefinition'

interface SystemFlowCanvasProps {
  view: FlowView
  selectedId: string | null
  completedIds: Set<string>
  playing: boolean
  reduceMotion: boolean
  onSelect: (id: string) => void
}

export function SystemFlowCanvas({
  view,
  selectedId,
  completedIds,
  playing,
  reduceMotion,
  onSelect,
}: SystemFlowCanvasProps) {
  const visibleNodes = useMemo(() => nodesForView(view), [view])
  const visibleEdges = useMemo(() => edgesForView(view), [view])
  const relatedNodes = useMemo(() => relatedNodeIds(selectedId), [selectedId])
  const relatedEdges = useMemo(() => relatedEdgeIds(selectedId), [selectedId])
  const visibleIds = useMemo(() => new Set(visibleNodes.map((n) => n.id)), [visibleNodes])

  const activeZones = useMemo(() => {
    if (!selectedId) return null
    const n = getNode(selectedId)
    return n ? n.department : null
  }, [selectedId])

  return (
    <div className="sf-canvas-shell" data-testid="flow-canvas">
      <div className="sf-canvas-inner">
        <svg
          className="sf-svg"
          viewBox={`0 0 ${CANVAS.width} ${CANVAS.height}`}
          role="img"
          aria-label="Interactive ERP system workflow map"
        >
          <defs>
            <filter id="sf-soft" x="-20%" y="-20%" width="140%" height="140%">
              <feDropShadow dx="0" dy="1" stdDeviation="1.5" floodOpacity="0.08" />
            </filter>
          </defs>

          {zones.map((z) => {
            const zoneVisible =
              view === 'full' ||
              visibleNodes.some((n) => n.department === z.department) ||
              (view === 'operations' && ['customer', 'turkey', 'transport', 'lebanon'].includes(z.department)) ||
              (view === 'delivery' && ['lebanon', 'delivery'].includes(z.department)) ||
              (view === 'finance' && z.department === 'finance')

            if (!zoneVisible) return null

            const dim =
              Boolean(selectedId) &&
              activeZones !== null &&
              z.department !== activeZones &&
              z.department !== 'config'

            return (
              <g key={z.id} className={dim ? 'is-dim' : undefined} data-dept={z.department}>
                <rect
                  className={`sf-zone${dim ? ' is-dim' : ''}`}
                  x={z.x}
                  y={z.y}
                  width={z.width}
                  height={z.height}
                />
                <rect
                  className="sf-zone-rail"
                  x={z.x}
                  y={z.y}
                  width={z.width}
                  height={3}
                />
                <text className="sf-zone-label" x={z.x + 14} y={z.y + 26}>
                  {z.label}
                </text>
              </g>
            )
          })}

          {visibleEdges.map((edge) => {
            const from = getNode(edge.from)
            const to = getNode(edge.to)
            if (!from || !to) return null
            if (!visibleIds.has(from.id) || !visibleIds.has(to.id)) return null

            const active = selectedId !== null && (edge.from === selectedId || edge.to === selectedId)
            const related = relatedEdges.has(edge.id)
            const completed =
              completedIds.has(edge.from) && completedIds.has(edge.to) && !active
            const dimmed = Boolean(selectedId) && !related && !active

            return (
              <FlowConnector
                key={edge.id}
                edge={edge}
                from={from}
                to={to}
                active={active}
                related={related}
                completed={completed}
                dimmed={dimmed}
                animateFlow={!reduceMotion && (playing || active)}
                draw={!reduceMotion}
                showParticles={!reduceMotion && (playing || active)}
              />
            )
          })}

          {visibleNodes.map((node, index) => {
            const selected = selectedId === node.id
            const related = relatedNodes.has(node.id)
            const dimmed = Boolean(selectedId) && !related
            return (
              <g
                key={node.id}
                style={
                  reduceMotion
                    ? undefined
                    : { animationDelay: `${Math.min(index * 28, 360)}ms` }
                }
              >
                <FlowNode
                  node={node}
                  selected={selected}
                  related={related && !selected}
                  dimmed={dimmed}
                  enter={!reduceMotion}
                  onSelect={onSelect}
                />
              </g>
            )
          })}

          {/* Tiny legend inside canvas corner */}
          <text
            x={24}
            y={CANVAS.height - 16}
            fill="var(--color-text-muted)"
            fontSize="10"
            fontWeight="600"
          >
            AIR / SEA branch at load · Goods payment ≠ shipping collection · Currencies stay separate
          </text>
          <title>{Object.values(DEPARTMENT_LABELS).join(' · ')}</title>
        </svg>
      </div>
    </div>
  )
}
