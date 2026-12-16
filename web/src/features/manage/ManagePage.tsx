import { useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { useI18n } from '../../shared/i18n/i18n'
import { formatInstant, formatTime } from '../../shared/lib/datetime'
import { formatPrice } from '../../shared/lib/format'
import { buildIcs, downloadIcs } from '../../shared/lib/ics'
import { SHOP } from '../../shared/lib/shop'
import { supabase } from '../../shared/lib/supabase'
import { Notice } from '../../shared/ui/Layout'
import { Skeleton } from '../../shared/ui/kit'
import { isValidToken, useBooking, useCancelBooking } from './api'

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-4 border-b border-line/60 py-3 last:border-0">
      <span className="text-sm text-muted">{label}</span>
      <span className="text-right font-medium text-cream">{children}</span>
    </div>
  )
}

export function ManagePage() {
  const { t, lang } = useI18n()
  const { token = '' } = useParams()
  const [sp] = useSearchParams()
  const isNew = sp.get('new') === '1'
  const booking = useBooking(token)
  const cancel = useCancelBooking(token)
  const [confirming, setConfirming] = useState(false)

  if (supabase === null) return <Notice>{t('state.noBackend')}</Notice>
  if (!isValidToken(token) || booking.data === null) {
    return (
      <div className="space-y-4 pt-6">
        <Notice>{t('manage.notFound')}</Notice>
        <Link to="/" className="inline-block text-gold-light underline underline-offset-4">
          {t('nav.home')}
        </Link>
      </div>
    )
  }
  if (booking.isLoading) return <Skeleton rows={4} className="h-12" />
  if (booking.isError) return <Notice tone="danger">{t('state.error')}</Notice>

  const b = booking.data!
  const active = b.status === 'booked'
  const serviceName = lang === 'kz' ? b.service_name_kz : b.service_name_ru

  function addToCalendar() {
    const ics = buildIcs({
      uid: b.id,
      start: b.starts_at,
      end: b.ends_at,
      title: `${SHOP.name}: ${serviceName}`,
      location: `${t('shop.city')}, ${t('shop.address')}`,
      description: `${t('manage.master')}: ${b.employee_name}. ${t('shop.payOnSite')}. ${SHOP.phoneDisplay}`,
      url: window.location.origin + window.location.pathname,
    })
    downloadIcs('barberdom.ics', ics)
  }
  const statusTone = active ? 'text-gold-light' : 'text-muted'

  return (
    <div className="space-y-5 pt-4">
      <header className="text-center">
        {isNew && active && (
          <div
            aria-hidden
            className="mx-auto mb-3 flex size-16 items-center justify-center rounded-full bg-gold text-3xl text-ink"
          >
            ✓
          </div>
        )}
        <h1 className="font-display text-3xl text-cream">
          {isNew && active ? t('manage.success') : t('manage.title')}
        </h1>
        <p className={`mt-1 text-sm ${statusTone}`}>{t(`manage.status.${b.status}`)}</p>
      </header>

      <section className="rounded-2xl border border-line bg-coal px-4">
        <Row label={t('manage.when')}>
          <span className="inline-block first-letter:uppercase lining-nums">
            {formatInstant(b.starts_at, lang)}–{formatTime(b.ends_at)}
          </span>
        </Row>
        <Row label={t('manage.service')}>{serviceName}</Row>
        <Row label={t('manage.master')}>{b.employee_name}</Row>
        <Row label={t('manage.price')}>
          <span className="font-display text-gold-light lining-nums">
            {formatPrice(b.price)} {t('booking.currency')}
          </span>
        </Row>
        <Row label={t('manage.address')}>
          {t('shop.city')}, {t('shop.address')}
        </Row>
      </section>

      {isNew && active && <p className="text-center text-sm text-muted">{t('manage.successHint')}</p>}

      {active && (
        <button
          type="button"
          onClick={addToCalendar}
          className="min-h-12 w-full rounded-2xl border border-gold/60 font-medium text-gold-light hover:bg-smoke"
        >
          {t('manage.addToCalendar')}
        </button>
      )}

      <div className="grid grid-cols-2 gap-2">
        <a
          href={SHOP.mapsUrl}
          target="_blank"
          rel="noreferrer"
          className="flex min-h-12 items-center justify-center rounded-2xl border border-line text-cream hover:border-gold/60"
        >
          {t('nav.route')}
        </a>
        <a
          href={`tel:${SHOP.phone}`}
          className="flex min-h-12 items-center justify-center rounded-2xl border border-line text-cream hover:border-gold/60"
        >
          {t('nav.call')}
        </a>
      </div>

      {active && b.can_cancel && !confirming && (
        <button
          type="button"
          onClick={() => setConfirming(true)}
          className="min-h-12 w-full rounded-2xl text-danger underline-offset-4 hover:underline"
        >
          {t('manage.cancel')}
        </button>
      )}

      {active && b.can_cancel && confirming && (
        <div className="space-y-3 rounded-2xl border border-danger/40 p-4">
          <p className="text-center text-cream">{t('manage.cancelConfirm')}</p>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setConfirming(false)}
              className="min-h-12 rounded-2xl border border-line text-cream"
            >
              {t('manage.cancelNo')}
            </button>
            <button
              type="button"
              disabled={cancel.isPending}
              onClick={() => cancel.mutate(undefined, { onSettled: () => setConfirming(false) })}
              className="min-h-12 rounded-2xl bg-danger font-semibold text-ink disabled:opacity-50"
            >
              {t('manage.cancelYes')}
            </button>
          </div>
        </div>
      )}

      {cancel.isError && (
        <Notice tone="danger">
          {cancel.error.message.includes('TOO_LATE') ? t('manage.cancelTooLate') : t('error.generic')}
        </Notice>
      )}
      {active && !b.can_cancel && <Notice>{t('manage.cancelTooLate')}</Notice>}

      {!active && (
        <Link
          to="/"
          className="flex min-h-14 items-center justify-center rounded-2xl bg-gold text-lg font-semibold text-ink"
        >
          {t('manage.bookAgain')}
        </Link>
      )}
    </div>
  )
}
