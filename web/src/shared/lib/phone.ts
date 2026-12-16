/** Достаёт 10 значащих цифр номера (без +7/8) из любого ввода */
export function phoneDigits(input: string): string {
  let d = input.replace(/\D/g, '')
  if (d.length === 11 && (d[0] === '7' || d[0] === '8')) d = d.slice(1)
  return d.slice(0, 10)
}

/** «7011234567» → «+7 (701) 123-45-67» (частичный ввод тоже форматирует) */
export function formatPhone(digits: string): string {
  const d = digits.slice(0, 10)
  if (!d) return ''
  let out = '+7 (' + d.slice(0, 3)
  if (d.length >= 3) out += ')'
  if (d.length > 3) out += ' ' + d.slice(3, 6)
  if (d.length > 6) out += '-' + d.slice(6, 8)
  if (d.length > 8) out += '-' + d.slice(8, 10)
  return out
}

/**
 * Обработчик ввода в маске: учитывает, что «+7» — префикс, а не цифра номера,
 * и что Backspace по символу маски («)», «-») должен стирать цифру.
 */
export function nextPhoneDigits(prevDigits: string, rawValue: string): string {
  const raw = rawValue.trim()
  // вставка целого номера: «8 701 …», «+7701…», «7701…»
  const all = raw.replace(/\D/g, '')
  let next: string
  if (raw.startsWith('+7')) {
    next = all.slice(1)
    // 11-я цифра: человек набрал номер вместе с кодом страны («7 701 …» / «8 701 …») —
    // первая цифра была кодом. Номера KZ начинаются на 7, РФ — на 9.
    if (next.length > 10 && /^[78][79]/.test(next)) next = next.slice(1)
  } else if (all.length >= 11) next = phoneDigits(all)
  // пустое поле и первая цифра «8» — это междугородний префикс (8 701 …), не часть номера
  else next = all.replace(/^8/, '')
  next = next.slice(0, 10)
  if (next === prevDigits && raw.length < formatPhone(prevDigits).length) next = prevDigits.slice(0, -1)
  return next
}

export const isPhoneComplete = (digits: string) => digits.length === 10
