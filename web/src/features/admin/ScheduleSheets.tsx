import { useState, type FormEvent } from 'react'
import { formatDayLong, formatInstant } from '../../shared/lib/datetime'
import { PrimaryButton, Skeleton } from '../../shared/ui/kit'
import {
  rpcErrorText,
  useAddTimeOff,
  useDeleteTimeOff,
  useSetWorkingHours,
  useTimeOff,
  type AdminEmployeeFull,
  type WorkingInterval,
} from './api'
import { currentShopDay } from './calendar'
import {
  byWeekday,
  partOfDayRange,
  timeOptions,
  validateDay,
  wholeDaysRange,
  WEEKDAYS,
  type Interval,
} from './schedule'
import { Field, Input, Select, Sheet } from './ui'

const TIMES = timeOptions()

function TimeSelect({ value, onChange, label }: { value: string; onChange: (v: string) => void; label: string }) {
  return (
    <Select value={value} onChange={(e) => onChange(e.target.value)} aria-label={label} className="min-h-11 px-2">
      {TIMES.map((t) => (
        <option key={t} value={t}>
          {t}
        </option>
      ))}
    </Select>
  )
}

export function ScheduleSheet({
  employee,
  hours,
  onClose,
}: {
  employee: AdminEmployeeFull
  hours: WorkingInterval[]
  onClose: () => void
}) {
  const [days, setDays] = useState<Interval[][]>(() => byWeekday(hours))
  const save = useSetWorkingHours()
  const [outside, setOutside] = useState<number | null>(null)
  const errors = days.map(validateDay)
  const hasError = errors.some(Boolean)

  const update = (d: number, fn: (list: Interval[]) => Interval[]) => {
    setOutside(null)
    setDays((prev) => prev.map((list, i) => (i === d ? fn(list) : list)))
  }

  function submit(e: FormEvent) {
    e.preventDefault()
    if (hasError) return
    const payload = days.flatMap((list, i) => list.map((iv) => ({ weekday: i + 1, ...iv })))
    save.mutate({ employeeId: employee.id, hours: payload }, { onSuccess: (n) => (n > 0 ? setOutside(n) : onClose()) })
  }

  return (
    <Sheet title={`График: ${employee.name}`} onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        <p className="text-xs text-muted">
          Клиенты видят свободное время только в рабочие часы. Перерыв — второй интервал в тот же день.
        </p>
        <ul className="space-y-2">
          {days.map((list, d) => (
            <li key={d} className="rounded-2xl border border-line p-3">
              <div className="flex items-center justify-between gap-2">
                <label className="flex min-h-11 items-center gap-3 font-medium text-cream">
                  <input
                    type="checkbox"
                    className="size-5"
                    checked={list.length > 0}
                    onChange={(e) => update(d, () => (e.target.checked ? [{ start: '09:00', end: '01:00' }] : []))}
                  />
                  {WEEKDAYS[d]}
                  {list.length === 0 && <span className="text-sm font-normal text-muted">выходной</span>}
                </label>
                {list.length > 0 && list.length < 3 && (
                  <button
                    type="button"
                    onClick={() => update(d, (l) => [...l, { start: l.at(-1)!.end, end: '01:00' }])}
                    className="min-h-11 rounded-full px-3 text-sm text-gold-light"
                  >
                    + интервал
                  </button>
                )}
              </div>
              {list.map((iv, k) => (
                <div key={k} className="mt-2 flex items-center gap-2">
                  <TimeSelect
                    label={`${WEEKDAYS[d]}: начало`}
                    value={iv.start}
                    onChange={(v) => update(d, (l) => l.map((x, j) => (j === k ? { ...x, start: v } : x)))}
                  />
                  <span className="text-muted">—</span>
                  <TimeSelect
                    label={`${WEEKDAYS[d]}: конец`}
                    value={iv.end}
                    onChange={(v) => update(d, (l) => l.map((x, j) => (j === k ? { ...x, end: v } : x)))}
                  />
                  <button
                    type="button"
                    aria-label="Убрать интервал"
                    onClick={() => update(d, (l) => l.filter((_, j) => j !== k))}
                    className="size-11 shrink-0 rounded-full border border-line text-muted"
                  >
                    ✕
                  </button>
                </div>
              ))}
              {errors[d] && <p className="mt-2 text-sm text-danger">{errors[d]}</p>}
            </li>
          ))}
        </ul>
        <button
          type="button"
          onClick={() => {
            setOutside(null)
            setDays((prev) => prev.map(() => prev[0].map((iv) => ({ ...iv }))))
          }}
          className="min-h-11 w-full rounded-xl border border-line text-sm text-cream"
        >
          Как в понедельник — на все дни
        </button>
        {save.error && <p className="text-sm text-danger">{rpcErrorText(save.error.message)}</p>}
        {outside !== null && (
          <p role="status" className="rounded-xl border border-gold/50 bg-gold/10 px-3 py-2 text-sm text-cream">
            График сохранён. {outside} будущ. запис(и) теперь вне графика — они остались на месте и подсвечены в
            календаре. Перенесите или отмените их вручную.
          </p>
        )}
        {outside === null ? (
          <PrimaryButton type="submit" disabled={hasError || save.isPending}>
            {save.isPending ? 'Сохраняем…' : 'Сохранить график'}
          </PrimaryButton>
        ) : (
          <PrimaryButton type="button" onClick={onClose}>
            Понятно
          </PrimaryButton>
        )}
      </form>
    </Sheet>
  )
}

export function TimeOffSheet({ employee, onClose }: { employee: AdminEmployeeFull; onClose: () => void }) {
  const today = currentShopDay()
  const [nowIso] = useState(() => new Date().toISOString())
  const list = useTimeOff(nowIso, '2100-01-01T00:00:00Z', employee.id)
  const add = useAddTimeOff()
  const del = useDeleteTimeOff()
  const [kind, setKind] = useState<'days' | 'hours'>('days')
  const [from, setFrom] = useState(today)
  const [to, setTo] = useState(today)
  const [start, setStart] = useState('13:00')
  const [end, setEnd] = useState('14:00')
  const [reason, setReason] = useState('')
  const [affected, setAffected] = useState<number | null>(null)

  const formError = kind === 'days' ? (to < from ? 'Дата «по» раньше даты «с»' : null) : validateDay([{ start, end }])

  function submit(e: FormEvent) {
    e.preventDefault()
    if (formError) return
    const range = kind === 'days' ? wholeDaysRange(from, to) : partOfDayRange(from, start, end)
    add.mutate(
      { employee_id: employee.id, ...range, reason: reason.trim() || null },
      {
        onSuccess: (n) => {
          setAffected(n)
          setReason('')
        },
      },
    )
  }

  return (
    <Sheet title={`Выходные: ${employee.name}`} onClose={onClose}>
      <div className="space-y-4">
        <div>
          <p className="mb-2 text-sm font-medium text-cream">Запланировано</p>
          {list.isLoading && <Skeleton rows={2} className="h-12" />}
          {list.data?.length === 0 && <p className="text-sm text-muted">Пока ничего нет.</p>}
          <ul className="space-y-2">
            {list.data?.map((t) => (
              <li key={t.id} className="flex items-center gap-2 rounded-xl border border-line px-3 py-2">
                <div className="min-w-0 flex-1 text-sm">
                  <p className="text-cream lining-nums">
                    {formatInstant(t.starts_at, 'ru')} — {formatInstant(t.ends_at, 'ru')}
                  </p>
                  {t.reason && <p className="truncate text-muted">{t.reason}</p>}
                </div>
                <button
                  type="button"
                  onClick={() => del.mutate(t.id)}
                  disabled={del.isPending}
                  className="min-h-11 shrink-0 rounded-full border border-line px-3 text-sm text-muted hover:text-danger"
                >
                  Удалить
                </button>
              </li>
            ))}
          </ul>
        </div>

        <form onSubmit={submit} className="space-y-3 rounded-2xl border border-line p-3">
          <p className="text-sm font-medium text-cream">Добавить</p>
          <div className="grid grid-cols-2 gap-2">
            {(
              [
                ['days', 'Целые дни'],
                ['hours', 'Часть дня'],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => setKind(k)}
                aria-pressed={kind === k}
                className={`min-h-11 rounded-xl text-sm ${kind === k ? 'bg-gold font-semibold text-ink' : 'border border-line text-cream'}`}
              >
                {label}
              </button>
            ))}
          </div>
          {kind === 'days' ? (
            <div className="grid grid-cols-2 gap-2">
              <Field label="С">
                <Input type="date" value={from} min={today} onChange={(e) => setFrom(e.target.value)} required />
              </Field>
              <Field label="По (включительно)">
                <Input type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} required />
              </Field>
            </div>
          ) : (
            <>
              <Field label="День">
                <Input type="date" value={from} min={today} onChange={(e) => setFrom(e.target.value)} required />
              </Field>
              <div className="flex items-center gap-2">
                <TimeSelect label="С" value={start} onChange={setStart} />
                <span className="text-muted">—</span>
                <TimeSelect label="До" value={end} onChange={setEnd} />
              </div>
            </>
          )}
          <Field label="Причина (видна только персоналу)">
            <Input
              value={reason}
              maxLength={80}
              placeholder="Отпуск, больничный, перерыв…"
              onChange={(e) => setReason(e.target.value)}
            />
          </Field>
          {kind === 'days' && from && (
            <p className="text-xs text-muted">
              {from === to ? formatDayLong(from, 'ru') : `${formatDayLong(from, 'ru')} — ${formatDayLong(to, 'ru')}`}:
              клиенты не смогут записаться к мастеру.
            </p>
          )}
          {formError && <p className="text-sm text-danger">{formError}</p>}
          {add.error && <p className="text-sm text-danger">{rpcErrorText(add.error.message)}</p>}
          {affected !== null && (
            <p
              role="status"
              className={`rounded-xl px-3 py-2 text-sm ${affected > 0 ? 'border border-gold/50 bg-gold/10 text-cream' : 'text-muted'}`}
            >
              Добавлено.
              {affected > 0 &&
                ` На это время уже есть ${affected} активн. запис(и) — они остались и подсвечены в календаре. Перенесите или отмените их.`}
            </p>
          )}
          <PrimaryButton type="submit" disabled={Boolean(formError) || add.isPending}>
            {add.isPending ? 'Добавляем…' : 'Добавить'}
          </PrimaryButton>
        </form>
      </div>
    </Sheet>
  )
}
