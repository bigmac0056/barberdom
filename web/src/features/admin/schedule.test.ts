import { describe, expect, it } from 'vitest'
import { partOfDayRange, summarize, timeOptions, validateDay, wholeDaysRange } from './schedule'

describe('schedule', () => {
  it('варианты времени 09:00 … 01:00 через 30 минут', () => {
    const t = timeOptions()
    expect(t[0]).toBe('09:00')
    expect(t.at(-1)).toBe('01:00')
    expect(t).toContain('00:30')
    expect(t).toHaveLength(33)
  })

  it('валидация дня: ночь после полуночи, пересечения, встык', () => {
    expect(validateDay([{ start: '09:00', end: '01:00' }])).toBeNull()
    expect(validateDay([{ start: '14:00', end: '10:00' }])).toMatch('позже')
    expect(
      validateDay([
        { start: '10:00', end: '14:00' },
        { start: '13:00', end: '18:00' },
      ]),
    ).toBe('Интервалы пересекаются')
    expect(
      validateDay([
        { start: '15:00', end: '20:00' },
        { start: '10:00', end: '15:00' },
      ]),
    ).toBeNull()
  })

  it('сводка группирует одинаковые дни подряд', () => {
    const work = (weekday: number, start: string, end: string) => ({
      weekday,
      start,
      end,
    })
    expect(summarize([1, 2, 3, 4, 5, 6, 7].map((d) => work(d, '09:00', '01:00')))).toBe('Пн–Вс 09:00–01:00')
    expect(
      summarize([
        ...[1, 2, 3, 4, 5].map((d) => work(d, '10:00', '20:00')),
        work(6, '11:00', '14:00'),
        work(6, '15:00', '18:00'),
      ]),
    ).toBe('Пн–Пт 10:00–20:00 · Сб 11:00–14:00, 15:00–18:00 · Вс выходной')
    expect(summarize([])).toBe('Пн–Вс выходной')
  })

  it('диапазоны выходных: целые рабочие дни и часть дня через полночь', () => {
    expect(wholeDaysRange('2027-03-01', '2027-03-03')).toEqual({
      starts_at: '2027-03-01T06:00:00+05:00',
      ends_at: '2027-03-04T06:00:00+05:00',
    })
    expect(partOfDayRange('2027-03-01', '23:00', '01:00')).toEqual({
      starts_at: '2027-03-01T23:00:00+05:00',
      ends_at: '2027-03-02T01:00:00+05:00',
    })
  })
})
