import { useEffect, useState } from 'react'

const NAMES = [
  'chart-1',
  'chart-2',
  'chart-3',
  'chart-4',
  'chart-5',
  'chart-6',
  'chart-in',
  'chart-cost',
  'chart-grid',
  'chart-axis',
  'chart-track',
  'color-surface',
  'color-text-primary',
  'color-text-muted',
] as const

export type ChartColors = Record<(typeof NAMES)[number], string>

function read(): ChartColors {
  const style = getComputedStyle(document.documentElement)
  const out = {} as ChartColors
  for (const n of NAMES) out[n] = style.getPropertyValue(`--${n}`).trim() || '#888'
  return out
}

/**
 * Chart libraries draw SVG attributes, which cannot always resolve CSS variables.
 * This reads the current theme's chart tokens as plain colours and refreshes when
 * <html data-theme> changes.
 */
export function useChartColors(): ChartColors {
  const [colors, setColors] = useState<ChartColors>(read)
  useEffect(() => {
    const root = document.documentElement
    const obs = new MutationObserver(() => setColors(read()))
    obs.observe(root, { attributes: true, attributeFilter: ['data-theme'] })
    setColors(read())
    return () => obs.disconnect()
  }, [])
  return colors
}
