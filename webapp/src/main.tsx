import './index.css'
import './i18n'

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { lazy, StrictMode, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'

import App from './App'
import { ApiError } from './lib/api'
import { applySavedBrand } from './lib/brand'
import { initTelegram } from './lib/telegram'
import { watchForUpdates } from './lib/update'

// The web admin panel lives at /admin and is loaded only there (outside Telegram).
const isAdmin = window.location.pathname.startsWith('/admin')
// Local demo: pick who to sign in as (the API serves it only with DEV_AUTH_ENABLED).
const isDemo = window.location.pathname.startsWith('/demo')
// The public page for teachers, centres and universities: what it is and self-serve signup.
const isStart = window.location.pathname.startsWith('/start')
// eslint-disable-next-line react-refresh/only-export-components
const AdminApp = lazy(() => import('./admin/AdminApp'))
// eslint-disable-next-line react-refresh/only-export-components
const DemoLauncher = lazy(() => import('./demo/DemoLauncher'))
// eslint-disable-next-line react-refresh/only-export-components
const StartPage = lazy(() => import('./start/StartPage'))
if (!isAdmin && !isDemo && !isStart) {
  initTelegram()
  applySavedBrand()
  watchForUpdates()
}

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      // 4xx responses are final (no access, not found); only retry network/server errors.
      retry: (count, error) => !(error instanceof ApiError && error.status < 500) && count < 2,
    },
  },
})

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        {isStart ? (
          <Suspense fallback={null}>
            <StartPage />
          </Suspense>
        ) : isDemo ? (
          <Suspense fallback={null}>
            <DemoLauncher />
          </Suspense>
        ) : isAdmin ? (
          <Suspense fallback={null}>
            <AdminApp />
          </Suspense>
        ) : (
          <App />
        )}
      </BrowserRouter>
    </QueryClientProvider>
  </StrictMode>,
)
