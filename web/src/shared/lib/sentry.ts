// Sentry — журнал ошибок с телефонов клиентов. Только ошибки: без трассировки, логов и записи экрана.
// Грузится ЛЕНИВО (отдельный чанк) после открытия страницы — первый экран не тяжелеет.
// Ошибки, случившиеся до загрузки, копятся в очереди и отправляются потом.
// Личные данные вычищаются в beforeSend: телефоны → [телефон], UUID (в т.ч. токен ссылки /b/…) → [id].
import type { ErrorEvent as SentryErrorEvent } from './sentry-client'

// DSN публичный по устройству Sentry (попадает в код любого сайта) — не секрет.
const DSN =
  (import.meta.env.VITE_SENTRY_DSN as string | undefined) ??
  'https://45932fd9856e5f2eb607023834424db3@o4512610676047872.ingest.de.sentry.io/4512610683387984'
const PROD_HOST = 'barberdom.barberdom-pvl.workers.dev'
const RELEASE = (import.meta.env.VITE_RELEASE as string | undefined) || undefined

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi
// +7 701 111 22 33, 8 (701) 111-22-33, %2B77011112233, 77011112233 …
const PHONE = /(?:\+|%2B)?(?<!\d)[78][\s()-]*\d{3}[\s()-]*\d{3}[\s-]*\d{2}[\s-]*\d{2}(?!\d)/gi

/** Вычистить телефоны и идентификаторы из любой строки */
export function scrubText(s: string): string {
  return s.replace(UUID, '[id]').replace(PHONE, '[телефон]')
}

/** Вычистить событие целиком (сообщение, стек, хлебные крошки, URL) */
export function scrubEvent<T>(event: T): T {
  return JSON.parse(scrubText(JSON.stringify(event)))
}

type SentryModule = typeof import('./sentry-client')
let loaded: Promise<SentryModule> | null = null
const early: unknown[] = []

const enabled = () => import.meta.env.PROD && location.hostname === PROD_HOST && Boolean(DSN)

function load(): Promise<SentryModule> {
  loaded ??= import('./sentry-client').then((Sentry) => {
    Sentry.init({
      dsn: DSN,
      environment: 'production',
      release: RELEASE,
      // ничего лишнего: ни пользователя, ни cookies, ни заголовков, ни тел запросов, ни query-параметров
      dataCollection: { userInfo: false, cookies: false, httpHeaders: false, httpBodies: [], urlQueryParams: false },
      // без performance / replay / logs — только ошибки
      ignoreErrors: ['ResizeObserver loop', 'Non-Error promise rejection captured'],
      beforeSend: (event: SentryErrorEvent) => ({ ...scrubEvent(event), event_id: event.event_id }),
      beforeBreadcrumb: (crumb) => (crumb.category === 'console' ? null : scrubEvent(crumb)),
    })
    window.removeEventListener('error', onEarlyError)
    window.removeEventListener('unhandledrejection', onEarlyRejection)
    for (const err of early.splice(0)) Sentry.captureException(err)
    // проверка с прода: ?sentry-test=1 → тестовая ошибка; телефон в ней должен прийти как [телефон]
    if (new URLSearchParams(location.search).has('sentry-test')) {
      Sentry.captureException(new Error('BarberDom: тестовая ошибка с сайта, телефон +77011112233'))
    }
    return Sentry
  })
  return loaded
}

function onEarlyError(e: Event) {
  early.push((e as { error?: unknown }).error ?? e)
}
function onEarlyRejection(e: PromiseRejectionEvent) {
  early.push(e.reason)
}

/** Вызвать один раз при старте: ловим ошибки сразу, сам Sentry грузим, когда браузер свободен */
export function initSentry() {
  if (!enabled()) return
  window.addEventListener('error', onEarlyError)
  window.addEventListener('unhandledrejection', onEarlyRejection)
  const start = () => void load()
  if ('requestIdleCallback' in window) requestIdleCallback(start, { timeout: 4000 })
  else setTimeout(start, 2000)
}

/** Сообщить об ошибке (падение React и т.п.). Локально и в тестах — только в консоль. */
export function reportError(error: unknown, extra?: Record<string, unknown>) {
  if (!enabled()) {
    console.error(error)
    return
  }
  void load().then((Sentry) => Sentry.captureException(error, extra ? { extra: scrubEvent(extra) } : undefined))
}
