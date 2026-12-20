import { useEffect, useState } from 'react'
import { formatInstant, formatTime } from '../../shared/lib/datetime'
import { formatPrice } from '../../shared/lib/format'
import { formatPhone, phoneDigits } from '../../shared/lib/phone'
import {
  appointmentClientName,
  rpcErrorText,
  useMoveBooking,
  useUpdateAppointment,
  type AdminAppointment,
  type AdminEmployee,
  type AppointmentStatus,
} from './api'
import { isoToShopDayTime, localTimeToIso } from './calendar'
import { Field, Input, Select } from './ui'
import { confirmText, reminderText, whatsappLink } from './whatsapp'

export const STATUS_LABEL: Record<AppointmentStatus, string> = {
  booked: 'Записан',
  completed: 'Пришёл',
  no_show: 'Не пришёл',
  cancelled: 'Отменена',
}

export function AppointmentSheet({
  appt,
  masterName,
  employees,
  canReassign,
  onClose,
}: {
  appt: AdminAppointment
  masterName: string
  employees: AdminEmployee[]
  canReassign: boolean
  onClose: () => void
}) {
  const update = useUpdateAppointment()
  const move = useMoveBooking()
  const [confirmCancel, setConfirmCancel] = useState(false)
  const [reminderDraftAt, setReminderDraftAt] = useState<string | null>(null)
  const occurrence = `${appt.starts_at}/${appt.employee_id}`
  const current = isoToShopDayTime(appt.starts_at)
  const [moving, setMoving] = useState(false)
  const [moveDay, setMoveDay] = useState(current.day)
  const [moveTime, setMoveTime] = useState(current.time)
  const [moveEmployee, setMoveEmployee] = useState(appt.employee_id)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const when = `${formatInstant(appt.starts_at, 'ru')}`
  const msg = {
    clientName: appointmentClientName(appt),
    service: appt.service.name_ru,
    when,
    master: masterName,
  }
  const setStatus = (status: AppointmentStatus) =>
    update.mutate({ id: appt.id, patch: { status } }, { onSuccess: () => setConfirmCancel(false) })

  const errorText =
    update.error?.message === 'SLOT_TAKEN'
      ? 'Это время уже занято другой записью — вернуть нельзя.'
      : update.error?.message === 'NO_ACCESS'
        ? 'Нет прав на изменение этой записи.'
        : update.error
          ? 'Не удалось сохранить. Проверьте интернет.'
          : null

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 sm:items-center" onClick={onClose}>
      <div
        role="dialog"
        aria-modal
        aria-label="Запись"
        onClick={(e) => e.stopPropagation()}
        className="max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-t-3xl border border-line bg-coal p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:rounded-3xl"
      >
        <div className="mb-4 flex items-start justify-between gap-3">
          <div>
            <p className="font-display text-2xl text-cream">{msg.clientName}</p>
            <a
              href={`tel:${appt.client.phone}`}
              className="text-gold-light lining-nums underline-offset-4 hover:underline"
            >
              {formatPhone(phoneDigits(appt.client.phone))}
            </a>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть"
            className="size-10 rounded-full border border-line text-muted"
          >
            ✕
          </button>
        </div>

        {appt.out_of_schedule && appt.status === 'booked' && (
          <p className="mb-3 rounded-xl border border-danger/50 bg-danger/10 px-3 py-2 text-sm text-cream">
            ⚠ Запись вне графика мастера (не рабочее время или выходной). Перенесите её или предупредите клиента.
          </p>
        )}

        <dl className="space-y-1 text-sm">
          <div className="flex justify-between gap-3">
            <dt className="text-muted">Когда</dt>
            <dd className="text-right text-cream first-letter:uppercase lining-nums">
              {when}–{formatTime(appt.ends_at)}
            </dd>
          </div>
          <div className="flex justify-between gap-3">
            <dt className="text-muted">Услуга</dt>
            <dd className="text-right text-cream">{appt.service.name_ru}</dd>
          </div>
          <div className="flex justify-between gap-3">
            <dt className="text-muted">Мастер</dt>
            <dd className="text-cream">{masterName}</dd>
          </div>
          <div className="flex justify-between gap-3">
            <dt className="text-muted">Цена</dt>
            <dd className="text-gold-light lining-nums">{formatPrice(appt.price)} ₸</dd>
          </div>
          <div className="flex justify-between gap-3">
            <dt className="text-muted">Статус</dt>
            <dd className="text-cream">{STATUS_LABEL[appt.status]}</dd>
          </div>
          <div className="flex justify-between gap-3">
            <dt className="text-muted">Источник</dt>
            <dd className="text-cream">{appt.source === 'online' ? 'Онлайн-запись' : 'Администратор'}</dd>
          </div>
          {appt.comment && (
            <div className="pt-1">
              <dt className="text-muted">Комментарий клиента</dt>
              <dd className="text-cream">{appt.comment}</dd>
            </div>
          )}
        </dl>

        {appt.status === 'booked' && (
          <div className="mt-5 grid grid-cols-2 gap-2">
            <a
              href={whatsappLink(appt.client.phone, confirmText(msg))}
              target="_blank"
              rel="noreferrer"
              className="flex min-h-12 items-center justify-center rounded-2xl bg-[#25D366] px-2 text-center text-sm font-semibold text-ink"
            >
              WhatsApp: подтвердить
            </a>
            <a
              href={whatsappLink(appt.client.phone, reminderText(msg))}
              target="_blank"
              rel="noreferrer"
              onClick={() => setReminderDraftAt(occurrence)}
              className="flex min-h-12 items-center justify-center rounded-2xl border border-[#25D366] px-2 text-center text-sm font-semibold text-[#25D366]"
            >
              {appt.reminder_sent_at ? 'WhatsApp: открыть снова' : 'WhatsApp: напомнить'}
            </a>
            {reminderDraftAt === occurrence && (
              <button
                type="button"
                disabled={update.isPending}
                onClick={() => update.mutate(
                  { id: appt.id, patch: { reminder_sent_at: new Date().toISOString() }, expected: appt },
                  { onSuccess: () => setReminderDraftAt(null) },
                )}
                className="col-span-2 min-h-11 rounded-xl border border-gold/60 text-sm text-gold-light"
              >
                Отметить отправленным
              </button>
            )}
          </div>
        )}
        {appt.reminder_sent_at && (
          <p className="mt-2 text-xs text-muted">
            Напоминание отправлено: {formatInstant(appt.reminder_sent_at, 'ru')}
          </p>
        )}

        <div className="mt-5 space-y-2">
          {appt.status === 'booked' && moving && (
            <form
              className="space-y-3 rounded-2xl border border-gold/40 p-3"
              onSubmit={(e) => {
                e.preventDefault()
                move.mutate(
                  {
                    id: appt.id,
                    startsAt: localTimeToIso(moveDay, moveTime),
                    employeeId: moveEmployee !== appt.employee_id ? moveEmployee : null,
                  },
                  { onSuccess: () => setMoving(false) },
                )
              }}
            >
              <p className="text-sm font-medium text-cream">Перенести запись</p>
              <div className="grid grid-cols-2 gap-2">
                <Field label="День">
                  <Input type="date" value={moveDay} onChange={(e) => setMoveDay(e.target.value)} required />
                </Field>
                <Field label="Время">
                  <Input
                    type="time"
                    step={300}
                    value={moveTime}
                    onChange={(e) => setMoveTime(e.target.value)}
                    required
                  />
                </Field>
              </div>
              {canReassign && (employees.length > 1 || (employees.length > 0 && employees[0].id !== appt.employee_id)) && (
                <Field label="Мастер">
                  <Select value={moveEmployee} onChange={(e) => setMoveEmployee(e.target.value)}>
                    {!employees.some((e) => e.id === appt.employee_id) && (
                      <option value={appt.employee_id}>{masterName || 'Текущий мастер'} (архив)</option>
                    )}
                    {employees.map((e) => (
                      <option key={e.id} value={e.id}>
                        {e.name}
                      </option>
                    ))}
                  </Select>
                </Field>
              )}
              {move.error && <p className="text-sm text-danger">{rpcErrorText(move.error.message)}</p>}
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setMoving(false)}
                  className="min-h-12 rounded-2xl border border-line text-cream"
                >
                  Назад
                </button>
                <button
                  type="submit"
                  disabled={move.isPending}
                  className="min-h-12 rounded-2xl bg-gold font-semibold text-ink disabled:opacity-50"
                >
                  {move.isPending ? 'Переносим…' : 'Перенести'}
                </button>
              </div>
              <p className="text-xs text-muted">После переноса отправьте клиенту новое время в WhatsApp.</p>
            </form>
          )}
          {appt.status === 'booked' && !confirmCancel && !moving && (
            <>
              <button
                type="button"
                onClick={() => setMoving(true)}
                className="min-h-12 w-full rounded-2xl border border-gold/60 text-gold-light"
              >
                Перенести
              </button>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={update.isPending}
                  onClick={() => setStatus('completed')}
                  className="min-h-12 rounded-2xl bg-gold font-semibold text-ink disabled:opacity-50"
                >
                  Пришёл ✓
                </button>
                <button
                  type="button"
                  disabled={update.isPending}
                  onClick={() => setStatus('no_show')}
                  className="min-h-12 rounded-2xl border border-line text-cream disabled:opacity-50"
                >
                  Не пришёл
                </button>
              </div>
              <button
                type="button"
                onClick={() => setConfirmCancel(true)}
                className="min-h-12 w-full rounded-2xl text-danger hover:underline"
              >
                Отменить запись
              </button>
            </>
          )}
          {confirmCancel && (
            <div className="grid grid-cols-2 gap-2 rounded-2xl border border-danger/40 p-3">
              <p className="col-span-2 text-center text-sm text-cream">Отменить запись? Время освободится.</p>
              <button
                type="button"
                onClick={() => setConfirmCancel(false)}
                className="min-h-12 rounded-2xl border border-line text-cream"
              >
                Нет
              </button>
              <button
                type="button"
                disabled={update.isPending}
                onClick={() => setStatus('cancelled')}
                className="min-h-12 rounded-2xl bg-danger font-semibold text-ink disabled:opacity-50"
              >
                Да, отменить
              </button>
            </div>
          )}
          {appt.status !== 'booked' && (
            <button
              type="button"
              disabled={update.isPending}
              onClick={() => setStatus('booked')}
              className="min-h-12 w-full rounded-2xl border border-line text-cream disabled:opacity-50"
            >
              Вернуть в «Записан»
            </button>
          )}
          {errorText && <p className="text-sm text-danger">{errorText}</p>}
        </div>
      </div>
    </div>
  )
}
