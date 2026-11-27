import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { registerSW } from 'virtual:pwa-register'
import '@fontsource/inter/400.css'
import '@fontsource/inter/500.css'
import '@fontsource/inter/600.css'
import '@fontsource/inter/700.css'
import '@fontsource/inter/800.css'
import '@fontsource-variable/plus-jakarta-sans'
import '@fontsource/jetbrains-mono/500.css'
import { App } from './app/App'
import './index.css'

// A new version was published: take it at once (one reload) so nobody keeps working on an old copy. Work saved for
// offline sending lives in browser storage and survives the reload.
const updateSW = registerSW({
  immediate: true,
  onNeedRefresh() {
    window.dispatchEvent(new CustomEvent('ship-erp-sw-update'))
    void updateSW(true)
  },
})

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
