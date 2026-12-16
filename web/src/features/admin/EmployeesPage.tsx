import { useState, type FormEvent } from 'react'
import { Avatar, PrimaryButton, Skeleton } from '../../shared/ui/kit'
import {
  rpcErrorText,
  useAdminEmployeesFull,
  useAdminServices,
  useCreateEmployee,
  useToggleEmployeeService,
  useUpdateEmployee,
  type AdminEmployeeFull,
} from './api'
import { Field, Input, Sheet } from './ui'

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
          Мастер сразу появится на сайте: все услуги и смена 09:00–01:00 каждый день. Услуги можно поменять ниже, график — на
          следующем этапе.
        </p>
        {create.error && <p className="text-sm text-danger">{rpcErrorText(create.error.message)}</p>}
        <PrimaryButton type="submit" disabled={!name.trim() || create.isPending}>
          {create.isPending ? 'Добавляем…' : 'Добавить мастера'}
        </PrimaryButton>
      </form>
    </Sheet>
  )
}

function EmployeeForm({ employee, onClose }: { employee: AdminEmployeeFull; onClose: () => void }) {
  const services = useAdminServices()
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
            if (name.trim() && name.trim() !== employee.name) update.mutate({ id: employee.id, patch: { name: name.trim() } })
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
            onChange={(e) => update.mutate({ id: employee.id, patch: { is_active: e.target.checked } })}
          />
          Работает (виден клиентам и в календаре)
        </label>
        {!employee.is_active && (
          <p className="-mt-2 text-xs text-muted">
            Мастер скрыт. Его старые записи сохраняются, новые к нему не создаются.
          </p>
        )}

        <div>
          <p className="mb-2 text-sm font-medium text-cream">Какие услуги делает</p>
          <ul className="space-y-1">
            {services.data
              ?.filter((s) => s.is_active)
              .map((s) => {
                const on = employee.service_ids.includes(s.id)
                return (
                  <li key={s.id}>
                    <label className="flex min-h-11 items-center gap-3 rounded-xl px-2 text-cream hover:bg-smoke">
                      <input
                        type="checkbox"
                        className="size-5"
                        checked={on}
                        disabled={toggle.isPending}
                        onChange={() => toggle.mutate({ employeeId: employee.id, serviceId: s.id, on: !on })}
                      />
                      {s.name_ru}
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

export function EmployeesPage() {
  const employees = useAdminEmployeesFull()
  const [adding, setAdding] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const editing = employees.data?.find((e) => e.id === editingId) ?? null

  return (
    <div className="space-y-4 pb-24">
      <div className="flex items-center justify-between gap-3">
        <h1 className="font-display text-2xl text-cream">Мастера</h1>
        <button type="button" onClick={() => setAdding(true)} className="min-h-11 rounded-full bg-gold px-5 font-semibold text-ink">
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
              </span>
            </button>
          </li>
        ))}
      </ul>
      {adding && <NewEmployeeForm onClose={() => setAdding(false)} />}
      {editing && <EmployeeForm employee={editing} onClose={() => setEditingId(null)} />}
    </div>
  )
}
