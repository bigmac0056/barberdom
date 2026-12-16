import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { useI18n, type Lang } from '../i18n/i18n'
import { SHOP } from '../lib/shop'

function LangSwitch() {
  const { lang, setLang } = useI18n()
  const options: Lang[] = ['ru', 'kz']
  return (
    <div className="flex rounded-full border border-line p-0.5 text-xs font-semibold">
      {options.map((option) => (
        <button
          key={option}
          type="button"
          onClick={() => setLang(option)}
          aria-pressed={lang === option}
          className={`min-h-9 min-w-11 rounded-full px-3 uppercase transition-colors ${
            lang === option ? 'bg-gold text-ink' : 'text-muted hover:text-cream'
          }`}
        >
          {option === 'kz' ? 'ҚАЗ' : 'РУС'}
        </button>
      ))}
    </div>
  )
}

export function Layout({ children }: { children: ReactNode }) {
  const { t } = useI18n()
  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-xl flex-col px-4">
      <header className="flex items-center justify-between py-3">
        <Link to="/" className="flex items-center gap-2">
          <img src="/logo-sm.webp" alt="" width={40} height={40} className="size-10 rounded-full" />
          <span className="font-display text-xl tracking-wide text-cream">{SHOP.name}</span>
        </Link>
        <LangSwitch />
      </header>

      <main className="flex-1 pb-8">{children}</main>

      <footer className="border-t border-line py-6 text-sm text-muted">
        <p className="text-cream">
          {t('shop.city')}, {t('shop.address')}
        </p>
        <p>
          {t('shop.hours')} · {t('shop.noDaysOff')}
        </p>
        <p>{t('shop.payOnSite')}</p>
        <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1">
          <a href={`tel:${SHOP.phone}`} className="text-gold-light underline-offset-4 hover:underline">
            {SHOP.phoneDisplay}
          </a>
          <a
            href={`https://instagram.com/${SHOP.instagram}`}
            target="_blank"
            rel="noreferrer"
            className="text-gold-light underline-offset-4 hover:underline"
          >
            @{SHOP.instagram}
          </a>
        </div>
      </footer>
    </div>
  )
}

export function Notice({ children, tone = 'muted' }: { children: ReactNode; tone?: 'muted' | 'danger' }) {
  return (
    <p
      className={`rounded-2xl border px-4 py-3 text-sm ${
        tone === 'danger' ? 'border-danger/40 text-danger' : 'border-line text-muted'
      }`}
    >
      {children}
    </p>
  )
}
