import { Component, type ErrorInfo, type ReactNode } from 'react'
import { reportError } from '../lib/sentry'
import { SHOP } from '../lib/shop'

/** Если экран упал — понятное сообщение (RU + KZ, i18n могло упасть вместе с экраном) и отчёт в Sentry */
export class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  componentDidCatch(error: unknown, info: ErrorInfo) {
    reportError(error, { componentStack: info.componentStack })
  }

  render() {
    if (!this.state.failed) return this.props.children
    return (
      <div role="alert" className="mx-auto flex min-h-dvh max-w-sm flex-col items-center justify-center gap-4 px-6 text-center">
        <img src="/logo-sm.webp" alt="" width={64} height={64} className="size-16 rounded-full" />
        <div>
          <p className="font-display text-2xl text-cream">Что-то пошло не так</p>
          <p className="mt-1 text-sm text-muted">Обновите страницу. Если не поможет — позвоните нам.</p>
        </div>
        <div>
          <p className="font-display text-xl text-cream">Бір нәрсе дұрыс болмады</p>
          <p className="mt-1 text-sm text-muted">Бетті жаңартыңыз. Көмектеспесе — бізге қоңырау шалыңыз.</p>
        </div>
        <button
          type="button"
          onClick={() => location.reload()}
          className="min-h-12 w-full rounded-2xl bg-gold font-semibold text-ink"
        >
          Обновить · Жаңарту
        </button>
        <a href={`tel:${SHOP.phone}`} className="text-gold-light underline underline-offset-4">
          {SHOP.phoneDisplay}
        </a>
      </div>
    )
  }
}
