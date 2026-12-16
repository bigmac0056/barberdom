import { describe, expect, it } from 'vitest'
import { buildIcs } from './ics'

describe('buildIcs', () => {
  const ics = buildIcs(
    {
      uid: 'abc',
      start: '2026-12-18T14:00:00Z',
      end: '2026-12-18T15:00:00Z',
      title: 'BarberDom: Стрижка + борода',
      location: 'Павлодар, ул. Уральская 42',
      description: 'Мастер: Адиль; оплата на месте',
      url: 'https://barberdom.pages.dev/b/abc',
    },
    new Date('2026-12-16T00:00:00Z'),
  )

  it('время в UTC и структура VEVENT', () => {
    expect(ics).toContain('DTSTART:20261218T140000Z')
    expect(ics).toContain('DTEND:20261218T150000Z')
    expect(ics).toContain('DTSTAMP:20261216T000000Z')
    expect(ics.startsWith('BEGIN:VCALENDAR\r\n')).toBe(true)
    expect(ics.trimEnd().endsWith('END:VCALENDAR')).toBe(true)
  })

  it('экранирует запятые и точки с запятой', () => {
    expect(ics).toContain('LOCATION:Павлодар\\, ул. Уральская 42')
    expect(ics).toContain('DESCRIPTION:Мастер: Адиль\\; оплата на месте')
  })

  it('напоминание за 2 часа', () => {
    expect(ics).toContain('TRIGGER:-PT2H')
  })
})
