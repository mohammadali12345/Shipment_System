import { useCallback, useEffect, useRef } from 'react'

const GUARD_MS = 400

/**
 * The click that opens a portaled drawer/modal can finish on the new overlay
 * (backdrop or Cancel) and immediately close it. Ignore dismiss until that
 * pointer sequence has ended.
 */
export function useOverlayDismissGuard(open: boolean) {
  const ignoreUntil = useRef(0)
  const pointerDownOnBackdrop = useRef(false)

  useEffect(() => {
    if (!open) {
      pointerDownOnBackdrop.current = false
      return
    }
    ignoreUntil.current = performance.now() + GUARD_MS
  }, [open])

  const onBackdropPointerDown = useCallback((e: React.PointerEvent) => {
    pointerDownOnBackdrop.current = e.target === e.currentTarget
  }, [])

  const onBackdropClick = useCallback(
    (onClose: () => void) => (e: React.MouseEvent) => {
      const guarded = performance.now() < ignoreUntil.current
      const fromBackdrop =
        pointerDownOnBackdrop.current && e.target === e.currentTarget
      pointerDownOnBackdrop.current = false
      if (guarded || !fromBackdrop) return
      onClose()
    },
    [],
  )

  return { onBackdropPointerDown, onBackdropClick }
}
