import { useEffect, useState } from 'react'
import { formatDayLong, formatInstant, formatTime } from '../../shared/lib/datetime'
import { formatPhone, phoneDigits } from '../../shared/lib/phone'
import { Skeleton } from '../../shared/ui/kit'
import {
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

/** «Сегодня / Завтра»: кому напомнить о записи в WhatsApp. Отметка reminder_sent_at — после нажатия. */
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
  useAppointmentsRealtime()

  const masterName = (id: string) => employees.data?.find((e) => e.id === id)?.name ?? ''
  const nowIso = useNowIso()
  // Мастер видит только свои записи (RLS), но на всякий случай фильтруем и тут
  const booked = (appts.data ?? []).filter(
    (a) => a.status === 'booked' && a.ends_at > nowIso && (isManager || a.employee_id === staff?.employee_id),
  )
  const groups: [string, string, AdminAppointment[]][] = [
    ['Сегодня', today, booked.filter((a) => a.starts_at < tomorrowFrom)],
    ['Завтра', tomorrow, booked.filter((a) => a.starts_at >= tomorrowFrom)],
  ]
  const open = appts.data?.find((a) => a.id === openId) ?? null

  const remind = (a: AdminAppointment) =>
    update.mutate({ id: a.id, patch: { reminder_sent_at: new Date().toISOString() } })

  return (
    <div className="space-y-6 pb-24">
      {failed.data && failed.data.length > 0 && (
        <section className="rounded-2xl border border-danger/50 bg-danger/10 p-4">
          <p className="font-medium text-cream">⚠ Telegram не доставил уведомления: {failed.data.length}</p>
          <p className="mt-1 text-xs text-muted">
            Записи есть в календаре — проверьте их. Причина в последней строке; если бот удалён из группы — добавьте его
            снова.
          </p>
          <ul className="mt-2 space-y-1 text-sm">
            {failed.data.map((n) => (
              <li key={n.id} className="text-cream">
                {n.kind === 'new' ? 'Новая запись' : 'Отмена'}: {n.appointment.client.name},{' '}
                <span className="lining-nums">{formatInstant(n.appointment.starts_at, 'ru')}</span>
                <span className="block text-xs text-muted">{n.last_error}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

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
            <section key={label}>
              <div className="mb-2 flex items-baseline justify-between gap-3">
                <h2 className="font-display text-2xl text-cream">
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
                  const text = reminderText({
                    clientName: a.client.name,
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
                        aria-label={`Открыть запись: ${formatTime(a.starts_at)} ${a.client.name}`}
                      >
                        <p className="text-cream">
                          <span className="font-semibold text-gold-light lining-nums">{formatTime(a.starts_at)}</span>{' '}
                          {a.client.name}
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
                      <a
                        href={whatsappLink(a.client.phone, text)}
                        target="_blank"
                        rel="noreferrer"
                        onClick={() => remind(a)}
                        className={`flex min-h-12 shrink-0 items-center rounded-2xl px-3 text-sm font-semibold ${
                          a.reminder_sent_at ? 'border border-[#25D366] text-[#25D366]' : 'bg-[#25D366] text-ink'
                        }`}
                      >
                        {a.reminder_sent_at ? 'Ещё раз' : 'Напомнить'}
                      </a>
                    </li>
                  )
                })}
              </ul>
            </section>
          )
        })}
      {update.isError && <p className="text-sm text-danger">Не удалось отметить напоминание. Проверьте интернет.</p>}

      {open && (
        <AppointmentSheet
          appt={open}
          masterName={masterName(open.employee_id)}
          employees={(employees.data ?? []).filter((e) => isManager || e.id === staff?.employee_id)}
          canReassign={isManager}
          onClose={() => setOpenId(null)}
        />
      )}
    </div>
  )
}
