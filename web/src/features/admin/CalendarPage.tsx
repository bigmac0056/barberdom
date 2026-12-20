import { useEffect, useMemo, useState } from 'react'
import { formatDayLong, formatTime } from '../../shared/lib/datetime'
import { formatPrice } from '../../shared/lib/format'
import { Skeleton } from '../../shared/ui/kit'
import {
  appointmentClientName,
  useAdminEmployees,
  useAppointmentsRealtime,
  useDayAppointments,
  useTimeOff,
  type AdminAppointment,
  type AdminEmployee,
  type TimeOff,
} from './api'
import { AppointmentSheet } from './AppointmentSheet'
import { NewBookingSheet, type NewBookingPreset } from './NewBookingSheet'
import { useAuth } from './auth'
import {
  addDays,
  blockPosition,
  currentShopDay,
  dayRange,
  GRID_MINUTES,
  gridMinutesToTime,
  hourLabels,
  minutesFromGridStart,
  PX_PER_MIN,
} from './calendar'

const STATUS_STYLE: Record<AdminAppointment['status'], string> = {
  booked: 'border-gold bg-gold/15 text-cream',
  completed: 'border-emerald-500/60 bg-emerald-500/10 text-cream/80',
  no_show: 'border-danger/60 bg-danger/10 text-cream/70 line-through decoration-danger/60',
  cancelled: 'border-line bg-smoke/40 text-muted line-through',
}

function useNowTick() {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 60_000)
    return () => clearInterval(id)
  }, [])
  return now
}

function Column({
  employee,
  appts,
  timeOff,
  day,
  nowMin,
  onOpen,
  onEmpty,
}: {
  employee: AdminEmployee
  appts: AdminAppointment[]
  timeOff: TimeOff[]
  day: string
  nowMin: number | null
  onOpen: (a: AdminAppointment) => void
  onEmpty?: (time: string) => void
}) {
  return (
    <div
      className={`relative min-w-0 flex-1 border-l border-line/60 ${onEmpty ? 'cursor-copy' : ''}`}
      style={{ height: GRID_MINUTES * PX_PER_MIN }}
      title={onEmpty ? 'Нажмите на свободное время, чтобы записать клиента' : undefined}
      onClick={onEmpty ? (e) => {
        // клик по пустому месту колонки → новая запись на это время (кнопки записей его не пропускают)
        const y = e.clientY - e.currentTarget.getBoundingClientRect().top
        onEmpty(gridMinutesToTime(y / PX_PER_MIN))
      } : undefined}
    >
      {/* линии получаса */}
      {Array.from({ length: GRID_MINUTES / 30 }, (_, i) => (
        <div
          key={i}
          className={`absolute inset-x-0 border-t ${i % 2 === 0 ? 'border-line/70' : 'border-line/30 border-dashed'}`}
          style={{ top: i * 30 * PX_PER_MIN }}
        />
      ))}
      {/* выходные и перерывы — штриховка; клик по ним всё равно открывает ручную запись */}
      {timeOff.map((t) => {
        const { top, height } = blockPosition(t.starts_at, t.ends_at, day)
        return (
          <div
            key={t.id}
            className="pointer-events-none absolute inset-x-0 z-0 overflow-hidden bg-[repeating-linear-gradient(135deg,transparent_0_6px,rgb(255_255_255/0.06)_6px_12px)] px-2 py-1 text-[11px] text-muted"
            style={{ top, height }}
          >
            {t.reason || 'Не работает'}
          </div>
        )
      })}
      {nowMin !== null && nowMin >= 0 && nowMin <= GRID_MINUTES && (
        <div className="absolute inset-x-0 z-10 border-t-2 border-danger" style={{ top: nowMin * PX_PER_MIN }} />
      )}
      {appts.map((a) => {
        const { top, height } = blockPosition(a.starts_at, a.ends_at, day)
        const warn = a.out_of_schedule && a.status === 'booked'
        return (
          <button
            key={a.id}
            type="button"
            onClick={(e) => {
              e.stopPropagation()
              onOpen(a)
            }}
            aria-label={`${formatTime(a.starts_at)} ${appointmentClientName(a)}, ${a.service.name_ru}, ${employee.name}${warn ? ', вне графика' : ''}`}
            className={`absolute inset-x-1 z-20 overflow-hidden rounded-lg border-l-4 px-2 py-1 text-left text-xs leading-tight transition-opacity hover:opacity-90 ${STATUS_STYLE[a.status]} ${warn ? 'outline-2 outline-offset-[-2px] outline-danger outline-dashed' : ''}`}
            style={{ top: top + 1, height: height - 2 }}
          >
            <span className="font-semibold lining-nums">
              {formatTime(a.starts_at)}–{formatTime(a.ends_at)}
            </span>{' '}
            <span className="font-medium">{appointmentClientName(a)}</span>
            {warn && <span className="block font-semibold text-danger">⚠ вне графика</span>}
            {height > 40 && <span className="block truncate opacity-80">{a.service.name_ru}</span>}
          </button>
        )
      })}
    </div>
  )
}

export function CalendarPage() {
  const { staff, isManager } = useAuth()
  const [day, setDay] = useState(currentShopDay)
  const [mobileMaster, setMobileMaster] = useState<string | null>(null)
  const [showCancelled, setShowCancelled] = useState(false)
  const [openId, setOpenId] = useState<string | null>(null)
  const [newPreset, setNewPreset] = useState<NewBookingPreset | null>(null)
  const employees = useAdminEmployees()
  const appts = useDayAppointments(day)
  const range = dayRange(day)
  const timeOff = useTimeOff(range.from, range.to)
  useAppointmentsRealtime()
  const now = useNowTick()

  // Неактивные мастера остаются видны в дни, когда у них есть записи.
  // Добавлять новые записи можно только в активные колонки.
  const columns = useMemo(() => {
    const all = employees.data ?? []
    const hasAppointments = new Set((appts.data ?? []).map((a) => a.employee_id))
    return all.filter((e) => (isManager || e.id === staff?.employee_id) && (e.is_active || hasAppointments.has(e.id)))
  }, [employees.data, appts.data, isManager, staff])
  const bookableMasters = columns.filter((e) => e.is_active)

  const visible = (appts.data ?? []).filter((a) => showCancelled || a.status !== 'cancelled')
  const active = (appts.data ?? []).filter((a) => a.status !== 'cancelled')
  const revenue = active.filter((a) => a.status !== 'no_show').reduce((s, a) => s + a.price, 0)
  const isToday = day === currentShopDay(now)
  const nowMin = isToday ? minutesFromGridStart(now.toISOString(), day) : null
  const selectedMobile = columns.find((e) => e.id === mobileMaster)?.id ?? columns[0]?.id ?? null
  const selectedForNew = bookableMasters.find((e) => e.id === selectedMobile)?.id ?? bookableMasters[0]?.id ?? null
  const open = appts.data?.find((a) => a.id === openId) ?? null

  return (
    <div>
      {/* Навигация по дням */}
      <div className="sticky top-0 z-30 -mx-4 border-b border-line bg-ink/95 px-4 py-3 backdrop-blur">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setDay((d) => addDays(d, -1))}
            aria-label="Предыдущий день"
            className="size-11 shrink-0 rounded-full border border-line text-cream"
          >
            ←
          </button>
          <div className="flex-1 text-center">
            <p className="font-display text-lg text-cream first-letter:uppercase">{formatDayLong(day, 'ru')}</p>
            <p className="text-xs text-muted lining-nums">
              {active.length} {plural(active.length, 'запись', 'записи', 'записей')} · {formatPrice(revenue)} ₸
            </p>
          </div>
          <button
            type="button"
            onClick={() => setDay((d) => addDays(d, 1))}
            aria-label="Следующий день"
            className="size-11 shrink-0 rounded-full border border-line text-cream"
          >
            →
          </button>
        </div>
        <div className="mt-2 flex items-center justify-between gap-2 text-sm">
          <button
            type="button"
            onClick={() => setDay(currentShopDay())}
            disabled={isToday}
            className="rounded-full border border-line px-3 py-1.5 text-cream disabled:opacity-40"
          >
            Сегодня
          </button>
          <label className="flex items-center gap-2 text-muted">
            <input type="checkbox" checked={showCancelled} onChange={(e) => setShowCancelled(e.target.checked)} />
            Отменённые
          </label>
        </div>

        {/* На телефоне — вкладки мастеров */}
        {columns.length > 1 && (
          <div className="mt-3 flex gap-2 overflow-x-auto md:hidden">
            {columns.map((e) => {
              const n = active.filter((a) => a.employee_id === e.id).length
              return (
                <button
                  key={e.id}
                  type="button"
                  onClick={() => setMobileMaster(e.id)}
                  className={`shrink-0 rounded-full px-4 py-2 text-sm font-medium ${
                    selectedMobile === e.id ? 'bg-gold text-ink' : 'border border-line text-cream'
                  }`}
                >
                  {e.name}{!e.is_active ? ' (архив)' : ''} · {n}
                </button>
              )
            })}
          </div>
        )}
      </div>

      {(employees.isLoading || appts.isLoading) && (
        <div className="mt-4">
          <Skeleton rows={6} />
        </div>
      )}
      {(employees.isError || appts.isError) && (
        <p className="mt-4 rounded-2xl border border-danger/40 px-4 py-3 text-sm text-danger">
          Не удалось загрузить расписание. Проверьте интернет и обновите страницу.
        </p>
      )}
      {!isManager && columns.length === 0 && staff && (
        <p className="mt-4 text-sm text-muted">Ваш аккаунт не привязан к мастеру. Обратитесь к администратору.</p>
      )}

      {employees.data && appts.data && columns.length > 0 && (
        <div className="mt-2">
          {/* Шапка колонок (десктоп) */}
          <div className="hidden pl-12 md:flex">
            {columns.map((e) => (
              <div key={e.id} className="flex-1 py-2 text-center font-medium text-gold-light">
                  {e.name}{!e.is_active ? ' (архив)' : ''}
              </div>
            ))}
          </div>
          <div className="flex">
            {/* Шкала времени */}
            <div className="relative w-12 shrink-0" style={{ height: GRID_MINUTES * PX_PER_MIN }}>
              {hourLabels().map((h, i) => (
                <span
                  key={h}
                  className="absolute right-2 -translate-y-1/2 text-[11px] text-muted lining-nums"
                  style={{ top: i * 60 * PX_PER_MIN }}
                >
                  {h}
                </span>
              ))}
            </div>
            {columns.map((e) => (
              <div key={e.id} className={`min-w-0 flex-1 ${e.id === selectedMobile ? 'flex' : 'hidden'} md:flex`}>
                <Column
                  employee={e}
                  appts={visible.filter((a) => a.employee_id === e.id)}
                  timeOff={(timeOff.data ?? []).filter((t) => t.employee_id === e.id)}
                  day={day}
                  nowMin={nowMin}
                  onOpen={(a) => setOpenId(a.id)}
                  onEmpty={e.is_active ? (time) => setNewPreset({ employeeId: e.id, time }) : undefined}
                />
              </div>
            ))}
          </div>
          {visible.length === 0 && <p className="mt-4 text-center text-sm text-muted">На этот день записей нет.</p>}
        </div>
      )}

      {bookableMasters.length > 0 && (
        <button
          type="button"
          onClick={() => setNewPreset({ employeeId: selectedForNew, time: null })}
          className="fixed right-4 bottom-[max(1rem,env(safe-area-inset-bottom))] z-40 min-h-14 rounded-full bg-gold px-6 text-lg font-semibold text-ink shadow-xl shadow-black/50"
        >
          + Запись
        </button>
      )}

      {newPreset && bookableMasters.length > 0 && (
        <NewBookingSheet day={day} preset={newPreset} employees={bookableMasters} onClose={() => setNewPreset(null)} />
      )}

      {open && (
        <AppointmentSheet
          appt={open}
          masterName={employees.data?.find((e) => e.id === open.employee_id)?.name ?? ''}
          employees={bookableMasters}
          canReassign={isManager}
          onClose={() => setOpenId(null)}
        />
      )}
    </div>
  )
}

function plural(n: number, one: string, few: string, many: string) {
  const m10 = n % 10
  const m100 = n % 100
  if (m10 === 1 && m100 !== 11) return one
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few
  return many
}
