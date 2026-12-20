import { describe, expect, it } from 'vitest'
import type { Employee, Service } from './api'
import { mastersForService, quoteRange, serviceQuote } from './quote'

const service = { id: 'haircut', name_ru: '', name_kz: '', duration_min: 30, price: 3000, sort_order: 0 } satisfies Service
const employees: Employee[] = [
  { id: 'base', name: 'А', photo_url: null, services: [
    { service_id: service.id, price_override: null, duration_override_min: null },
  ] },
  { id: 'override', name: 'Б', photo_url: null, services: [
    { service_id: service.id, price_override: 0, duration_override_min: 45 },
  ] },
  { id: 'other', name: 'В', photo_url: null, services: [] },
]

describe('service quote', () => {
  it('quotes exact overrides for a chosen master, including zero price', () => {
    expect(serviceQuote(service, [employees[1]])).toEqual({ minPrice: 0, maxPrice: 0, minDuration: 45, maxDuration: 45 })
  })

  it('ranges across eligible masters and marks unassigned services unavailable', () => {
    const eligible = mastersForService(employees, service.id)
    expect(eligible.map((m) => m.id)).toEqual(['base', 'override'])
    expect(serviceQuote(service, employees)).toEqual({ minPrice: 0, maxPrice: 3000, minDuration: 30, maxDuration: 45 })
    expect(serviceQuote(service, [])).toBeNull()
    expect(quoteRange(30, 45)).toBe('30–45')
    expect(quoteRange(30, 30)).toBe('30')
  })
})
