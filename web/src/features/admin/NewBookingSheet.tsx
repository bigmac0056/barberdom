import { useState, type FormEvent } from 'react'
import { formatDayLong } from '../../shared/lib/datetime'
import { formatPrice } from '../../shared/lib/format'
import { formatPhone, isPhoneComplete, nextPhoneDigits } from '../../shared/lib/phone'
import { PrimaryButton } from '../../shared/ui/kit'
import { rpcErrorText, useAdminServices, useClientByPhone, useCreateAdminBooking, type AdminEmployee } from './api'
import { localTimeToIso } from './calendar'
import { Field, Input, Select, Sheet } from './ui'

export type NewBookingPreset = { employeeId: string | null; time: string | null }

export function NewBookingSheet({
  day,
  preset,
  employees,
  onClose,
}: {
  day: string
  preset: NewBookingPreset
  employees: AdminEmployee[]
  onClose: () => void
}) {
  const services = useAdminServices()
  const create = useCreateAdminBooking()
  const [employeeId, setEmployeeId] = useState(preset.employeeId ?? employees[0]?.id ?? '')
  const [serviceId, setServiceId] = useState('')
  const [time, setTime] = useState(preset.time ?? '')
  const [phone, setPhone] = useState('')
  const [name, setName] = useState('')
  const [nameTouched, setNameTouched] = useState(false)
  const [comment, setComment] = useState('')

  const active = (services.data ?? []).filter((s) => s.is_active)
  const service = active.find((s) => s.id === serviceId)
  const known = useClientByPhone(isPhoneComplete(phone) ? '+7' + phone : null)

  // Постоянный клиент: имя подставляется по номеру, пока админ сам не начал печатать имя
  const shownName = nameTouched ? name : (known.data?.name ?? name)

  const canSubmit = employeeId && serviceId && /^\d{2}:\d{2}$/.test(time) && isPhoneComplete(phone) && shownName.trim()

  function submit(e: FormEvent) {
    e.preventDefault()
    if (!canSubmit) return
    create.mutate(
      {
        serviceId,
        employeeId,
        startsAt: localTimeToIso(day, time),
        name: shownName.trim(),
        phone: '+7' + phone,
        comment: comment.trim(),
      },
      { onSuccess: onClose },
    )
  }

  return (
    <Sheet title="Новая запись" onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        <p className="text-sm text-muted first-letter:uppercase">{formatDayLong(day, 'ru')}</p>

        <div className="grid grid-cols-2 gap-3">
          <Field label="Мастер">
            <Select value={employeeId} onChange={(e) => setEmployeeId(e.target.value)} disabled={employees.length < 2}>
              {employees.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Время">
            <Input type="time" step={300} value={time} onChange={(e) => setTime(e.target.value)} required />
          </Field>
        </div>

        <Field label="Услуга">
          <Select value={serviceId} onChange={(e) => setServiceId(e.target.value)} required>
            <option value="" disabled>
              Выберите услугу
            </option>
            {active.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name_ru} · {s.duration_min} мин · {formatPrice(s.price)} ₸
              </option>
            ))}
          </Select>
        </Field>

        <Field label="Телефон клиента">
          <Input
            type="tel"
            inputMode="tel"
            placeholder="+7 (7__) ___-__-__"
            value={formatPhone(phone)}
            onChange={(e) => setPhone((p) => nextPhoneDigits(p, e.target.value))}
          />
        </Field>
        {known.data && <p className="-mt-1 text-xs text-gold-light">Постоянный клиент: {known.data.name}</p>}

        <Field label="Имя клиента">
          <Input
            value={shownName}
            maxLength={60}
            onChange={(e) => {
              setName(e.target.value)
              setNameTouched(true)
            }}
          />
        </Field>

        <Field label="Комментарий">
          <Input value={comment} maxLength={300} onChange={(e) => setComment(e.target.value)} placeholder="например: пришёл с улицы" />
        </Field>

        {time && /^0[0-5]/.test(time) && (
          <p className="text-xs text-muted">Время после полуночи — запись на ночь этого рабочего дня.</p>
        )}
        {create.error && <p className="text-sm text-danger">{rpcErrorText(create.error.message)}</p>}

        <PrimaryButton type="submit" disabled={!canSubmit || create.isPending}>
          {create.isPending ? 'Сохраняем…' : service ? `Записать · ${service.duration_min} мин` : 'Записать'}
        </PrimaryButton>
      </form>
    </Sheet>
  )
}
