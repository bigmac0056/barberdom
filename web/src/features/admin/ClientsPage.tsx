import { useEffect, useState } from 'react'
import { formatInstant } from '../../shared/lib/datetime'
import { formatPrice } from '../../shared/lib/format'
import { formatPhone, phoneDigits } from '../../shared/lib/phone'
import { Avatar, Skeleton } from '../../shared/ui/kit'
import { rpcErrorText, useClientHistory, useClients, useUpdateClient, type ClientRow } from './api'
import { STATUS_LABEL } from './AppointmentSheet'
import { useAuth } from './auth'
import { whatsappLink } from './whatsapp'
import { Field, Input, Sheet } from './ui'

function useDebounced<T>(value: T, ms = 300) {
  const [v, setV] = useState(value)
  useEffect(() => {
    const id = setTimeout(() => setV(value), ms)
    return () => clearTimeout(id)
  }, [value, ms])
  return v
}

const shortDate = (iso: string) =>
  new Intl.DateTimeFormat('ru-RU', {
    day: 'numeric',
    month: 'short',
    timeZone: 'Asia/Almaty',
  }).format(new Date(iso))

function ClientSheet({ client, onClose }: { client: ClientRow; onClose: () => void }) {
  const { isManager } = useAuth()
  const history = useClientHistory(client.id)
  const update = useUpdateClient()
  const [name, setName] = useState(client.name)
  const [notes, setNotes] = useState(client.notes ?? '')
  const dirty = name.trim() !== client.name || notes.trim() !== (client.notes ?? '')

  return (
    <Sheet title={client.name} onClose={onClose}>
      <div className="space-y-4">
        <div className="flex flex-wrap gap-2">
          <a
            href={`tel:${client.phone}`}
            className="min-h-11 rounded-full border border-line px-4 py-2.5 text-sm text-cream lining-nums"
          >
            📞 {formatPhone(phoneDigits(client.phone))}
          </a>
          <a
            href={whatsappLink(client.phone, `Здравствуйте, ${client.name}! `)}
            target="_blank"
            rel="noreferrer"
            className="min-h-11 rounded-full border border-line px-4 py-2.5 text-sm text-cream"
          >
            WhatsApp
          </a>
        </div>

        <div className="grid grid-cols-3 gap-2 text-center">
          {[
            ['Визитов', String(client.visits)],
            ['Не пришёл', String(client.no_shows)],
            ['Оплачено', `${formatPrice(client.total_spent)} ₸`],
          ].map(([label, value]) => (
            <div key={label} className="rounded-xl border border-line px-2 py-2">
              <p className="font-display text-lg text-cream lining-nums">{value}</p>
              <p className="text-xs text-muted">{label}</p>
            </div>
          ))}
        </div>

        {isManager && (
          <form
            className="space-y-2"
            onSubmit={(e) => {
              e.preventDefault()
              if (name.trim())
                update.mutate({
                  id: client.id,
                  patch: { name: name.trim(), notes: notes.trim() || null },
                })
            }}
          >
            <Field label="Имя">
              <Input value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
            </Field>
            <Field label="Заметка (видна только персоналу)">
              <textarea
                value={notes}
                maxLength={500}
                rows={2}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Например: любит покороче, аллергия на…"
                className="w-full rounded-xl border border-line bg-ink px-3 py-2 text-cream focus:border-gold focus:outline-none"
              />
            </Field>
            {update.error && <p className="text-sm text-danger">{rpcErrorText(update.error.message)}</p>}
            {update.isSuccess && !dirty && <p className="text-sm text-muted">Сохранено.</p>}
            <button
              type="submit"
              disabled={!dirty || !name.trim() || update.isPending}
              className="min-h-11 w-full rounded-xl border border-gold/60 text-gold-light disabled:opacity-40"
            >
              Сохранить
            </button>
          </form>
        )}
        {!isManager && client.notes && (
          <p className="rounded-xl border border-line px-3 py-2 text-sm text-cream">{client.notes}</p>
        )}

        <div>
          <p className="mb-2 text-sm font-medium text-cream">История</p>
          {history.isLoading && <Skeleton rows={3} className="h-12" />}
          <ul className="space-y-1">
            {history.data?.map((v) => (
              <li
                key={v.id}
                className="flex items-start justify-between gap-3 rounded-xl px-2 py-2 text-sm odd:bg-smoke/40"
              >
                <div className="min-w-0">
                  <p className="text-cream first-letter:uppercase lining-nums">{formatInstant(v.starts_at, 'ru')}</p>
                  <p className="truncate text-muted">
                    {v.service.name_ru} · {v.employee.name}
                  </p>
                </div>
                <div className="shrink-0 text-right">
                  <p className="text-cream lining-nums">{formatPrice(v.price)} ₸</p>
                  <p className={v.status === 'no_show' || v.status === 'cancelled' ? 'text-danger' : 'text-muted'}>
                    {STATUS_LABEL[v.status]}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </Sheet>
  )
}

export function ClientsPage() {
  const [search, setSearch] = useState('')
  const q = useDebounced(search.trim())
  const clients = useClients(q)
  const [openId, setOpenId] = useState<string | null>(null)
  const open = clients.data?.find((c) => c.id === openId) ?? null

  return (
    <div className="space-y-4 pb-24">
      <div className="flex items-center justify-between gap-3">
        <h1 className="font-display text-2xl text-cream">Клиенты</h1>
        {clients.data && <span className="text-sm text-muted lining-nums">{clients.data.length}</span>}
      </div>
      <Input
        type="search"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        placeholder="Имя или часть номера"
        aria-label="Поиск клиента"
      />
      {clients.isLoading && <Skeleton rows={5} />}
      {clients.isError && <p className="text-sm text-danger">Не удалось загрузить клиентов.</p>}
      {clients.data?.length === 0 && (
        <p className="text-sm text-muted">{q ? 'Никого не нашли.' : 'Клиенты появятся после первых записей.'}</p>
      )}
      <ul className="space-y-2">
        {clients.data?.map((c) => (
          <li key={c.id}>
            <button
              type="button"
              onClick={() => setOpenId(c.id)}
              className="flex min-h-16 w-full items-center gap-3 rounded-2xl border border-line bg-coal px-4 py-3 text-left hover:border-gold/60"
            >
              <Avatar name={c.name} />
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium text-cream">{c.name}</span>
                <span className="block text-sm text-muted lining-nums">{formatPhone(phoneDigits(c.phone))}</span>
              </span>
              <span className="shrink-0 text-right text-xs text-muted lining-nums">
                <span className="block text-sm text-cream">
                  {c.visits} {c.visits === 1 ? 'визит' : 'виз.'}
                </span>
                {c.next_visit ? (
                  <span className="block text-gold-light">запись {shortDate(c.next_visit)}</span>
                ) : (
                  c.last_visit && <span className="block">был {shortDate(c.last_visit)}</span>
                )}
                {c.no_shows > 0 && <span className="block text-danger">не пришёл: {c.no_shows}</span>}
              </span>
            </button>
          </li>
        ))}
      </ul>
      {open && <ClientSheet client={open} onClose={() => setOpenId(null)} />}
    </div>
  )
}
