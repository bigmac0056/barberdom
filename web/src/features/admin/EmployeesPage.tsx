import { useState, type FormEvent } from 'react'
import { formatInstant } from '../../shared/lib/datetime'
import { Avatar, PrimaryButton, Skeleton } from '../../shared/ui/kit'
import {
  appointmentClientName,
  rpcErrorText,
  useAdminEmployeesFull,
  useAdminServices,
  useCreateEmployee,
  useAppointmentsRealtime,
  useEmployeeUpcomingAppointments,
  useToggleEmployeeService,
  useUpdateEmployee,
  useWorkingHours,
  type AdminEmployeeFull,
} from './api'
import { AppointmentSheet } from './AppointmentSheet'
import { summarize } from './schedule'
import { ScheduleSheet, TimeOffSheet } from './ScheduleSheets'
import { Field, Input, Sheet } from './ui'

type Panel = 'main' | 'schedule' | 'timeoff' | 'appointments'

function NewEmployeeForm({ onClose }: { onClose: () => void }) {
  const create = useCreateEmployee()
  const [name, setName] = useState('')
  function submit(e: FormEvent) {
    e.preventDefault()
    if (!name.trim()) return
    create.mutate(name.trim(), { onSuccess: onClose })
  }
  return (
    <Sheet title="Новый мастер" onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        <Field label="Имя (так увидят клиенты)">
          <Input value={name} maxLength={40} onChange={(e) => setName(e.target.value)} autoFocus required />
        </Field>
        <p className="text-xs text-muted">
          Мастер сразу появится на сайте: все услуги и смена 09:00–01:00 каждый день. Услуги, график и выходные можно
          поменять в его карточке.
        </p>
        {create.error && <p className="text-sm text-danger">{rpcErrorText(create.error.message)}</p>}
        <PrimaryButton type="submit" disabled={!name.trim() || create.isPending}>
          {create.isPending ? 'Добавляем…' : 'Добавить мастера'}
        </PrimaryButton>
      </form>
    </Sheet>
  )
}

function EmployeeForm({
  employee,
  scheduleText,
  onPanel,
  onClose,
}: {
  employee: AdminEmployeeFull
  scheduleText: string
  onPanel: (p: Panel) => void
  onClose: () => void
}) {
  const services = useAdminServices()
  const upcoming = useEmployeeUpcomingAppointments(employee.id)
  const update = useUpdateEmployee()
  const toggle = useToggleEmployeeService()
  const [name, setName] = useState(employee.name)
  const error = update.error ?? toggle.error

  return (
    <Sheet title={employee.name} onClose={onClose}>
      <div className="space-y-4">
        <form
          className="flex items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            if (name.trim() && name.trim() !== employee.name)
              update.mutate({ id: employee.id, patch: { name: name.trim() } })
          }}
        >
          <div className="flex-1">
            <Field label="Имя">
              <Input value={name} maxLength={40} onChange={(e) => setName(e.target.value)} />
            </Field>
          </div>
          <button
            type="submit"
            disabled={!name.trim() || name.trim() === employee.name || update.isPending}
            className="min-h-12 rounded-xl border border-gold/60 px-4 text-gold-light disabled:opacity-40"
          >
            Сохранить
          </button>
        </form>

        <label className="flex min-h-12 items-center gap-3 text-cream">
          <input
            type="checkbox"
            className="size-5"
            checked={employee.is_active}
            disabled={update.isPending || (employee.is_active && (!upcoming.data || upcoming.isError || upcoming.data.count > 0))}
            onChange={(e) =>
              update.mutate({
                id: employee.id,
                patch: { is_active: e.target.checked },
              })
            }
          />
          Доступен для новых записей
        </label>
        {!employee.is_active && (
          <p className="-mt-2 text-xs text-muted">
            Мастер скрыт с сайта. Его записи остаются в архивных колонках календаря.
          </p>
        )}

        <div className="grid gap-2">
          <button
            type="button"
            onClick={() => onPanel('appointments')}
            className="min-h-14 rounded-2xl border border-line px-4 py-2 text-left hover:border-gold/60"
          >
            <span className="block font-medium text-cream">
              Активные и будущие записи{upcoming.data ? ` · ${upcoming.data.count}` : ''}
            </span>
            <span className="text-xs text-muted">
              {upcoming.isError
                ? 'Не удалось проверить записи. Откройте список, чтобы попробовать снова.'
                : upcoming.data?.count
                  ? 'Перенесите или отмените их перед отключением мастера.'
                  : 'Проверить записи перед отключением мастера'}
            </span>
          </button>
          <button
            type="button"
            onClick={() => onPanel('schedule')}
            className="min-h-14 rounded-2xl border border-line px-4 py-2 text-left hover:border-gold/60"
          >
            <span className="block font-medium text-cream">График работы →</span>
            <span className="block text-xs text-muted lining-nums">{scheduleText}</span>
          </button>
          <button
            type="button"
            onClick={() => onPanel('timeoff')}
            className="min-h-14 rounded-2xl border border-line px-4 py-2 text-left hover:border-gold/60"
          >
            <span className="block font-medium text-cream">Выходные и отпуска →</span>
            <span className="block text-xs text-muted">Отпуск, больничный, перерыв в конкретный день</span>
          </button>
        </div>

        <div>
          <p className="mb-2 text-sm font-medium text-cream">Какие услуги делает</p>
          <ul className="space-y-1">
            {services.data?.map((s) => {
                const on = employee.service_ids.includes(s.id)
                return (
                  <li key={s.id}>
                    <label className="flex min-h-11 items-center gap-3 rounded-xl px-2 text-cream hover:bg-smoke">
                      <input
                        type="checkbox"
                        className="size-5"
                        checked={on}
                        disabled={toggle.isPending}
                        onChange={() =>
                          toggle.mutate({
                            employeeId: employee.id,
                            serviceId: s.id,
                            on: !on,
                          })
                        }
                      />
                      {s.name_ru}{!s.is_active ? ' · черновик' : ''}
                    </label>
                  </li>
                )
              })}
          </ul>
        </div>
        {error && <p className="text-sm text-danger">{rpcErrorText(error.message)}</p>}
      </div>
    </Sheet>
  )
}

function EmployeeAppointments({
  employee, masters, onClose,
}: { employee: AdminEmployeeFull; masters: AdminEmployeeFull[]; onClose: () => void }) {
  const query = useEmployeeUpcomingAppointments(employee.id)
  const [opened, setOpened] = useState<string | null>(null)
  const appointment = query.data?.appointments.find((a) => a.id === opened)
  if (appointment) {
    return (
      <AppointmentSheet
        key={appointment.id}
        appt={appointment}
        masterName={employee.name}
        employees={masters.filter((e) => e.is_active)}
        canReassign
        onClose={() => setOpened(null)}
      />
    )
  }
  return (
    <Sheet title={`Активные записи: ${employee.name}`} onClose={onClose}>
      {query.isLoading && <Skeleton rows={3} />}
      {query.isError && (
        <p role="alert" className="text-sm text-danger">
          Не удалось проверить записи. <button type="button" onClick={() => query.refetch()} className="underline">Повторить</button>
        </p>
      )}
      {query.data?.count === 0 && <p className="text-sm text-muted">Активных записей нет.</p>}
      {query.data && query.data.count > query.data.appointments.length && (
        <p className="mb-2 text-sm text-muted">Первые {query.data.appointments.length} из {query.data.count}.</p>
      )}
      <ul className="space-y-2">
        {query.data?.appointments.map((a) => (
          <li key={a.id}>
            <button
              type="button"
              onClick={() => setOpened(a.id)}
              className="min-h-12 w-full rounded-xl border border-line px-3 py-2 text-left text-cream"
            >
              {formatInstant(a.starts_at, 'ru')} · {appointmentClientName(a)} · {a.service.name_ru}
            </button>
          </li>
        ))}
      </ul>
    </Sheet>
  )
}

export function EmployeesPage() {
  const employees = useAdminEmployeesFull()
  const hours = useWorkingHours()
  useAppointmentsRealtime()
  const [adding, setAdding] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [panel, setPanel] = useState<Panel>('main')
  const editing = employees.data?.find((e) => e.id === editingId) ?? null
  const hoursOf = (id: string) => (hours.data ?? []).filter((h) => h.employee_id === id)
  const close = () => {
    setEditingId(null)
    setPanel('main')
  }

  return (
    <div className="space-y-4 pb-24">
      <div className="flex items-center justify-between gap-3">
        <h1 className="font-display text-2xl text-cream">Мастера</h1>
        <button
          type="button"
          onClick={() => setAdding(true)}
          className="min-h-11 rounded-full bg-gold px-5 font-semibold text-ink"
        >
          + Мастер
        </button>
      </div>
      {employees.isLoading && <Skeleton rows={3} />}
      {employees.isError && <p className="text-sm text-danger">Не удалось загрузить мастеров.</p>}
      <ul className="space-y-2">
        {employees.data?.map((e) => (
          <li key={e.id}>
            <button
              type="button"
              onClick={() => setEditingId(e.id)}
              className={`flex min-h-16 w-full items-center gap-3 rounded-2xl border border-line bg-coal px-4 py-3 text-left hover:border-gold/60 ${
                e.is_active ? '' : 'opacity-50'
              }`}
            >
              <Avatar name={e.name} />
              <span>
                <span className="block font-medium text-cream">{e.name}</span>
                <span className="text-sm text-muted">
                  {e.service_ids.length} {e.service_ids.length === 1 ? 'услуга' : 'услуг(и)'}
                  {e.is_active ? '' : ' · не работает'}
                </span>
                {hours.data && <span className="block text-xs text-muted lining-nums">{summarize(hoursOf(e.id))}</span>}
              </span>
            </button>
          </li>
        ))}
      </ul>
      {adding && <NewEmployeeForm onClose={() => setAdding(false)} />}
      {editing && panel === 'main' && (
        <EmployeeForm
          employee={editing}
          scheduleText={hours.data ? summarize(hoursOf(editing.id)) : '…'}
          onPanel={setPanel}
          onClose={close}
        />
      )}
      {editing && panel === 'schedule' && hours.data && (
        <ScheduleSheet employee={editing} hours={hoursOf(editing.id)} onClose={() => setPanel('main')} />
      )}
      {editing && panel === 'timeoff' && <TimeOffSheet employee={editing} onClose={() => setPanel('main')} />}
      {editing && panel === 'appointments' && (
        <EmployeeAppointments employee={editing} masters={employees.data ?? []} onClose={() => setPanel('main')} />
      )}
    </div>
  )
}
