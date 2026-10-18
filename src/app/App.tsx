import { RouterProvider } from 'react-router-dom'
import { StagingBanner } from '../components/ui/StagingBanner'
import { StagingGate } from '../components/ui/StagingGate'
import { ToastContainer } from '../components/ui/Toast'
import { PersistedQueryProvider } from '../offline/queryPersist'
import { AuthProvider } from './providers/AuthProvider'
import { AppProvider } from './providers/AppProvider'
import { OfflineProvider } from './providers/OfflineProvider'
import { SettingsProvider } from './providers/SettingsProvider'
import { ThemeProvider } from './providers/ThemeProvider'
import { router } from './routerConfig'

export function App() {
  return (
    <StagingGate>
    <ThemeProvider>
    <PersistedQueryProvider>
      <AppProvider>
        <OfflineProvider>
          <AuthProvider>
            <SettingsProvider>
              <RouterProvider router={router} />
              <ToastContainer />
              <StagingBanner />
            </SettingsProvider>
          </AuthProvider>
        </OfflineProvider>
      </AppProvider>
    </PersistedQueryProvider>
    </ThemeProvider>
    </StagingGate>
  )
}
