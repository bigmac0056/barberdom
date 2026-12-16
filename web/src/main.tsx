import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './app/App'
import { reportError, initSentry } from './shared/lib/sentry'
import { ErrorBoundary } from './shared/ui/ErrorBoundary'
import './index.css'

initSentry()

createRoot(document.getElementById('root')!, {
  // падения вне ErrorBoundary и ошибки, от которых React оправился сам
  onUncaughtError: (error, info) => reportError(error, { componentStack: info.componentStack }),
  onRecoverableError: (error, info) => reportError(error, { componentStack: info.componentStack }),
}).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>,
)
