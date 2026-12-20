import { useState, type FormEvent } from 'react'
import { formatPrice } from '../../shared/lib/format'
import { PrimaryButton, Skeleton } from '../../shared/ui/kit'
import { rpcErrorText, useAdminEmployeesFull, useAdminServices, useSaveService, type AdminService } from './api'
import { useAuth } from './auth'
import { Field, Input, Sheet } from './ui'

type Draft = { id?: string; name_ru: string; name_kz: string; duration_min: string; price: string; is_active: boolean }

const empty: Draft = { name_ru: '', name_kz: '', duration_min: '30', price: '', is_active: false }

function ServiceForm({ draft, onClose }: { draft: Draft; onClose: () => void }) {
  const { staff } = useAuth()
  const save = useSaveService()
  const masters = useAdminEmployeesFull()
  const [d, setD] = useState(draft)
  const set = (patch: Partial<Draft>) => setD((prev) => ({ ...prev, ...patch }))
  const duration = Number(d.duration_min)
  const price = Number(d.price)
  const hasMaster = masters.isSuccess && masters.data.some((m) => m.is_active && d.id && m.service_ids.includes(d.id))
  const valid = d.name_ru.trim() && duration > 0 && duration <= 480 && Number.isInteger(price) && price >= 0 && d.price !== ''
    && (!d.is_active || hasMaster)

  function submit(e: FormEvent) {
    e.preventDefault()
    if (!valid || !staff) return
    save.mutate(
      {
        id: d.id,
        shop_id: staff.shop_id,
        name_ru: d.name_ru,
        name_kz: d.name_kz,
        duration_min: duration,
        price,
        is_active: d.is_active,
      },
      { onSuccess: onClose },
    )
  }

  return (
    <Sheet title={d.id ? 'Услуга' : 'Новая услуга'} onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        <Field label="Название (русский)">
          <Input value={d.name_ru} maxLength={80} onChange={(e) => set({ name_ru: e.target.value })} required />
        </Field>
        <Field label="Название (казахский) — если пусто, будет как на русском">
          <Input value={d.name_kz} maxLength={80} onChange={(e) => set({ name_kz: e.target.value })} />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Длительность, мин">
            <Input
              type="number"
              inputMode="numeric"
              min={5}
              max={480}
              step={5}
              value={d.duration_min}
              onChange={(e) => set({ duration_min: e.target.value })}
            />
          </Field>
          <Field label="Цена, ₸">
            <Input
              type="number"
              inputMode="numeric"
              min={0}
              step={100}
              value={d.price}
              onChange={(e) => set({ price: e.target.value })}
            />
          </Field>
        </div>
        <label className="flex min-h-12 items-center gap-3 text-cream">
          <input
            type="checkbox"
            className="size-5"
            checked={d.is_active}
            disabled={!d.is_active && !hasMaster}
            onChange={(e) => set({ is_active: e.target.checked })}
          />
          Показывать клиентам (доступна для записи)
        </label>
        {!hasMaster && (
          <p className="text-xs text-muted">
            {d.id
              ? 'Для публикации назначьте услугу хотя бы одному работающему мастеру в разделе «Мастера».'
              : 'Сначала сохраните черновик. Затем назначьте услугу в разделе «Мастера» и включите показ клиентам.'}
          </p>
        )}
        <p className="text-xs text-muted">
          Удалять услуги нельзя — на них ссылаются старые записи. Чтобы убрать услугу с сайта, снимите галочку.
        </p>
        {save.error && <p className="text-sm text-danger">{rpcErrorText(save.error.message)}</p>}
        <PrimaryButton type="submit" disabled={!valid || save.isPending}>
          {save.isPending ? 'Сохраняем…' : 'Сохранить'}
        </PrimaryButton>
      </form>
    </Sheet>
  )
}

const toDraft = (s: AdminService): Draft => ({
  id: s.id,
  name_ru: s.name_ru,
  name_kz: s.name_kz,
  duration_min: String(s.duration_min),
  price: String(s.price),
  is_active: s.is_active,
})

export function ServicesPage() {
  const services = useAdminServices()
  const [editing, setEditing] = useState<Draft | null>(null)

  return (
    <div className="space-y-4 pb-24">
      <div className="flex items-center justify-between gap-3">
        <h1 className="font-display text-2xl text-cream">Услуги</h1>
        <button
          type="button"
          onClick={() => setEditing(empty)}
          className="min-h-11 rounded-full bg-gold px-5 font-semibold text-ink"
        >
          + Услуга
        </button>
      </div>
      {services.isLoading && <Skeleton rows={5} />}
      {services.isError && <p className="text-sm text-danger">Не удалось загрузить услуги.</p>}
      <ul className="space-y-2">
        {services.data?.map((s) => (
          <li key={s.id}>
            <button
              type="button"
              onClick={() => setEditing(toDraft(s))}
              className={`flex min-h-16 w-full items-center justify-between gap-3 rounded-2xl border border-line bg-coal px-4 py-3 text-left hover:border-gold/60 ${
                s.is_active ? '' : 'opacity-50'
              }`}
            >
              <span>
                <span className="block font-medium text-cream">{s.name_ru}</span>
                <span className="text-sm text-muted">
                  {s.duration_min} мин{s.is_active ? '' : ' · скрыта'}
                </span>
              </span>
              <span className="shrink-0 font-display text-lg text-gold-light lining-nums">{formatPrice(s.price)} ₸</span>
            </button>
          </li>
        ))}
      </ul>
      {editing && <ServiceForm draft={editing} onClose={() => setEditing(null)} />}
    </div>
  )
}
