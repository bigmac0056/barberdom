import type { Lang } from '../i18n/i18n'

export const SHOP_TZ = 'Asia/Almaty'

const locale = (lang: Lang) => (lang === 'kz' ? 'kk-KZ' : 'ru-RU')

/** 'YYYY-MM-DD' → Date в полночь UTC (чтобы день недели не «уехал» из-за таймзоны браузера) */
const utcDate = (day: string) => new Date(`${day}T00:00:00Z`)

export function weekdayShort(day: string, lang: Lang) {
  return new Intl.DateTimeFormat(locale(lang), { weekday: 'short', timeZone: 'UTC' }).format(utcDate(day))
}

export function dayOfMonth(day: string) {
  return String(utcDate(day).getUTCDate())
}

/** «ср, 18 декабря» */
export function formatDayLong(day: string, lang: Lang) {
  return new Intl.DateTimeFormat(locale(lang), {
    weekday: 'short',
    day: 'numeric',
    month: 'long',
    timeZone: 'UTC',
  }).format(utcDate(day))
}

/** Дата и время момента в таймзоне салона: «ср, 18 декабря, 14:00» */
export function formatInstant(iso: string, lang: Lang) {
  return new Intl.DateTimeFormat(locale(lang), {
    weekday: 'short',
    day: 'numeric',
    month: 'long',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: SHOP_TZ,
  }).format(new Date(iso))
}

export function formatTime(iso: string) {
  return new Intl.DateTimeFormat('ru-RU', { hour: '2-digit', minute: '2-digit', timeZone: SHOP_TZ }).format(
    new Date(iso),
  )
}

export type DayPart = 'morning' | 'day' | 'evening' | 'night'

/** '09:30' → morning; ночные (после 00:00) помечены сервером флагом is_night */
export function dayPart(localTime: string, isNight: boolean): DayPart {
  if (isNight) return 'night'
  const hour = Number(localTime.slice(0, 2))
  if (hour < 12) return 'morning'
  if (hour < 17) return 'day'
  return 'evening'
}
