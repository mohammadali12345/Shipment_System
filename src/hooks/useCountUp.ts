import { useEffect, useRef, useState } from 'react'

/** True when the person asked their device for less motion. */
export function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true
}

const easeOutCubic = (t: number) => 1 - Math.pow(1 - t, 3)

/**
 * Counts from the previous value to `target`. Returns the number to show right now.
 * With reduced motion, or for a first render, it returns the target at once.
 */
export function useCountUp(target: number, durationMs = 650): number {
  const [shown, setShown] = useState(target)
  const from = useRef(target)
  const first = useRef(true)

  useEffect(() => {
    if (first.current) {
      first.current = false
      from.current = target
      setShown(target)
      return
    }
    if (prefersReducedMotion() || from.current === target) {
      from.current = target
      setShown(target)
      return
    }
    const start = performance.now()
    const begin = from.current
    let frame = 0
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / durationMs)
      setShown(begin + (target - begin) * easeOutCubic(t))
      if (t < 1) frame = requestAnimationFrame(tick)
      else from.current = target
    }
    frame = requestAnimationFrame(tick)
    return () => {
      cancelAnimationFrame(frame)
      from.current = target
    }
  }, [target, durationMs])

  return shown
}
