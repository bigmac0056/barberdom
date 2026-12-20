import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect } from 'react'
import { useAuth } from './auth'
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
  out_of_schedule: boolean
  client_name_snapshot: string | null
  service: { name_ru: string }
  client: { name: string; phone: string }
}

export const appointmentClientName = (a: { client_name_snapshot: string | null; client: { name: string } }) =>
  a.client_name_snapshot ?? a.client.name

export type AdminEmployee = { id: string; name: string; sort_order: number; is_active: boolean }

export function useAdminEmployees() {
  const { staff } = useAuth()
  return useQuery({
    queryKey: ['admin-employees'],
    queryFn: async (): Promise<AdminEmployee[]> => {
      const { data, error } = await adminDb
        .from('employees')
        .select('id, name, sort_order, is_active')
        .eq('shop_id', staff!.shop_id)
        .order('sort_order')
      if (error) throw error
      return data
    },
  })
}

const APPOINTMENT_COLUMNS =
  'id, starts_at, ends_at, status, price, comment, source, reminder_sent_at, employee_id, out_of_schedule, client_name_snapshot, service:services(name_ru), client:clients(name, phone)'

export function useDayAppointments(day: string) {
  const { from, to } = dayRange(day)
  return useRangeAppointments(from, to, ['admin-appointments', day])
}

/** Записи с from (включительно) до to; ключ начинается с 'admin-appointments' → обновляется вместе с календарём */
export function useRangeAppointments(from: string, to: string, queryKey: unknown[] = ['admin-appointments', from, to]) {
  return useQuery({
    queryKey,
    queryFn: async ({ signal }): Promise<AdminAppointment[]> => {
      const { data, error } = await adminDb
        .from('appointments')
        .select(APPOINTMENT_COLUMNS)
        .gte('starts_at', from)
        .lt('starts_at', to)
        .order('starts_at')
        .abortSignal(signal)
      if (error) throw error
      return data as unknown as AdminAppointment[]
    },
  })
}

export function useEmployeeUpcomingAppointments(employeeId: string) {
  return useQuery({
    queryKey: ['admin-appointments', 'employee-upcoming', employeeId],
    queryFn: async ({ signal }): Promise<{ appointments: AdminAppointment[]; count: number }> => {
      const { data, count, error } = await adminDb.from('appointments')
        .select(APPOINTMENT_COLUMNS, { count: 'exact' })
        .eq('employee_id', employeeId)
        .eq('status', 'booked')
        .gt('ends_at', new Date().toISOString())
        .order('starts_at')
        .limit(50)
        .abortSignal(signal)
      if (error) throw error
      const appointments = data as unknown as AdminAppointment[]
      return { appointments, count: count ?? appointments.length }
    },
  })
}

// ---------------------------------------------------------------------
// Неделя 8: журнал неотправленных Telegram-уведомлений (видит owner/admin)
// ---------------------------------------------------------------------
export type FailedNotification = {
  id: number
  kind: 'new' | 'cancelled'
  created_at: string
  attempts: number
  last_error: string | null
  appointment: { starts_at: string; client_name_snapshot: string | null; client: { name: string } }
}

/** Не доставлено после 5 попыток или висит дольше 10 минут, включая остановленный обработчик. */
export function useFailedNotifications(enabled: boolean) {
  const { staff } = useAuth()
  return useQuery({
    queryKey: ['admin-notifications-failed'],
    enabled: enabled && staff !== null,
    refetchInterval: 60_000,
    queryFn: async ({ signal }): Promise<FailedNotification[]> => {
      const { data: configured, error: configError } = await adminDb.from('shops')
        .select('id')
        .eq('id', staff!.shop_id)
        .not('telegram_chat_id', 'is', null)
        .abortSignal(signal)
        .maybeSingle()
      if (configError) throw configError
      if (!configured) return []
      const now = Date.now()
      const { data, error } = await adminDb
        .from('notifications')
        .select('id, kind, created_at, attempts, last_error, appointment:appointments(starts_at, client_name_snapshot, client:clients(name))')
        .is('sent_at', null)
        .gte('created_at', new Date(now - 7 * 86400_000).toISOString())
        .or(`attempts.gte.5,created_at.lt."${new Date(now - 10 * 60_000).toISOString()}"`)
        .order('created_at', { ascending: false })
        .limit(20)
        .abortSignal(signal)
      if (error) throw error
      return data as unknown as FailedNotification[]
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
        invalidateCalendar(qc)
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
    mutationFn: async ({
      id, patch, expected,
    }: { id: string; patch: Patch; expected?: Pick<AdminAppointment, 'starts_at' | 'employee_id'> }) => {
      let query = adminDb.from('appointments').update(patch, { count: 'exact' }).eq('id', id)
      if (expected) query = query.eq('starts_at', expected.starts_at).eq('employee_id', expected.employee_id).eq('status', 'booked')
      const { error, count } = await query
      if (error) throw new Error(error.code === '23P01' ? 'SLOT_TAKEN' : error.message)
      if (count === 0) throw new Error('NO_ACCESS')
    },
    onSettled: () => invalidateCalendar(qc),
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

export type AdminEmployeeFull = AdminEmployee & {
  is_active: boolean
  service_ids: string[]
}

/** Ошибки RPC — текст exception (см. миграции) */
export function rpcErrorText(message: string | undefined): string {
  if (!message) return 'Не удалось сохранить. Проверьте интернет.'
  if (message.includes('SLOT_TAKEN')) return 'Это время у мастера уже занято.'
  if (message.includes('FORBIDDEN')) return 'Нет прав на это действие.'
  if (message.includes('INVALID_INPUT')) return 'Проверьте имя, телефон и время.'
  if (message.includes('NOT_BOOKED')) return 'Перенести можно только активную запись.'
  if (message.includes('OVERLAP')) return 'Интервалы графика пересекаются — поправьте время.'
  if (message.includes('EMPLOYEE_HAS_BOOKINGS')) return 'У мастера есть активные записи. Сначала перенесите или отмените их.'
  return 'Не удалось сохранить. Проверьте интернет.'
}

/** Записи поменялись → календарь, статистика и клиенты пересчитываются */
function invalidateCalendar(qc: ReturnType<typeof useQueryClient>) {
  for (const key of ['admin-appointments', 'admin-stats', 'admin-clients', 'client-history']) {
    qc.invalidateQueries({ queryKey: [key] })
  }
}

export function useAdminServices() {
  const { staff } = useAuth()
  return useQuery({
    queryKey: ['admin-services'],
    queryFn: async (): Promise<AdminService[]> => {
      const { data, error } = await adminDb
        .from('services')
        .select('id, name_ru, name_kz, duration_min, price, is_active, sort_order')
        .eq('shop_id', staff!.shop_id)
        .order('sort_order')
      if (error) throw error
      return data
    },
  })
}

export function useAdminEmployeesFull() {
  const { staff } = useAuth()
  return useQuery({
    queryKey: ['admin-employees-full'],
    queryFn: async (): Promise<AdminEmployeeFull[]> => {
      const { data, error } = await adminDb
        .from('employees')
        .select('id, name, sort_order, is_active, employee_services(service_id)')
        .eq('shop_id', staff!.shop_id)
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
    queryFn: async ({ signal }) => {
      const { data, error } = await adminDb.from('clients').select('name').eq('phone', phoneE164!).abortSignal(signal).maybeSingle()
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

function useInvalidateCatalog() {
  const qc = useQueryClient()
  const { publicCache } = useAuth()
  return () => {
    for (const key of ['admin-services', 'admin-employees', 'admin-employees-full', 'working-hours']) {
      qc.invalidateQueries({ queryKey: [key] })
    }
    for (const key of ['services', 'employees', 'dates', 'slots']) {
      publicCache.invalidateQueries({ queryKey: [key] })
    }
    invalidateCalendar(qc)
  }
}

export function useSaveService() {
  const invalidate = useInvalidateCatalog()
  return useMutation({
    mutationFn: async (
      s: Omit<AdminService, 'id' | 'sort_order'> & {
        id?: string
        shop_id: string
      },
    ) => {
      const { id, ...fields } = s
      const row = {
        ...fields,
        name_kz: fields.name_kz.trim() || fields.name_ru.trim(),
        name_ru: fields.name_ru.trim(),
      }
      const { error } = id
        ? await adminDb.from('services').update(row).eq('id', id)
        : await adminDb.from('services').insert({ ...row, sort_order: 100 })
      if (error) throw new Error(error.message)
    },
    onSettled: invalidate,
  })
}

export function useCreateEmployee() {
  const invalidate = useInvalidateCatalog()
  return useMutation({
    mutationFn: async (name: string) => {
      const { error } = await adminDb.rpc('admin_create_employee', {
        p_name: name,
      })
      if (error) throw new Error(error.message)
    },
    onSettled: invalidate,
  })
}

export function useUpdateEmployee() {
  const invalidate = useInvalidateCatalog()
  return useMutation({
    mutationFn: async ({ id, patch }: { id: string; patch: { name?: string; is_active?: boolean } }) => {
      if (patch.is_active === false) {
        const { error, count } = await adminDb.from('appointments')
          .select('id', { count: 'exact', head: true })
          .eq('employee_id', id).eq('status', 'booked').gt('ends_at', new Date().toISOString())
        if (error || count === null) throw new Error(error?.message ?? 'NO_COUNT')
        if (count > 0) throw new Error('EMPLOYEE_HAS_BOOKINGS')
      }
      const { error, count } = await adminDb.from('employees').update(patch, { count: 'exact' }).eq('id', id)
      if (error) throw new Error(error.message)
      if (count === 0) throw new Error('FORBIDDEN')
    },
    onSettled: invalidate,
  })
}

export function useToggleEmployeeService() {
  const invalidate = useInvalidateCatalog()
  return useMutation({
    mutationFn: async ({ employeeId, serviceId, on }: { employeeId: string; serviceId: string; on: boolean }) => {
      const { error } = on
        ? await adminDb.from('employee_services').insert({ employee_id: employeeId, service_id: serviceId })
        : await adminDb.from('employee_services').delete().eq('employee_id', employeeId).eq('service_id', serviceId)
      if (error) throw new Error(error.message)
    },
    onSettled: invalidate,
  })
}

// ---------------------------------------------------------------------
// Неделя 7: график, выходные, клиенты, статистика
// ---------------------------------------------------------------------
export type WorkingInterval = { weekday: number; start: string; end: string } // 'HH:MM'

/** График всех мастеров (публичная таблица) */
export function useWorkingHours() {
  return useQuery({
    queryKey: ['working-hours'],
    queryFn: async (): Promise<(WorkingInterval & { employee_id: string })[]> => {
      const { data, error } = await adminDb.from('working_hours').select('employee_id, weekday, start_time, end_time')
      if (error) throw error
      return data.map((r) => ({
        employee_id: r.employee_id,
        weekday: r.weekday,
        start: (r.start_time as string).slice(0, 5),
        end: (r.end_time as string).slice(0, 5),
      }))
    },
  })
}

export function useSetWorkingHours() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ employeeId, hours }: { employeeId: string; hours: WorkingInterval[] }) => {
      const { data, error } = await adminDb.rpc('admin_set_working_hours', {
        p_employee_id: employeeId,
        p_hours: hours,
      })
      if (error) throw new Error(error.message)
      return data as number // будущих записей вне нового графика
    },
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ['working-hours'] })
      invalidateCalendar(qc)
    },
  })
}

export type TimeOff = {
  id: string
  employee_id: string
  starts_at: string
  ends_at: string
  reason: string | null
}

/** Выходные/перерывы, пересекающие [from, to) */
export function useTimeOff(from: string, to: string, employeeId?: string) {
  return useQuery({
    queryKey: ['time-off', from, to, employeeId ?? 'all'],
    queryFn: async (): Promise<TimeOff[]> => {
      let q = adminDb
        .from('time_off')
        .select('id, employee_id, starts_at, ends_at, reason')
        .lt('starts_at', to)
        .gt('ends_at', from)
        .order('starts_at')
      if (employeeId) q = q.eq('employee_id', employeeId)
      const { data, error } = await q
      if (error) throw error
      return data
    },
  })
}

export function useAddTimeOff() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (t: Omit<TimeOff, 'id'>) => {
      const { error } = await adminDb.from('time_off').insert(t)
      if (error) throw new Error(error.message)
      // активные записи, на которые попал выходной
      const { count } = await adminDb
        .from('appointments')
        .select('id', { count: 'exact', head: true })
        .eq('employee_id', t.employee_id)
        .eq('status', 'booked')
        .lt('starts_at', t.ends_at)
        .gt('ends_at', t.starts_at)
      return count ?? 0
    },
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ['time-off'] })
      invalidateCalendar(qc)
    },
  })
}

export function useDeleteTimeOff() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await adminDb.from('time_off').delete().eq('id', id)
      if (error) throw new Error(error.message)
    },
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ['time-off'] })
      invalidateCalendar(qc)
    },
  })
}

export type ClientRow = {
  id: string
  name: string
  phone: string
  notes: string | null
  created_at: string
  visits: number
  upcoming: number
  no_shows: number
  cancelled: number
  last_visit: string | null
  next_visit: string | null
  total_spent: number
}

export function useClients(search: string) {
  return useQuery({
    queryKey: ['admin-clients', search],
    queryFn: async (): Promise<ClientRow[]> => {
      const { data, error } = await adminDb.rpc('admin_clients', {
        p_search: search || null,
        p_limit: 200,
      })
      if (error) throw error
      return data as ClientRow[]
    },
    placeholderData: (prev) => prev,
  })
}

export type ClientVisit = {
  id: string
  starts_at: string
  status: AppointmentStatus
  price: number
  comment: string | null
  service: { name_ru: string }
  employee: { name: string }
}

export function useClientHistory(clientId: string) {
  return useQuery({
    queryKey: ['client-history', clientId],
    queryFn: async (): Promise<ClientVisit[]> => {
      const { data, error } = await adminDb
        .from('appointments')
        .select('id, starts_at, status, price, comment, service:services(name_ru), employee:employees(name)')
        .eq('client_id', clientId)
        .order('starts_at', { ascending: false })
        .limit(100)
      if (error) throw error
      return data as unknown as ClientVisit[]
    },
  })
}

export function useUpdateClient() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ id, patch }: { id: string; patch: { name?: string; notes?: string | null } }) => {
      const { error } = await adminDb.from('clients').update(patch).eq('id', id)
      if (error) throw new Error(error.message)
    },
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ['admin-clients'] })
      invalidateCalendar(qc)
    },
  })
}

export type Stats = {
  total: number
  booked: number
  completed: number
  no_show: number
  cancelled: number
  online: number
  admin: number
  revenue: number
  expected: number
  new_clients: number
  by_employee: {
    employee_id: string
    name: string
    total: number
    completed: number
    no_show: number
    cancelled: number
    revenue: number
  }[]
  by_service: { name: string; count: number; revenue: number }[]
}

export function useStats(from: string, to: string) {
  return useQuery({
    queryKey: ['admin-stats', from, to],
    queryFn: async (): Promise<Stats> => {
      const { data, error } = await adminDb.rpc('admin_stats', {
        p_from: from,
        p_to: to,
      })
      if (error) throw error
      return data as Stats
    },
  })
}
