const DRAFT_VERSION = 1

type DraftKey = 'customer-new' | 'customer-new-page' | 'receiving' | `receiving:${string}`

interface DraftEnvelope<T> {
  v: number
  savedAt: string
  data: T
}

function storageKey(key: DraftKey) {
  return `ship-erp-draft:${key}:v${DRAFT_VERSION}`
}

export function saveFormDraft<T>(key: DraftKey, data: T) {
  try {
    localStorage.setItem(
      storageKey(key),
      JSON.stringify({ v: DRAFT_VERSION, savedAt: new Date().toISOString(), data } satisfies DraftEnvelope<T>),
    )
  } catch {
    /* quota */
  }
}

export function loadFormDraft<T>(key: DraftKey): { savedAt: string; data: T } | null {
  try {
    const raw = localStorage.getItem(storageKey(key))
    if (!raw) return null
    const parsed = JSON.parse(raw) as DraftEnvelope<T>
    if (parsed.v !== DRAFT_VERSION) {
      localStorage.removeItem(storageKey(key))
      return null
    }
    return { savedAt: parsed.savedAt, data: parsed.data }
  } catch {
    return null
  }
}

export function clearFormDraft(key: DraftKey) {
  localStorage.removeItem(storageKey(key))
}
