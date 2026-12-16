import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect } from 'react'
import { dayRange } from './calendar'
import { adminDb } from './client'

export type AppointmentStatus = 'booked' | 'completed' | 'no_show' | 'cancelled'

export type AdminAppointment = {
  id: string
  starts_at: string
  ends_at: string
  status: AppointmentStatus
  price: number
  comment: string | null
  source: 'online' | 'admin'
  reminder_sent_at: string | null
  employee_id: string
  service: { name_ru: string }
  client: { name: string; phone: string }
}

export type AdminEmployee = { id: string; name: string; sort_order: number }

export function useAdminEmployees() {
  return useQuery({
    queryKey: ['admin-employees'],
    queryFn: async (): Promise<AdminEmployee[]> => {
      const { data, error } = await adminDb
        .from('employees')
        .select('id, name, sort_order')
        .eq('is_active', true)
        .order('sort_order')
      if (error) throw error
      return data
    },
  })
}

export function useDayAppointments(day: string) {
  return useQuery({
    queryKey: ['admin-appointments', day],
    queryFn: async (): Promise<AdminAppointment[]> => {
      const { from, to } = dayRange(day)
      const { data, error } = await adminDb
        .from('appointments')
        .select(
          'id, starts_at, ends_at, status, price, comment, source, reminder_sent_at, employee_id, service:services(name_ru), client:clients(name, phone)',
        )
        .gte('starts_at', from)
        .lt('starts_at', to)
        .order('starts_at')
      if (error) throw error
      return data as unknown as AdminAppointment[]
    },
  })
}

/** Новая запись / отмена / смена статуса у кого угодно → календарь обновляется сам */
export function useAppointmentsRealtime() {
  const qc = useQueryClient()
  useEffect(() => {
    const channel = adminDb
      .channel('admin-appointments')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'appointments' }, () => {
        qc.invalidateQueries({ queryKey: ['admin-appointments'] })
      })
      .subscribe()
    return () => {
      adminDb.removeChannel(channel)
    }
  }, [qc])
}

type Patch = Partial<Pick<AdminAppointment, 'status' | 'comment' | 'reminder_sent_at'>>

export function useUpdateAppointment() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ id, patch }: { id: string; patch: Patch }) => {
      const { error, count } = await adminDb.from('appointments').update(patch, { count: 'exact' }).eq('id', id)
      if (error) throw new Error(error.code === '23P01' ? 'SLOT_TAKEN' : error.message)
      if (count === 0) throw new Error('NO_ACCESS')
    },
    onSettled: () => qc.invalidateQueries({ queryKey: ['admin-appointments'] }),
  })
}

// ---------------------------------------------------------------------
// Неделя 6: ручная запись, перенос, справочники
// ---------------------------------------------------------------------
export type AdminService = {
  id: string
  name_ru: string
  name_kz: string
  duration_min: number
  price: number
  is_active: boolean
  sort_order: number
}

export type AdminEmployeeFull = AdminEmployee & { is_active: boolean; service_ids: string[] }

/** Ошибки RPC — текст exception (см. миграции) */
export function rpcErrorText(message: string | undefined): string {
  if (!message) return 'Не удалось сохранить. Проверьте интернет.'
  if (message.includes('SLOT_TAKEN')) return 'Это время у мастера уже занято.'
  if (message.includes('FORBIDDEN')) return 'Нет прав на это действие.'
  if (message.includes('INVALID_INPUT')) return 'Проверьте имя, телефон и время.'
  if (message.includes('NOT_BOOKED')) return 'Перенести можно только активную запись.'
  return 'Не удалось сохранить. Проверьте интернет.'
}

function invalidateCalendar(qc: ReturnType<typeof useQueryClient>) {
  qc.invalidateQueries({ queryKey: ['admin-appointments'] })
}

export function useAdminServices() {
  return useQuery({
    queryKey: ['admin-services'],
    queryFn: async (): Promise<AdminService[]> => {
      const { data, error } = await adminDb
        .from('services')
        .select('id, name_ru, name_kz, duration_min, price, is_active, sort_order')
        .order('sort_order')
      if (error) throw error
      return data
    },
  })
}

export function useAdminEmployeesFull() {
  return useQuery({
    queryKey: ['admin-employees-full'],
    queryFn: async (): Promise<AdminEmployeeFull[]> => {
      const { data, error } = await adminDb
        .from('employees')
        .select('id, name, sort_order, is_active, employee_services(service_id)')
        .order('sort_order')
      if (error) throw error
      return data.map(({ employee_services, ...e }) => ({
        ...e,
        service_ids: (employee_services as { service_id: string }[]).map((s) => s.service_id),
      }))
    },
  })
}

/** Клиент по полному номеру — подставить имя при ручной записи */
export function useClientByPhone(phoneE164: string | null) {
  return useQuery({
    queryKey: ['client-by-phone', phoneE164],
    enabled: phoneE164 !== null,
    queryFn: async () => {
      const { data, error } = await adminDb.from('clients').select('name').eq('phone', phoneE164!).maybeSingle()
      if (error) throw error
      return data as { name: string } | null
    },
  })
}

export type NewBookingInput = {
  serviceId: string
  employeeId: string
  startsAt: string
  name: string
  phone: string
  comment: string
}

export function useCreateAdminBooking() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (i: NewBookingInput) => {
      const { error } = await adminDb.rpc('admin_create_booking', {
        p_service_id: i.serviceId,
        p_employee_id: i.employeeId,
        p_starts_at: i.startsAt,
        p_name: i.name,
        p_phone: i.phone,
        p_comment: i.comment || null,
      })
      if (error) throw new Error(error.message)
    },
    onSettled: () => invalidateCalendar(qc),
  })
}

export function useMoveBooking() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (i: { id: string; startsAt: string; employeeId: string | null }) => {
      const { error } = await adminDb.rpc('admin_move_booking', {
        p_appointment_id: i.id,
        p_starts_at: i.startsAt,
        p_employee_id: i.employeeId,
      })
      if (error) throw new Error(error.message)
    },
    onSettled: () => invalidateCalendar(qc),
  })
}

function invalidateCatalog(qc: ReturnType<typeof useQueryClient>) {
  for (const key of ['admin-services', 'admin-employees', 'admin-employees-full', 'services', 'employees']) {
    qc.invalidateQueries({ queryKey: [key] })
  }
}

export function useSaveService() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (s: Omit<AdminService, 'id' | 'sort_order'> & { id?: string; shop_id: string }) => {
      const { id, ...fields } = s
      const row = { ...fields, name_kz: fields.name_kz.trim() || fields.name_ru.trim(), name_ru: fields.name_ru.trim() }
      const { error } = id
        ? await adminDb.from('services').update(row).eq('id', id)
        : await adminDb.from('services').insert({ ...row, sort_order: 100 })
      if (error) throw new Error(error.message)
    },
    onSettled: () => invalidateCatalog(qc),
  })
}

export function useCreateEmployee() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (name: string) => {
      const { error } = await adminDb.rpc('admin_create_employee', { p_name: name })
      if (error) throw new Error(error.message)
    },
    onSettled: () => invalidateCatalog(qc),
  })
}

export function useUpdateEmployee() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ id, patch }: { id: string; patch: { name?: string; is_active?: boolean } }) => {
      const { error } = await adminDb.from('employees').update(patch).eq('id', id)
      if (error) throw new Error(error.message)
    },
    onSettled: () => invalidateCatalog(qc),
  })
}

export function useToggleEmployeeService() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ employeeId, serviceId, on }: { employeeId: string; serviceId: string; on: boolean }) => {
      const { error } = on
        ? await adminDb.from('employee_services').insert({ employee_id: employeeId, service_id: serviceId })
        : await adminDb.from('employee_services').delete().eq('employee_id', employeeId).eq('service_id', serviceId)
      if (error) throw new Error(error.message)
    },
    onSettled: () => invalidateCatalog(qc),
  })
}
