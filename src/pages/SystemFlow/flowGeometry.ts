import type { FlowEdgeDef, FlowNodeDef } from './flowDefinition'

const NODE_W = 132
const NODE_H = 52

export function nodeRect(node: FlowNodeDef) {
  return {
    x: node.x - NODE_W / 2,
    y: node.y - NODE_H / 2,
    w: NODE_W,
    h: NODE_H,
    cx: node.x,
    cy: node.y,
  }
}

/** Smooth cubic path from node edge toward target. */
export function edgePath(from: FlowNodeDef, to: FlowNodeDef, edge: FlowEdgeDef): string {
  const a = nodeRect(from)
  const b = nodeRect(to)
  const dx = b.cx - a.cx
  const dy = b.cy - a.cy

  let x1: number
  let y1: number
  let x2: number
  let y2: number

  if (Math.abs(dx) >= Math.abs(dy)) {
    x1 = dx >= 0 ? a.x + a.w : a.x
    y1 = a.cy
    x2 = dx >= 0 ? b.x : b.x + b.w
    y2 = b.cy
  } else {
    x1 = a.cx
    y1 = dy >= 0 ? a.y + a.h : a.y
    x2 = b.cx
    y2 = dy >= 0 ? b.y : b.y + b.h
  }

  // Slight offset for AIR/SEA branch labels to reduce overlap
  if (edge.label === 'AIR') y1 -= 4
  if (edge.label === 'SEA') y1 += 4

  const mx = (x1 + x2) / 2
  const c1x = x1 + (mx - x1) * 0.55
  const c1y = y1
  const c2x = x2 - (x2 - mx) * 0.55
  const c2y = y2

  return `M ${x1} ${y1} C ${c1x} ${c1y}, ${c2x} ${c2y}, ${x2} ${y2}`
}

export function edgeLabelPoint(from: FlowNodeDef, to: FlowNodeDef) {
  return { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 - 8 }
}

export { NODE_W, NODE_H }
