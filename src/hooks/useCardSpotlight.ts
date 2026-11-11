import { useEffect } from 'react'

const SELECTOR = '.ui-card, .ui-card-metric, .sc-lit'

/**
 * One document-level listener that lets every card catch the light under the pointer.
 * It only writes two CSS variables (--mx / --my) on the hovered card; the gradient is pure CSS.
 * Skipped for touch input and when the person prefers reduced motion.
 */
export function useCardSpotlight() {
  useEffect(() => {
    if (typeof window === 'undefined') return
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    let current: HTMLElement | null = null
    let frame = 0
    let lastEvent: PointerEvent | null = null

    const clear = (el: HTMLElement | null) => {
      if (!el) return
      el.style.removeProperty('--mx')
      el.style.removeProperty('--my')
    }

    const apply = () => {
      frame = 0
      const e = lastEvent
      if (!e) return
      const target = (e.target as Element | null)?.closest?.(SELECTOR) as HTMLElement | null
      if (target !== current) {
        clear(current)
        current = target
      }
      if (!target) return
      const r = target.getBoundingClientRect()
      target.style.setProperty('--mx', `${e.clientX - r.left}px`)
      target.style.setProperty('--my', `${e.clientY - r.top}px`)
    }

    const onMove = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return
      lastEvent = e
      if (!frame) frame = requestAnimationFrame(apply)
    }
    const onLeave = () => {
      clear(current)
      current = null
    }

    document.addEventListener('pointermove', onMove, { passive: true })
    document.addEventListener('pointerleave', onLeave)
    return () => {
      document.removeEventListener('pointermove', onMove)
      document.removeEventListener('pointerleave', onLeave)
      if (frame) cancelAnimationFrame(frame)
      clear(current)
    }
  }, [])
}
