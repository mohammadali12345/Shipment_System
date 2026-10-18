import { useEffect, useRef } from 'react'

const FOCUSABLE =
  'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])'

/** Trap focus inside a container while `active`, restore prior focus on cleanup. */
export function useFocusTrap(active: boolean) {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const previousFocusRef = useRef<HTMLElement | null>(null)

  useEffect(() => {
    if (!active) return

    previousFocusRef.current = document.activeElement as HTMLElement | null
    const root = containerRef.current
    if (!root) return

    const focusables = () =>
      Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
        (el) => !el.hasAttribute('disabled') && el.getAttribute('aria-hidden') !== 'true',
      )

    const nodes = focusables()
    const isDismissControl = (el: HTMLElement) => {
      const label = (el.getAttribute('aria-label') ?? '').toLowerCase()
      return label === 'close' || label === 'close drawer' || label === 'close modal'
    }
    const initial =
      nodes.find((el) => el.getAttribute('data-autofocus') !== null) ??
      nodes.find((el) => !isDismissControl(el)) ??
      nodes[0]
    const focusTimer = window.setTimeout(() => initial?.focus(), 50)

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Tab') return
      const list = focusables()
      if (list.length === 0) {
        e.preventDefault()
        return
      }
      const first = list[0]!
      const last = list[list.length - 1]!
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault()
        last.focus()
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault()
        first.focus()
      }
    }

    root.addEventListener('keydown', onKeyDown)
    return () => {
      window.clearTimeout(focusTimer)
      root.removeEventListener('keydown', onKeyDown)
      previousFocusRef.current?.focus?.()
    }
  }, [active])

  return containerRef
}
