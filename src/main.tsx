import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { ClerkLoaded, ClerkLoading, ClerkProvider } from '@clerk/react'
import { plPL } from '@clerk/localizations/pl-PL'
import FullPageLoader from './components/layout/FullPageLoader'

const publishableKey = import.meta.env.VITE_CLERK_PUBLISHABLE_KEY as string | undefined
const allowedRedirectOrigins = (import.meta.env.VITE_ALLOWED_REDIRECT_ORIGINS
  || (import.meta.env.DEV ? 'http://localhost:5173' : window.location.origin))
  .split(',')
  .map((origin: string) => origin.trim())
  .filter(Boolean)

function isMockServiceWorker(scriptUrl: string | undefined) {
  if (!scriptUrl) return false
  try {
    return new URL(scriptUrl, window.location.origin).pathname.endsWith('/mockServiceWorker.js')
  } catch {
    return false
  }
}

async function removeStaleMockServiceWorker() {
  if (!('serviceWorker' in navigator) || import.meta.env.VITE_USE_MOCK_API === 'true') return false

  const registrations = await navigator.serviceWorker.getRegistrations()
  const staleRegistrations = registrations.filter((registration) =>
    [registration.active, registration.waiting, registration.installing]
      .some((worker) => isMockServiceWorker(worker?.scriptURL)),
  )
  const staleController = isMockServiceWorker(navigator.serviceWorker.controller?.scriptURL)
  if (!staleRegistrations.length && !staleController) return false

  await Promise.all(staleRegistrations.map((registration) => registration.unregister()))
  const reloadKey = 'homeops.msw.cleanup-reloaded'
  if (staleController && !sessionStorage.getItem(reloadKey)) {
    sessionStorage.setItem(reloadKey, 'true')
    window.location.reload()
    return true
  }
  sessionStorage.removeItem(reloadKey)
  return false
}

function renderApplication() {
  createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {publishableKey ? (
      <ClerkProvider
        publishableKey={publishableKey}
        allowedRedirectOrigins={allowedRedirectOrigins}
        localization={plPL}
        appearance={{
          variables: {
            colorPrimary: '#4f46e5',
            colorForeground: '#0f172a',
            colorBackground: '#ffffff',
            colorInput: '#ffffff',
            colorInputForeground: '#0f172a',
            borderRadius: '0.75rem',
            fontFamily: 'Inter, system-ui, sans-serif',
          },
          elements: {
            cardBox: 'border border-slate-200 shadow-lg',
            formButtonPrimary: 'font-medium',
          },
        }}
      >
        <ClerkLoading>
          <FullPageLoader message="Przygotowywanie HomeOps..." />
        </ClerkLoading>
        <ClerkLoaded>
          <App />
        </ClerkLoaded>
      </ClerkProvider>
    ) : (
      <App />
    )}
  </StrictMode>,
  )
}

void removeStaleMockServiceWorker()
  .then((reloading) => { if (!reloading) renderApplication() })
  .catch(() => renderApplication())
