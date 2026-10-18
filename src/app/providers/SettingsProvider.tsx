import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react'
import { getOfflineEnabled, setOfflineEnabled as persistOfflineEnabled } from '../../offline/preferences'

interface UiPreferences {
  offlineMode: boolean
}

interface SettingsContextValue {
  offlineMode: boolean
  setOfflineMode: (value: boolean) => void
}

const SettingsContext = createContext<SettingsContextValue | null>(null)

export function SettingsProvider({ children }: { children: ReactNode }) {
  const [prefs, setPrefs] = useState<UiPreferences>(() => ({
    offlineMode: getOfflineEnabled(),
  }))

  const setOfflineMode = useCallback((offlineMode: boolean) => {
    persistOfflineEnabled(offlineMode)
    setPrefs((prev) => ({ ...prev, offlineMode }))
    window.dispatchEvent(new CustomEvent('ship-erp-offline-pref-changed'))
  }, [])

  const value = useMemo(
    () => ({ offlineMode: prefs.offlineMode, setOfflineMode }),
    [prefs.offlineMode, setOfflineMode],
  )

  return <SettingsContext.Provider value={value}>{children}</SettingsContext.Provider>
}

export function useSettings() {
  const ctx = useContext(SettingsContext)
  if (!ctx) throw new Error('useSettings must be used within SettingsProvider')
  return ctx
}
