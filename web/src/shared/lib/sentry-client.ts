// Отдельный чанк с Sentry: импортируем только нужное, чтобы сборщик выкинул replay/tracing/logs.
export { captureException, init } from '@sentry/browser'
export type { ErrorEvent } from '@sentry/browser'
