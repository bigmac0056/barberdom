import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { useI18n } from '../../shared/i18n/i18n'
import { dayOfMonth, dayPart, formatDayLong, weekdayShort, type DayPart } from '../../shared/lib/datetime'
import { formatPrice } from '../../shared/lib/format'
import { formatPhone, isPhoneComplete, nextPhoneDigits } from '../../shared/lib/phone'
import { Notice } from '../../shared/ui/Layout'
import { Avatar, ChoiceCard, PrimaryButton, Skeleton, StickyAction } from '../../shared/ui/kit'
import {
  BookingError,
  useAvailableDates,
  useCreateBooking,
  useSlots,
  type CreateBookingInput,
  type Employee,
  type Service,
} from './api'
import { quoteRange, serviceQuote } from './quote'
import type { BookingParams, FlowNotice, useBookingParams } from './useBookingParams'

type Update = ReturnType<typeof useBookingParams>['update']

// ---------------------------------------------------------------------
// Шаг 1 — услуга
// ---------------------------------------------------------------------
export function ServiceStep({
  services,
  employees,
  onPick,
}: {
  services: Service[]
  employees: Employee[]
  onPick: (id: string) => void
}) {
  const { t, pick } = useI18n()
  if (services.length === 0) return <Notice>{t('state.empty')}</Notice>
  const bookable = services.flatMap((service) => {
    const quote = serviceQuote(service, employees)
    return quote ? [{ service, quote }] : []
  })
  if (bookable.length === 0) return <Notice>{t('master.unavailable')}</Notice>
  return (
    <ul className="space-y-2">
      {bookable.map(({ service: s, quote }) => (
        <li key={s.id}>
          <ChoiceCard onClick={() => onPick(s.id)} className="justify-between">
            <span>
              <span className="block font-medium text-cream">{pick(s, 'name')}</span>
              <span className="text-sm text-muted">
                {quoteRange(quote.minDuration, quote.maxDuration)} {t('booking.minutes')}
              </span>
            </span>
            <span className="shrink-0 font-display text-lg text-gold-light lining-nums tabular-nums">
              {quoteRange(quote.minPrice, quote.maxPrice, formatPrice)} {t('booking.currency')}
            </span>
          </ChoiceCard>
        </li>
      ))}
    </ul>
  )
}

// ---------------------------------------------------------------------
// Шаг 2 — мастер
// ---------------------------------------------------------------------
export function MasterStep({ employees, onPick }: { employees: Employee[]; onPick: (id: string) => void }) {
  const { t } = useI18n()
  return (
    <ul className="space-y-2">
      {employees.length > 1 && (
        <li>
          <ChoiceCard onClick={() => onPick('any')}>
            <span
              aria-hidden
              className="flex size-11 shrink-0 items-center justify-center rounded-full bg-gold text-lg text-ink"
            >
              ✦
            </span>
            <span>
              <span className="block font-medium text-cream">{t('master.any')}</span>
              <span className="text-sm text-muted">{t('master.anyHint')}</span>
            </span>
          </ChoiceCard>
        </li>
      )}
      {employees.map((e) => (
        <li key={e.id}>
          <ChoiceCard onClick={() => onPick(e.id)}>
            <Avatar name={e.name} url={e.photo_url} />
            <span>
              <span className="block font-medium text-cream">{e.name}</span>
              <span className="text-sm text-muted">{t('master.barber')}</span>
            </span>
          </ChoiceCard>
        </li>
      ))}
    </ul>
  )
}

// ---------------------------------------------------------------------
// Шаг 3 — дата и время
// ---------------------------------------------------------------------
const PARTS: DayPart[] = ['morning', 'day', 'evening', 'night']

export function TimeStep({
  params,
  employeeId,
  update,
  notice,
}: {
  params: BookingParams
  employeeId: string | null
  update: Update
  notice: FlowNotice
}) {
  const { t, lang } = useI18n()
  const dates = useAvailableDates(params.serviceId!, employeeId)
  const firstFree = dates.data?.find((d) => d.slots > 0)?.day ?? null
  const day = params.day ?? firstFree
  const slots = useSlots(params.serviceId!, day, employeeId)
  const selectedChip = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    selectedChip.current?.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' })
  }, [day])

  const grouped = useMemo(() => {
    const map = new Map<DayPart, typeof slots.data>()
    for (const s of slots.data ?? []) {
      const part = dayPart(s.local_time, s.is_night)
      map.set(part, [...(map.get(part) ?? []), s])
    }
    return map
  }, [slots.data])

  if (dates.isLoading) return <Skeleton rows={3} />
  if (dates.isError) return <Notice tone="danger">{t('state.error')}</Notice>
  if (!firstFree) return <Notice>{t('time.noDays')}</Notice>

  const label = (d: string, i: number) => (i === 0 ? t('time.today') : i === 1 ? t('time.tomorrow') : weekdayShort(d, lang))

  return (
    <div className="space-y-5">
      {notice === 'SLOT_TAKEN' && <Notice tone="danger">{t('error.SLOT_TAKEN')}</Notice>}

      <div className="-mx-4 flex snap-x scroll-px-4 gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none]">
        {dates.data!.map((d, i) => {
          const active = d.day === day
          const disabled = d.slots === 0
          return (
            <button
              key={d.day}
              ref={active ? selectedChip : undefined}
              type="button"
              disabled={disabled}
              aria-pressed={active}
              onClick={() => update({ d: d.day }, { replace: true })}
              className={`flex min-h-16 min-w-16 shrink-0 snap-start flex-col items-center justify-center rounded-2xl border px-2 transition-colors ${
                active
                  ? 'border-gold bg-gold text-ink'
                  : disabled
                    ? 'border-line/50 text-muted/40'
                    : 'border-line bg-coal text-cream hover:border-gold/60'
              }`}
            >
              <span className="text-xs first-letter:uppercase">{label(d.day, i)}</span>
              <span className="font-display text-xl lining-nums">{dayOfMonth(d.day)}</span>
            </button>
          )
        })}
      </div>

      {day && <p className="text-sm text-muted first-letter:uppercase">{formatDayLong(day, lang)}</p>}

      {slots.isLoading && <Skeleton rows={2} className="h-12" />}
      {slots.isError && <Notice tone="danger">{t('state.error')}</Notice>}
      {slots.data?.length === 0 && <Notice>{t('time.noSlots')}</Notice>}

      {PARTS.filter((p) => grouped.get(p)?.length).map((part) => (
        <section key={part}>
          <h3 className="mb-2 text-sm font-semibold tracking-wide text-gold-light uppercase">{t(`time.${part}`)}</h3>
          <div className="grid grid-cols-4 gap-2">
            {grouped.get(part)!.map((s) => (
              <button
                key={s.starts_at}
                type="button"
                onClick={() => update({ d: day, t: s.starts_at })}
                className="min-h-12 rounded-xl border border-line bg-coal text-base font-medium text-cream lining-nums tabular-nums transition-colors hover:border-gold/60 active:bg-gold active:text-ink"
              >
                {s.local_time}
              </button>
            ))}
          </div>
        </section>
      ))}
    </div>
  )
}

// ---------------------------------------------------------------------
// Шаг 4 — контакты
// ---------------------------------------------------------------------
const CONTACT_KEY = 'bd.contact'

function loadContact(): { name: string; phone: string } {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(CONTACT_KEY) ?? 'null')
    if (!saved || typeof saved !== 'object') return { name: '', phone: '' }
    return {
      name: 'name' in saved && typeof saved.name === 'string' ? saved.name : '',
      phone: 'phone' in saved && typeof saved.phone === 'string' ? saved.phone : '',
    }
  } catch {
    return { name: '', phone: '' }
  }
}

export function ContactStep({
  params,
  employeeId,
  update,
}: {
  params: BookingParams
  employeeId: string | null
  update: Update
}) {
  const { t } = useI18n()
  const navigate = useNavigate()
  const [saved] = useState(loadContact)
  const [name, setName] = useState(saved.name)
  const [phone, setPhone] = useState(saved.phone)
  const [comment, setComment] = useState('')
  const [honeypot, setHoneypot] = useState('')
  const create = useCreateBooking()
  // Сохраняем ключ для повторной отправки тех же данных. Контакты не сохраняются ради ключа.
  const attempt = useRef<{ payload: string; requestId: string }>(null)

  const canSubmit = name.trim().length > 0 && isPhoneComplete(phone) && !create.isPending

  function submit(e: FormEvent) {
    e.preventDefault()
    if (!canSubmit || honeypot) return
    const input: Omit<CreateBookingInput, 'requestId'> = {
      serviceId: params.serviceId!,
      startsAt: params.startsAt!,
      employeeId,
      name: name.trim(),
      phone: '+7' + phone,
      comment: comment.trim(),
    }
    const payload = JSON.stringify(input)
    if (attempt.current?.payload !== payload) attempt.current = { payload, requestId: crypto.randomUUID() }
    create.mutate(
      { ...input, requestId: attempt.current.requestId },
      {
        onSuccess: (r) => {
          try {
            localStorage.setItem(CONTACT_KEY, JSON.stringify({ name: input.name, phone }))
          } catch {
            // Автозаполнение необязательно: запись уже создана, подтверждение всё равно показываем.
          }
          navigate(`/b/${r.cancel_token}?new=1`, { replace: true })
        },
        onError: (err) => {
          if (err instanceof BookingError && err.code === 'SLOT_TAKEN') {
            update({ t: null }, { notice: 'SLOT_TAKEN' })
          }
        },
      },
    )
  }

  const errorCode = create.error instanceof BookingError ? create.error.code : create.error ? 'generic' : null

  return (
    <form onSubmit={submit} className="space-y-4" noValidate>
      <label className="block">
        <span className="mb-1 block text-sm text-muted">{t('contacts.name')}</span>
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder={t('contacts.namePlaceholder')}
          autoComplete="given-name"
          maxLength={60}
          className="min-h-14 w-full rounded-2xl border border-line bg-coal px-4 text-lg text-cream placeholder:text-muted/60 focus:border-gold focus:outline-none"
        />
      </label>

      <label className="block">
        <span className="mb-1 block text-sm text-muted">{t('contacts.phone')}</span>
        <input
          value={formatPhone(phone)}
          onChange={(e) => setPhone((prev) => nextPhoneDigits(prev, e.target.value))}
          placeholder="+7 (7__) ___-__-__"
          inputMode="tel"
          type="tel"
          autoComplete="tel"
          className="min-h-14 w-full rounded-2xl border border-line bg-coal px-4 text-lg text-cream lining-nums tabular-nums placeholder:text-muted/60 focus:border-gold focus:outline-none"
        />
      </label>

      <label className="block">
        <span className="mb-1 block text-sm text-muted">{t('contacts.comment')}</span>
        <textarea
          value={comment}
          onChange={(e) => setComment(e.target.value)}
          rows={2}
          maxLength={300}
          className="w-full rounded-2xl border border-line bg-coal px-4 py-3 text-cream focus:border-gold focus:outline-none"
        />
      </label>

      {/* Ловушка для ботов: невидима для людей */}
      <input
        tabIndex={-1}
        autoComplete="off"
        aria-hidden
        value={honeypot}
        onChange={(e) => setHoneypot(e.target.value)}
        className="absolute -left-[9999px] h-0 w-0 opacity-0"
        name="website"
      />

      <p className="text-xs text-muted">{t('contacts.note')}</p>

      {errorCode && errorCode !== 'SLOT_TAKEN' && <Notice tone="danger">{t(`error.${errorCode}`)}</Notice>}

      <StickyAction>
        <PrimaryButton type="submit" disabled={!canSubmit}>
          {create.isPending ? t('contacts.submitting') : t('contacts.submit')}
        </PrimaryButton>
      </StickyAction>
    </form>
  )
}
