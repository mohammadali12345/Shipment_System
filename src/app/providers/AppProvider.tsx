import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'

import { checkApiHealth } from '../../api/client'

import type { SyncState } from '../../data/types/dashboard.types'



export type ToastVariant = 'success' | 'error' | 'info'



export interface ToastAction {

  label: string

  onClick: () => void

}



export interface Toast {

  id: string

  message: string

  variant: ToastVariant

  actions?: ToastAction[]

}



interface AppContextValue {

  syncStatus: SyncState

  apiConnected: boolean

  sidebarCollapsed: boolean

  toggleSidebar: () => void

  searchQuery: string

  setSearchQuery: (query: string) => void

  searchOpen: boolean

  setSearchOpen: (open: boolean) => void

  toasts: Toast[]

  showToast: (

    message: string,

    variant?: ToastVariant,

    actions?: ToastAction[],

  ) => void

  dismissToast: (id: string) => void

}



const AppContext = createContext<AppContextValue | null>(null)



export function AppProvider({ children }: { children: ReactNode }) {

  const [apiConnected, setApiConnected] = useState(true)

  // Remembered per browser (a convenience only; it falls back to expanded when storage is unavailable).
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => {
    try { return window.localStorage.getItem('skycargo.sidebarCollapsed') === '1' } catch { return false }
  })

  const [searchQuery, setSearchQuery] = useState('')

  const [searchOpen, setSearchOpen] = useState(false)

  const [toasts, setToasts] = useState<Toast[]>([])



  useEffect(() => {

    let cancelled = false



    const runCheck = async () => {

      const ok = await checkApiHealth()

      if (!cancelled) setApiConnected(ok)

    }



    void runCheck()

    const interval = window.setInterval(runCheck, 60_000)

    window.addEventListener('online', runCheck)



    return () => {

      cancelled = true

      window.clearInterval(interval)

      window.removeEventListener('online', runCheck)

    }

  }, [])



  const syncStatus: SyncState = apiConnected ? 'online' : 'offline'



  const toggleSidebar = useCallback(() => {

    setSidebarCollapsed((prev) => {
      try { window.localStorage.setItem('skycargo.sidebarCollapsed', prev ? '0' : '1') } catch { /* storage unavailable */ }
      return !prev
    })

  }, [])



  const showToast = useCallback(

    (message: string, variant: ToastVariant = 'info', actions?: ToastAction[]) => {

      const id = crypto.randomUUID()

      setToasts((prev) => [...prev, { id, message, variant, actions }])

      window.setTimeout(() => {

        setToasts((prev) => prev.filter((t) => t.id !== id))

      }, actions?.length ? 8000 : 4000)

    },

    [],

  )



  const dismissToast = useCallback((id: string) => {

    setToasts((prev) => prev.filter((t) => t.id !== id))

  }, [])



  const value = useMemo(

    () => ({

      syncStatus,

      apiConnected,

      sidebarCollapsed,

      toggleSidebar,

      searchQuery,

      setSearchQuery,

      searchOpen,

      setSearchOpen,

      toasts,

      showToast,

      dismissToast,

    }),

    [

      syncStatus,

      apiConnected,

      sidebarCollapsed,

      toggleSidebar,

      searchQuery,

      searchOpen,

      toasts,

      showToast,

      dismissToast,

    ],

  )



  return <AppContext.Provider value={value}>{children}</AppContext.Provider>

}



export function useApp() {

  const ctx = useContext(AppContext)

  if (!ctx) throw new Error('useApp must be used within AppProvider')

  return ctx

}


