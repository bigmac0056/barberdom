import { useEffect, useState } from 'react'
import { formatDayLong, formatInstant, formatTime } from '../../shared/lib/datetime'
import { formatPhone, phoneDigits } from '../../shared/lib/phone'
import { Skeleton } from '../../shared/ui/kit'
import {
  appointmentClientName,
  useAdminEmployees,
  useAppointmentsRealtime,
  useFailedNotifications,
  useRangeAppointments,
  useUpdateAppointment,
  type AdminAppointment,
} from './api'
import { AppointmentSheet } from './AppointmentSheet'
import { useAuth } from './auth'
import { addDays, currentShopDay, dayRange } from './calendar'
import { reminderText, whatsappLink } from './whatsapp'

/** Текущее время, обновляется раз в минуту (закончившиеся записи уходят из списка) */
function useNowIso() {
  const [now, setNow] = useState(() => new Date().toISOString())
  useEffect(() => {
    const id = setInterval(() => setNow(new Date().toISOString()), 60_000)
    return () => clearInterval(id)
  }, [])
  return now
}

/** «Сегодня / Завтра»: открытие чата не означает отправку сообщения. */
export function TodayPage() {
  const { staff, isManager } = useAuth()
  const today = currentShopDay()
  const tomorrow = addDays(today, 1)
  const { from } = dayRange(today)
  const { from: tomorrowFrom, to } = dayRange(tomorrow)
  const appts = useRangeAppointments(from, to)
  const employees = useAdminEmployees()
  const failed = useFailedNotifications(isManager)
  const update = useUpdateAppointment()
  const [openId, setOpenId] = useState<string | null>(null)
  const [reminderDrafts, setReminderDrafts] = useState<Record<string, string>>({})
  useAppointmentsRealtime()

  const masterName = (id: string) => employees.data?.find((e) => e.id === id)?.name ?? ''
  const nowMs = Date.parse(useNowIso())
  const tomorrowStart = Date.parse(tomorrowFrom)
  // Мастер видит только свои записи (RLS), но на всякий случай фильтруем и тут
  const booked = (appts.data ?? []).filter(
    (a) => a.status === 'booked' && Date.parse(a.ends_at) > nowMs && (isManager || a.employee_id === staff?.employee_id),
  )
  const groups: [string, string, AdminAppointment[]][] = [
    ['Сегодня', today, booked.filter((a) => Date.parse(a.starts_at) < tomorrowStart)],
    ['Завтра', tomorrow, booked.filter((a) => Date.parse(a.starts_at) >= tomorrowStart)],
  ]
  const open = appts.data?.find((a) => a.id === openId) ?? null

  const occurrence = (a: AdminAppointment) => `${a.starts_at}/${a.employee_id}`
  const markSent = (a: AdminAppointment) => update.mutate(
    { id: a.id, patch: { reminder_sent_at: new Date().toISOString() }, expected: a },
    { onSuccess: () => setReminderDrafts((drafts) => {
      const rest = { ...drafts }
      delete rest[a.id]
      return rest
    }) },
  )

  return (
    <div className="space-y-6 pb-24">
      {failed.data && failed.data.length > 0 && (
        <section className="rounded-2xl border border-danger/50 bg-danger/10 p-4">
          <p className="font-medium text-cream">⚠ Есть недоставленные уведомления Telegram</p>
          <p className="mt-1 text-xs text-muted">
            Записи есть в календаре. Ниже до 20 последних событий. Если уведомления остаются без попыток отправки,
            проверьте, что обработчик Telegram запущен.
          </p>
          <ul className="mt-2 space-y-1 text-sm">
            {failed.data.map((n) => (
              <li key={n.id} className="text-cream">
                {n.kind === 'new' ? 'Новая запись' : 'Отмена'}: {appointmentClientName(n.appointment)},{' '}
                <span className="lining-nums">{formatInstant(n.appointment.starts_at, 'ru')}</span>
                <span className="block text-xs text-muted">
                  {n.last_error ?? (n.attempts === 0 ? 'Нет попыток отправки' : 'Ожидает отправки')}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
      {failed.isError && <p className="text-sm text-danger">Не удалось проверить уведомления Telegram.</p>}

      {appts.isLoading && <Skeleton rows={4} className="h-16" />}
      {appts.isError && (
        <p className="rounded-2xl border border-danger/40 px-4 py-3 text-sm text-danger">
          Не удалось загрузить записи. Проверьте интернет и обновите страницу.
        </p>
      )}

      {appts.data &&
        groups.map(([label, day, list]) => {
          const left = list.filter((a) => !a.reminder_sent_at).length
          return (
            <section key={label} aria-labelledby={`reminders-${day}`}>
              <div className="mb-2 flex items-baseline justify-between gap-3">
                <h2 id={`reminders-${day}`} className="font-display text-2xl text-cream">
                  {label} <span className="text-base text-muted first-letter:uppercase">{formatDayLong(day, 'ru')}</span>
                </h2>
                {list.length > 0 && (
                  <p className="shrink-0 text-xs text-muted lining-nums">
                    {left ? `не напомнили: ${left}` : 'всем напомнили ✓'}
                  </p>
                )}
              </div>
              {list.length === 0 && <p className="text-sm text-muted">Активных записей нет.</p>}
              <ul className="space-y-2">
                {list.map((a) => {
                  const master = masterName(a.employee_id)
                  const name = appointmentClientName(a)
                  const draftOpened = reminderDrafts[a.id] === occurrence(a)
                  const text = reminderText({
                    clientName: name,
                    service: a.service.name_ru,
                    when: formatInstant(a.starts_at, 'ru'),
                    master,
                  })
                  return (
                    <li
                      key={a.id}
                      className={`flex items-center gap-3 rounded-2xl border bg-coal p-3 ${
                        a.reminder_sent_at ? 'border-line' : 'border-gold/50'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => setOpenId(a.id)}
                        className="min-w-0 flex-1 text-left"
                        aria-label={`Открыть запись: ${formatTime(a.starts_at)} ${name}`}
                      >
                        <p className="text-cream">
                          <span className="font-semibold text-gold-light lining-nums">{formatTime(a.starts_at)}</span>{' '}
                          {name}
                        </p>
                        <p className="truncate text-xs text-muted lining-nums">
                          {a.service.name_ru}
                          {isManager && master ? ` · ${master}` : ''} · {formatPhone(phoneDigits(a.client.phone))}
                        </p>
                        {a.reminder_sent_at && (
                          <p className="text-xs text-emerald-400 lining-nums">
                            ✓ напомнили {formatInstant(a.reminder_sent_at, 'ru')}
                          </p>
                        )}
                      </button>
                      <div className="flex shrink-0 flex-col gap-1">
                        <a
                          href={whatsappLink(a.client.phone, text)}
                          target="_blank"
                          rel="noreferrer"
                          onClick={() => setReminderDrafts((drafts) => ({ ...drafts, [a.id]: occurrence(a) }))}
                          className={`flex min-h-12 items-center rounded-2xl px-3 text-sm font-semibold ${
                            a.reminder_sent_at ? 'border border-[#25D366] text-[#25D366]' : 'bg-[#25D366] text-ink'
                          }`}
                        >
                          {a.reminder_sent_at ? 'Открыть снова' : 'Открыть WhatsApp'}
                        </a>
                        {draftOpened && (
                          <button
                            type="button"
                            disabled={update.isPending}
                            onClick={() => markSent(a)}
                            className="min-h-11 text-xs text-gold-light underline"
                          >
                            Отметить отправленным
                          </button>
                        )}
                      </div>
                    </li>
                  )
                })}
              </ul>
            </section>
          )
        })}
      {update.isError && (
        <p role="alert" className="text-sm text-danger">
          Не удалось отметить напоминание. Проверьте, не изменилась ли запись, и попробуйте ещё раз.
        </p>
      )}

      {open && (
        <AppointmentSheet
          appt={open}
          masterName={masterName(open.employee_id)}
          employees={(employees.data ?? []).filter((e) => e.is_active && (isManager || e.id === staff?.employee_id))}
          canReassign={isManager}
          onClose={() => setOpenId(null)}
        />
      )}
    </div>
  )
}
