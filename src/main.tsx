import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { initLocaleSync } from '@/i18n'
import '@/styles/index.css'
import App from '@/App'
import { Toaster, TooltipProvider } from '@/components/ui'
import { armBootSafetyNet, finishBoot } from '@/lib/boot'
import { initTheme } from '@/stores/theme'
import { initShell } from '@/stores/shell'
import { initSettings } from '@/hooks/useSetting'

// Both frameless windows draw a rounded shell; scope the CSS before React mounts.
document.documentElement.dataset.window = window.location.hash.startsWith('#/floating-mini')
  ? 'mini'
  : 'main'

initSettings()
initTheme()
initShell()
initLocaleSync()

// The default screen (dashboard) keeps the static "请稍等" boot page until its
// data has loaded; every other route and the floating window dismiss it at once.
const hashPath = window.location.hash.replace(/^#/, '').split('?')[0] ?? ''
if (hashPath === '' || hashPath === '/') armBootSafetyNet()
else finishBoot()

const container = document.getElementById('root')
if (!container) throw new Error('Root container not found')

createRoot(container).render(
  <StrictMode>
    <TooltipProvider delayDuration={200}>
      <App />
      <Toaster />
    </TooltipProvider>
  </StrictMode>,
)
