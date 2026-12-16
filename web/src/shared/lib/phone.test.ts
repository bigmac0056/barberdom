import { describe, expect, it } from 'vitest'
import { formatPhone, nextPhoneDigits, phoneDigits } from './phone'

describe('phone', () => {
  it('форматирует частичный и полный ввод', () => {
    expect(formatPhone('')).toBe('')
    expect(formatPhone('70')).toBe('+7 (70')
    expect(formatPhone('701')).toBe('+7 (701)')
    expect(formatPhone('7011')).toBe('+7 (701) 1')
    expect(formatPhone('7011234567')).toBe('+7 (701) 123-45-67')
  })

  it('понимает вставку в разных форматах', () => {
    expect(phoneDigits('8 (701) 123-45-67')).toBe('7011234567')
    expect(phoneDigits('+7 701 123 45 67')).toBe('7011234567')
    expect(nextPhoneDigits('', '87011234567')).toBe('7011234567')
    expect(nextPhoneDigits('', '+77011234567')).toBe('7011234567')
  })

  it('печать по одной цифре через маску', () => {
    let d = ''
    for (const ch of '7011234567') d = nextPhoneDigits(d, formatPhone(d) + ch)
    expect(d).toBe('7011234567')
    // первая цифра 7 не путается с кодом страны
    expect(nextPhoneDigits('', '7')).toBe('7')
  })

  it('посимвольный набор «8 701 …» и «+7 701 …» (как набирают в Казахстане)', () => {
    const typeChars = (s: string) => {
      let d = ''
      for (const ch of s) d = nextPhoneDigits(d, (formatPhone(d) || '') + ch)
      return d
    }
    expect(typeChars('87011234567')).toBe('7011234567')
    expect(typeChars('+77011234567')).toBe('7011234567')
    // лишние цифры после полного номера игнорируются
    expect(typeChars('701123456799')).toBe('7011234567')
  })

  it('Backspace по символу маски стирает цифру', () => {
    expect(nextPhoneDigits('701', '+7 (701')).toBe('70')
    expect(nextPhoneDigits('70112', '+7 (701) 1')).toBe('7011')
    expect(nextPhoneDigits('701123', '+7 (701) 12')).toBe('70112')
  })
})
