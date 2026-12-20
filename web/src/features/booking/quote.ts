import type { Employee, Service } from './api'

/** Always keep a quoted service tied to an eligible, active employee. */
export function mastersForService(employees: Employee[], serviceId: string | null): Employee[] {
  return serviceId ? employees.filter((e) => e.services.some((s) => s.service_id === serviceId)) : []
}

export function serviceQuote(service: Service, employees: Employee[]) {
  const masters = mastersForService(employees, service.id)
  if (masters.length === 0) return null
  const values = masters.map((master) => {
    const override = master.services.find((s) => s.service_id === service.id)
    return {
      price: override?.price_override ?? service.price,
      duration: override?.duration_override_min ?? service.duration_min,
    }
  })
  return {
    minPrice: Math.min(...values.map((value) => value.price)),
    maxPrice: Math.max(...values.map((value) => value.price)),
    minDuration: Math.min(...values.map((value) => value.duration)),
    maxDuration: Math.max(...values.map((value) => value.duration)),
  }
}

export function quoteRange(min: number, max: number, format: (value: number) => string = String): string {
  return min === max ? format(min) : format(min) + '–' + format(max)
}
