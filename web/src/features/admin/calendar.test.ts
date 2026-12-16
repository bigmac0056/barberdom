import { describe, expect, it } from 'vitest'
import {
  addDays,
  blockPosition,
  currentShopDay,
  dayRange,
  gridMinutesToTime,
  hourLabels,
  isoToShopDayTime,
  localTimeToIso,
  minutesFromGridStart,
  periodRange,
} from './calendar'
import { whatsappLink } from './whatsapp'

describe('calendar', () => {
  it('рабочий день: до 06:00 ночи — ещё вчерашняя смена', () => {
    expect(currentShopDay(new Date('2026-12-18T10:00:00+05:00'))).toBe('2026-12-18')
    expect(currentShopDay(new Date('2026-12-19T00:30:00+05:00'))).toBe('2026-12-18')
    expect(currentShopDay(new Date('2026-12-19T06:30:00+05:00'))).toBe('2026-12-19')
  })

  it('addDays переходит через месяц и год', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01')
    expect(addDays('2027-03-01', -1)).toBe('2027-02-28')
  })

  it('диапазон запроса покрывает ночь после полуночи', () => {
    expect(dayRange('2026-12-18')).toEqual({
      from: '2026-12-18T06:00:00+05:00',
      to: '2026-12-19T06:00:00+05:00',
    })
  })

  it('позиция блока: 10:00–10:45 → top 72px, height 54px; 00:00 ночью → 15-й час сетки', () => {
    expect(minutesFromGridStart('2026-12-18T05:00:00Z', '2026-12-18')).toBe(60) // 10:00 по Павлодару
    expect(blockPosition('2026-12-18T05:00:00Z', '2026-12-18T05:45:00Z', '2026-12-18')).toEqual({ top: 72, height: 54 })
    expect(minutesFromGridStart('2026-12-18T19:00:00Z', '2026-12-18')).toBe(15 * 60) // 00:00 следующего дня
  })

  it('16 часов сетки с 09:00 до 00:00', () => {
    const h = hourLabels()
    expect(h).toHaveLength(16)
    expect(h[0]).toBe('09:00')
    expect(h.at(-1)).toBe('00:00')
  })

  it('wa.me ссылка: только цифры номера, текст закодирован', () => {
    expect(whatsappLink('+77011234567', 'Привет & пока')).toBe(
      'https://wa.me/77011234567?text=%D0%9F%D1%80%D0%B8%D0%B2%D0%B5%D1%82%20%26%20%D0%BF%D0%BE%D0%BA%D0%B0',
    )
  })
})

describe('время для ручной записи и переноса', () => {
  it('дневное время — тот же день, ночное (00:30) — следующий', () => {
    expect(localTimeToIso('2026-12-18', '14:30')).toBe('2026-12-18T14:30:00+05:00')
    expect(localTimeToIso('2026-12-18', '00:30')).toBe('2026-12-19T00:30:00+05:00')
  })

  it('клик по сетке округляется до 15 минут', () => {
    expect(gridMinutesToTime(0)).toBe('09:00')
    expect(gridMinutesToTime(74)).toBe('10:00')
    expect(gridMinutesToTime(76)).toBe('10:15')
    expect(gridMinutesToTime(15 * 60 + 20)).toBe('00:15')
  })

  it('ISO записи → рабочий день и время (ночная запись относится к предыдущему дню)', () => {
    expect(isoToShopDayTime('2026-12-18T09:00:00Z')).toEqual({
      day: '2026-12-18',
      time: '14:00',
    })
    expect(isoToShopDayTime('2026-12-18T19:30:00Z')).toEqual({
      day: '2026-12-18',
      time: '00:30',
    })
  })
})

describe('periodRange', () => {
  it('сегодня, 7 дней, месяц, прошлый месяц через смену года', () => {
    expect(periodRange('today', '2027-03-10')).toEqual(dayRange('2027-03-10'))
    expect(periodRange('week', '2027-03-10')).toEqual({
      from: '2027-03-04T06:00:00+05:00',
      to: '2027-03-11T06:00:00+05:00',
    })
    expect(periodRange('month', '2027-12-10')).toEqual({
      from: '2027-12-01T06:00:00+05:00',
      to: '2028-01-01T06:00:00+05:00',
    })
    expect(periodRange('prev_month', '2027-01-15')).toEqual({
      from: '2026-12-01T06:00:00+05:00',
      to: '2027-01-01T06:00:00+05:00',
    })
  })
})
