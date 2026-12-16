import { describe, expect, it } from 'vitest'
import { formatPrice } from './format'

describe('formatPrice', () => {
  it('разделяет тысячи пробелом', () => {
    expect(formatPrice(5000)).toBe('5 000')
    expect(formatPrice(1000)).toBe('1 000')
    expect(formatPrice(800)).toBe('800')
  })
})
