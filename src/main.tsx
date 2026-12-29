import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { ClerkLoaded, ClerkLoading, ClerkProvider } from '@clerk/react'
import { plPL } from '@clerk/localizations/pl-PL'
import FullPageLoader from './components/layout/FullPageLoader'

const publishableKey = import.meta.env.VITE_CLERK_PUBLISHABLE_KEY as string | undefined
const allowedRedirectOrigins = (import.meta.env.VITE_ALLOWED_REDIRECT_ORIGINS || 'http://localhost:5173')
  .split(',')
  .map((origin: string) => origin.trim())
  .filter(Boolean)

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
