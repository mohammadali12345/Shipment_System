import { useCallback, useEffect, useRef, useState } from 'react'
import { clearFormDraft, loadFormDraft, saveFormDraft } from '../offline/formDrafts'

type DraftKey = 'customer-new' | 'customer-new-page' | 'receiving-new'

export function useFormDraft<T>(key: DraftKey, open: boolean) {
  const [restoredAt, setRestoredAt] = useState<string | null>(null)
  const [showRestoredBanner, setShowRestoredBanner] = useState(false)
  const initialLoadDone = useRef(false)

  useEffect(() => {
    if (!open) {
      initialLoadDone.current = false
      return
    }
    if (initialLoadDone.current) return
    initialLoadDone.current = true
    const loaded = loadFormDraft<T>(key)
    if (loaded) {
      setRestoredAt(loaded.savedAt)
      setShowRestoredBanner(true)
    }
  }, [open, key])

  const persist = useCallback(
    (data: T) => {
      saveFormDraft(key, data)
    },
    [key],
  )

  const clear = useCallback(() => {
    clearFormDraft(key)
    setShowRestoredBanner(false)
    setRestoredAt(null)
  }, [key])

  const dismissBanner = useCallback(() => setShowRestoredBanner(false), [])

  return { restoredAt, showRestoredBanner, persist, clear, dismissBanner, loadDraft: () => loadFormDraft<T>(key) }
}
