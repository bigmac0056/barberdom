// Расчёты для сетки календаря. «День» = рабочий день салона:
// смена 09:00 → 01:00 следующего дня (Asia/Almaty, UTC+5, без перехода на летнее время).

export const SHOP_OFFSET = '+05:00'
export const GRID_START_HOUR = 9 // 09:00
export const GRID_END_HOUR = 25 // 01:00 следующего дня
export const PX_PER_MIN = 1.2 // 15 мин = 18px, 1 час = 72px

/** 'YYYY-MM-DD' сегодняшнего рабочего дня. До 06:00 ночи — ещё вчерашняя смена. */
export function currentShopDay(now = new Date()): string {
  const shifted = new Date(now.getTime() + (5 - 6) * 3600_000) // UTC+5, минус 6 ч «ночного хвоста»
  return shifted.toISOString().slice(0, 10)
}

export function addDays(day: string, n: number): string {
  const d = new Date(`${day}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

/** Границы запроса записей рабочего дня: [день 06:00, след. день 06:00) по времени салона */
export function dayRange(day: string): { from: string; to: string } {
  return {
    from: `${day}T06:00:00${SHOP_OFFSET}`,
    to: `${addDays(day, 1)}T06:00:00${SHOP_OFFSET}`,
  }
}

/** Минуты от начала сетки (09:00 рабочего дня) */
export function minutesFromGridStart(iso: string, day: string): number {
  const start = new Date(`${day}T${String(GRID_START_HOUR).padStart(2, '0')}:00:00${SHOP_OFFSET}`).getTime()
  return Math.round((new Date(iso).getTime() - start) / 60_000)
}

export const GRID_MINUTES = (GRID_END_HOUR - GRID_START_HOUR) * 60

/** Положение блока записи в px (обрезается по границам сетки) */
export function blockPosition(startsAt: string, endsAt: string, day: string) {
  const top = Math.max(0, minutesFromGridStart(startsAt, day))
  const bottom = Math.min(GRID_MINUTES, minutesFromGridStart(endsAt, day))
  return {
    top: top * PX_PER_MIN,
    height: Math.max(bottom - top, 15) * PX_PER_MIN,
  }
}

/** Подписи часов сетки: 09:00 … 00:00 */
export function hourLabels(): string[] {
  return Array.from(
    { length: GRID_END_HOUR - GRID_START_HOUR },
    (_, i) => `${String((GRID_START_HOUR + i) % 24).padStart(2, '0')}:00`,
  )
}

/**
 * Время 'HH:MM' рабочего дня → ISO. Часы до 06:00 — это ночь после полуночи,
 * т.е. следующий календарный день (смена 09:00–01:00).
 */
export function localTimeToIso(day: string, time: string): string {
  const hour = Number(time.slice(0, 2))
  const date = hour < 6 ? addDays(day, 1) : day
  return `${date}T${time}:00${SHOP_OFFSET}`
}

/** Минуты от начала сетки → 'HH:MM', округление вниз до 15 мин */
export function gridMinutesToTime(min: number): string {
  const rounded = Math.max(0, Math.floor(min / 15) * 15)
  const total = GRID_START_HOUR * 60 + rounded
  return `${String(Math.floor(total / 60) % 24).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`
}

/** ISO → рабочий день записи ('YYYY-MM-DD') и время 'HH:MM' по салону */
export function isoToShopDayTime(iso: string): { day: string; time: string } {
  const local = new Date(new Date(iso).getTime() + 5 * 3600_000)
  const time = local.toISOString().slice(11, 16)
  return { day: currentShopDay(new Date(iso)), time }
}

// Периоды статистики
export type PeriodKey = 'today' | 'yesterday' | 'week' | 'month' | 'prev_month'

export const PERIODS: [PeriodKey, string][] = [
  ['today', 'Сегодня'],
  ['yesterday', 'Вчера'],
  ['week', '7 дней'],
  ['month', 'Этот месяц'],
  ['prev_month', 'Прошлый месяц'],
]

/** Период в рабочих днях салона (день = 06:00 → 06:00) */
export function periodRange(key: PeriodKey, today: string): { from: string; to: string } {
  const monthStart = (day: string) => `${day.slice(0, 8)}01`
  const nextMonth = (day: string) => {
    const [y, m] = day.split('-').map(Number)
    return m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, '0')}-01`
  }
  const span = (first: string, lastExclusive: string) => ({
    from: dayRange(first).from,
    to: dayRange(lastExclusive).from,
  })
  switch (key) {
    case 'today':
      return dayRange(today)
    case 'yesterday':
      return dayRange(addDays(today, -1))
    case 'week':
      return span(addDays(today, -6), addDays(today, 1))
    case 'month':
      return span(monthStart(today), nextMonth(today))
    case 'prev_month': {
      const prev = addDays(monthStart(today), -1)
      return span(monthStart(prev), monthStart(today))
    }
  }
}
