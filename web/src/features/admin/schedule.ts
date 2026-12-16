// График мастеров: время в пределах рабочего дня салона 09:00 → 01:00.
// Время до 06:00 — это ночь после полуночи (следующий календарный день).
import type { WorkingInterval } from './api'
import { addDays, localTimeToIso, SHOP_OFFSET } from './calendar'

export const WEEKDAYS = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'] as const // ISO 1..7

/** Варианты времени для выпадающих списков: 09:00, 09:30 … 01:00 */
export function timeOptions(): string[] {
  const out: string[] = []
  for (let m = 9 * 60; m <= 25 * 60; m += 30) {
    out.push(`${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`)
  }
  return out
}

/** 'HH:MM' → минуты рабочего дня (ночь после 00:00 идёт после 23:59) */
export function shopMinutes(t: string): number {
  const m = Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5))
  return m < 6 * 60 ? m + 1440 : m
}

export type Interval = { start: string; end: string }

/** Ошибка в интервалах одного дня или null */
export function validateDay(intervals: Interval[]): string | null {
  const sorted = [...intervals].sort((a, b) => shopMinutes(a.start) - shopMinutes(b.start))
  for (const i of sorted) {
    if (shopMinutes(i.end) <= shopMinutes(i.start)) return `Конец (${i.end}) должен быть позже начала (${i.start})`
  }
  for (let k = 1; k < sorted.length; k++) {
    if (shopMinutes(sorted[k].start) < shopMinutes(sorted[k - 1].end)) return 'Интервалы пересекаются'
  }
  return null
}

/** Интервалы мастера → по дням недели (1..7), отсортированы по времени */
export function byWeekday(hours: WorkingInterval[]): Interval[][] {
  const days: Interval[][] = Array.from({ length: 7 }, () => [])
  for (const h of hours) days[h.weekday - 1].push({ start: h.start, end: h.end })
  for (const d of days) d.sort((a, b) => shopMinutes(a.start) - shopMinutes(b.start))
  return days
}

/** «Пн–Пт 10:00–20:00 · Сб 11:00–18:00 · Вс выходной» */
export function summarize(hours: WorkingInterval[]): string {
  const days = byWeekday(hours)
  const label = (d: Interval[]) => (d.length ? d.map((i) => `${i.start}–${i.end}`).join(', ') : 'выходной')
  const parts: string[] = []
  let from = 0
  for (let k = 1; k <= 7; k++) {
    if (k === 7 || label(days[k]) !== label(days[from])) {
      const name = from === k - 1 ? WEEKDAYS[from] : `${WEEKDAYS[from]}–${WEEKDAYS[k - 1]}`
      parts.push(`${name} ${label(days[from])}`)
      from = k
    }
  }
  return parts.join(' · ')
}

/** Выходные дни целиком: с первого рабочего дня по последний включительно */
export function wholeDaysRange(fromDay: string, toDay: string) {
  return {
    starts_at: `${fromDay}T06:00:00${SHOP_OFFSET}`,
    ends_at: `${addDays(toDay, 1)}T06:00:00${SHOP_OFFSET}`,
  }
}

/** Часть рабочего дня (перерыв, ранний уход) */
export function partOfDayRange(day: string, start: string, end: string) {
  return {
    starts_at: localTimeToIso(day, start),
    ends_at: localTimeToIso(day, end),
  }
}
