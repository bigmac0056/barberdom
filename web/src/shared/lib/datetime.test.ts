import { describe, expect, it } from 'vitest'
import { dayOfMonth, dayPart, formatTime } from './datetime'

describe('datetime', () => {
  it('день месяца не зависит от таймзоны браузера', () => {
    expect(dayOfMonth('2026-12-18')).toBe('18')
  })

  it('время показывается в таймзоне салона (UTC+5)', () => {
    expect(formatTime('2026-12-18T09:00:00Z')).toBe('14:00')
  })

  it('части дня', () => {
    expect(dayPart('09:00', false)).toBe('morning')
    expect(dayPart('12:00', false)).toBe('day')
    expect(dayPart('17:30', false)).toBe('evening')
    expect(dayPart('00:00', true)).toBe('night')
  })
})
