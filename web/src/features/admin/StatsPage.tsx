import { useState } from 'react'
import { formatPrice } from '../../shared/lib/format'
import { Skeleton } from '../../shared/ui/kit'
import { useStats } from './api'
import { useAuth } from './auth'
import { currentShopDay, periodRange, PERIODS, type PeriodKey } from './calendar'

function Tile({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-2xl border border-line bg-coal px-4 py-3">
      <p className="text-xs text-muted">{label}</p>
      <p className="font-display text-2xl text-cream lining-nums">{value}</p>
      {hint && <p className="text-xs text-muted lining-nums">{hint}</p>}
    </div>
  )
}

const pct = (part: number, whole: number) => (whole > 0 ? `${Math.round((part / whole) * 100)}%` : '—')

export function StatsPage() {
  const { isManager } = useAuth()
  const [period, setPeriod] = useState<PeriodKey>('today')
  const { from, to } = periodRange(period, currentShopDay())
  const stats = useStats(from, to)
  const s = stats.data
  const finished = s ? s.completed + s.no_show : 0

  return (
    <div className="space-y-4 pb-24">
      <h1 className="font-display text-2xl text-cream">{isManager ? 'Статистика' : 'Моя статистика'}</h1>
      <div className="-mx-4 flex gap-2 overflow-x-auto px-4" role="group" aria-label="Период">
        {PERIODS.map(([k, label]) => (
          <button
            key={k}
            type="button"
            aria-pressed={period === k}
            onClick={() => setPeriod(k)}
            className={`min-h-11 shrink-0 rounded-full px-4 text-sm font-medium ${
              period === k ? 'bg-gold text-ink' : 'border border-line text-cream'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {stats.isLoading && <Skeleton rows={4} className="h-20" />}
      {stats.isError && <p className="text-sm text-danger">Не удалось загрузить статистику.</p>}

      {s && (
        <>
          <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
            <Tile
              label="Выручка (пришли)"
              value={`${formatPrice(s.revenue)} ₸`}
              hint={s.expected ? `ещё ожидается ${formatPrice(s.expected)} ₸` : undefined}
            />
            <Tile label="Записей" value={String(s.total)} hint={`онлайн ${s.online} · вручную ${s.admin}`} />
            <Tile
              label="Пришли"
              value={String(s.completed)}
              hint={finished ? `${pct(s.completed, finished)} от прошедших` : undefined}
            />
            <Tile
              label="Не пришли"
              value={String(s.no_show)}
              hint={finished ? `${pct(s.no_show, finished)} от прошедших` : undefined}
            />
            <Tile label="Отменили" value={String(s.cancelled)} />
            <Tile label="Ещё впереди" value={String(s.booked)} hint="статус «записан»" />
            <Tile label="Новых клиентов" value={String(s.new_clients)} hint="первый визит в этот период" />
            <Tile
              label="Средний чек"
              value={s.completed ? `${formatPrice(Math.round(s.revenue / s.completed))} ₸` : '—'}
            />
          </div>

          {s.booked > 0 && period !== 'today' && (
            <p className="text-xs text-muted">
              Прошедшие записи со статусом «записан» стоит отметить «Пришёл» или «Не пришёл» в календаре — иначе они не
              попадут в выручку.
            </p>
          )}

          {s.by_employee.length > 0 && (
            <section>
              <h2 className="mb-2 text-sm font-medium text-cream">По мастерам</h2>
              <div className="overflow-x-auto rounded-2xl border border-line">
                <table className="w-full text-sm lining-nums">
                  <thead className="text-xs text-muted">
                    <tr className="border-b border-line">
                      <th className="px-3 py-2 text-left font-normal">Мастер</th>
                      <th className="px-3 py-2 text-right font-normal">Записей</th>
                      <th className="px-3 py-2 text-right font-normal">Пришли</th>
                      <th className="px-3 py-2 text-right font-normal">Не пришли</th>
                      <th className="px-3 py-2 text-right font-normal">Выручка</th>
                    </tr>
                  </thead>
                  <tbody>
                    {s.by_employee.map((e) => (
                      <tr key={e.employee_id} className="border-b border-line/50 last:border-0">
                        <td className="px-3 py-2 text-cream">{e.name}</td>
                        <td className="px-3 py-2 text-right text-cream">{e.total}</td>
                        <td className="px-3 py-2 text-right text-cream">{e.completed}</td>
                        <td className="px-3 py-2 text-right text-cream">{e.no_show}</td>
                        <td className="px-3 py-2 text-right text-cream">{formatPrice(e.revenue)} ₸</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {s.by_service.length > 0 && (
            <section>
              <h2 className="mb-2 text-sm font-medium text-cream">Популярные услуги</h2>
              <ul className="space-y-1 rounded-2xl border border-line p-2">
                {s.by_service.map((x) => (
                  <li key={x.name} className="flex items-center justify-between gap-3 px-2 py-1.5 text-sm">
                    <span className="text-cream">{x.name}</span>
                    <span className="shrink-0 text-muted lining-nums">
                      {x.count} · {formatPrice(x.revenue)} ₸
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {s.total === 0 && s.cancelled === 0 && <p className="text-sm text-muted">За этот период записей нет.</p>}
        </>
      )}
    </div>
  )
}
