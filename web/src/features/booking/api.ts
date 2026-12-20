import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { supabase } from '../../shared/lib/supabase'

export type Service = {
  id: string
  name_ru: string
  name_kz: string
  duration_min: number
  price: number
  sort_order: number
}

export type Employee = {
  id: string
  name: string
  photo_url: string | null
  services: EmployeeService[]
}

export type EmployeeService = {
  service_id: string
  price_override: number | null
  duration_override_min: number | null
}

export type AvailableDay = { day: string; slots: number }

export type Slot = {
  starts_at: string
  local_time: string
  is_night: boolean
  employee_ids: string[]
}

export type BookingResult = {
  appointment_id: string
  cancel_token: string
  employee_id: string
  starts_at: string
  ends_at: string
  price: number
}

export type BookingErrorCode = 'SLOT_TAKEN' | 'LIMIT_REACHED' | 'INVALID_INPUT' | 'generic'

const db = () => {
  if (!supabase) throw new Error('NO_BACKEND')
  return supabase
}

export function useServices() {
  return useQuery({
    queryKey: ['services'],
    enabled: supabase !== null,
    staleTime: 5 * 60_000,
    queryFn: async (): Promise<Service[]> => {
      const { data, error } = await db()
        .from('services')
        .select('id, name_ru, name_kz, duration_min, price, sort_order')
        .eq('is_active', true)
        .order('sort_order')
      if (error) throw error
      return data
    },
  })
}

export function useEmployees() {
  return useQuery({
    queryKey: ['employees'],
    enabled: supabase !== null,
    staleTime: 5 * 60_000,
    queryFn: async (): Promise<Employee[]> => {
      const { data, error } = await db()
        .from('employees')
        .select('id, name, photo_url, employee_services(service_id, price_override, duration_override_min)')
        .eq('is_active', true)
        .order('sort_order')
      if (error) throw error
      return data.map(({ employee_services, ...e }) => ({
        ...e,
        services: employee_services as EmployeeService[],
      }))
    },
  })
}

export function useAvailableDates(serviceId: string, employeeId: string | null) {
  return useQuery({
    queryKey: ['dates', serviceId, employeeId],
    enabled: supabase !== null,
    staleTime: 30_000,
    queryFn: async (): Promise<AvailableDay[]> => {
      const { data, error } = await db().rpc('get_available_dates', {
        p_service_id: serviceId,
        p_employee_id: employeeId,
      })
      if (error) throw error
      return data
    },
  })
}

export function useSlots(serviceId: string, day: string | null, employeeId: string | null) {
  return useQuery({
    queryKey: ['slots', serviceId, day, employeeId],
    enabled: supabase !== null && day !== null,
    staleTime: 15_000,
    queryFn: async (): Promise<Slot[]> => {
      const { data, error } = await db().rpc('get_available_slots', {
        p_service_id: serviceId,
        p_date: day,
        p_employee_id: employeeId,
      })
      if (error) throw error
      return data
    },
  })
}

export type CreateBookingInput = {
  serviceId: string
  startsAt: string
  employeeId: string | null
  name: string
  phone: string
  comment: string
  requestId: string
}

export function useCreateBooking() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (input: CreateBookingInput): Promise<BookingResult> => {
      const { data, error } = await db().rpc('create_booking', {
        p_service_id: input.serviceId,
        p_starts_at: input.startsAt,
        p_name: input.name,
        p_phone: input.phone,
        p_employee_id: input.employeeId,
        p_comment: input.comment || null,
        p_request_id: input.requestId,
      })
      if (error) throw new BookingError(error.message)
      return data
    },
    // и при успехе, и при «время заняли» — слоты устарели
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ['slots'] })
      qc.invalidateQueries({ queryKey: ['dates'] })
    },
  })
}

export class BookingError extends Error {
  code: BookingErrorCode
  constructor(message: string) {
    super(message)
    const known: BookingErrorCode[] = ['SLOT_TAKEN', 'LIMIT_REACHED', 'INVALID_INPUT']
    this.code = known.find((c) => message.includes(c)) ?? 'generic'
  }
}
