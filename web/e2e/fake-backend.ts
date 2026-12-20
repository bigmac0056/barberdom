// Подменённый Supabase для E2E: перехватываем запросы браузера к API и отвечаем из памяти.
// Настоящая БД не трогается — нет тестовых записей и сообщений в Telegram.
// Логика слотов и прав проверяется отдельно SQL-тестами (web/db-tests).
import type { Page, Route } from '@playwright/test'

export const FAKE_SUPABASE = 'http://supabase.e2e.test'
const SHOP_OFFSET = '+05:00'

const HAIRCUT = { id: 'svc-haircut', name_ru: 'Мужская стрижка', name_kz: 'Ерлер шаш қиюы', duration_min: 45, price: 5000 }
const BEARD = { id: 'svc-beard', name_ru: 'Оформление бороды', name_kz: 'Сақал безендіру', duration_min: 30, price: 3000 }
const SERVICES = [HAIRCUT, BEARD].map((s, i) => ({ ...s, sort_order: i, is_active: true }))
const EMPLOYEES = [
  { id: 'emp-adil', name: 'Адиль', photo_url: null, sort_order: 0, is_active: true },
  { id: 'emp-sergey', name: 'Сергей', photo_url: null, sort_order: 1, is_active: true },
]
const OWNER_ID = 'user-owner'
const BARBER_ID = 'user-barber'

/** 'YYYY-MM-DD' рабочего дня салона (UTC+5; до 06:00 — ещё вчерашняя смена) */
export function shopDay(offsetDays = 0, now = new Date()) {
  const d = new Date(now.getTime() + (5 - 6) * 3600_000)
  d.setUTCDate(d.getUTCDate() + offsetDays)
  return d.toISOString().slice(0, 10)
}

const iso = (day: string, time: string) => new Date(`${day}T${time}:00${SHOP_OFFSET}`).toISOString()

type Appointment = {
  id: string
  cancel_token: string
  service_id: string
  employee_id: string
  starts_at: string
  ends_at: string
  price: number
  status: 'booked' | 'completed' | 'no_show' | 'cancelled'
  source: 'online' | 'admin'
  comment: string | null
  reminder_sent_at: string | null
  client: { name: string; phone: string }
}

export class FakeBackend {
  appointments: Appointment[] = []
  telegramConfigured = false
  /** Время (ISO), которое «уже занял кто-то другой» — create_booking ответит SLOT_TAKEN */
  takenByOthers = new Set<string>()
  calls: { method: string; path: string; body: unknown }[] = []
  private seq = 0

  addAppointment(a: Partial<Appointment> & { starts_at: string; client: Appointment['client'] }) {
    const service = SERVICES.find((s) => s.id === (a.service_id ?? HAIRCUT.id))!
    const appt: Appointment = {
      id: `appt-${++this.seq}`,
      cancel_token: `00000000-0000-4000-8000-${String(this.seq).padStart(12, '0')}`,
      service_id: service.id,
      employee_id: 'emp-adil',
      ends_at: new Date(new Date(a.starts_at).getTime() + service.duration_min * 60_000).toISOString(),
      price: service.price,
      status: 'booked',
      source: 'online',
      comment: null,
      reminder_sent_at: null,
      ...a,
    }
    this.appointments.push(appt)
    return appt
  }

  rpcCalls(name: string) {
    return this.calls.filter((c) => c.path === `/rest/v1/rpc/${name}`).map((c) => c.body as Record<string, unknown>)
  }

  async install(page: Page) {
    // wa.me и прочие внешние ссылки в тестах не открываем
    await page.context().route('https://wa.me/**', (r) => r.fulfill({ status: 200, body: 'wa.me' }))
    await page.context().route(/^https:\/\/fonts\.(googleapis|gstatic)\.com\//, (r) => r.abort())
    await page.route(`${FAKE_SUPABASE}/**`, (route) => this.handle(route))
  }

  private slotsFor(day: string, employeeId: string | null) {
    return ['10:00', '10:30', '14:00', '19:00'].map((t) => ({
      starts_at: iso(day, t),
      local_time: t,
      is_night: false,
      employee_ids: employeeId ? [employeeId] : EMPLOYEES.map((e) => e.id),
    }))
  }

  private bookingView(a: Appointment) {
    const s = SERVICES.find((x) => x.id === a.service_id)!
    return {
      id: a.id,
      status: a.status,
      starts_at: a.starts_at,
      ends_at: a.ends_at,
      price: a.price,
      service_name_ru: s.name_ru,
      service_name_kz: s.name_kz,
      employee_name: EMPLOYEES.find((e) => e.id === a.employee_id)!.name,
      client_name: a.client.name,
      timezone: 'Asia/Almaty',
      can_cancel: a.status === 'booked' && new Date(a.starts_at).getTime() - 3600_000 > Date.now(),
    }
  }

  private adminAppointment(a: Appointment) {
    const s = SERVICES.find((x) => x.id === a.service_id)!
    return { ...a, out_of_schedule: false, service: { name_ru: s.name_ru }, client: a.client }
  }

  private async handle(route: Route) {
    const req = route.request()
    const url = new URL(req.url())
    const path = url.pathname
    const body = req.postDataJSON?.() ?? null
    this.calls.push({ method: req.method(), path, body })
    const json = (data: unknown, status = 200) =>
      route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(data) })
    const wantsObject = (req.headers()['accept'] ?? '').includes('vnd.pgrst.object')
    const rows = (list: unknown[]) => (wantsObject ? json(list[0] ?? null, list.length ? 200 : 406) : json(list))
    const eq = (col: string) => url.searchParams.get(col)?.replace(/^eq\./, '') ?? null

    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204 })

    // ---- Auth (вход в админку) ----
    if (path === '/auth/v1/token') {
      if (body?.password !== 'test-password') return json({ error: 'invalid_grant', error_description: 'Invalid login credentials', code: 'invalid_credentials', msg: 'Invalid login credentials' }, 400)
      const id = body.email === 'barber@example.com' ? BARBER_ID : OWNER_ID
      const user = { id, aud: 'authenticated', role: 'authenticated', email: body.email, app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' }
      const payload = Buffer.from(JSON.stringify({ sub: id, exp: Math.floor(Date.now() / 1000) + 3600, role: 'authenticated' })).toString('base64url')
      return json({ access_token: `e30.${payload}.sig`, token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, refresh_token: 'refresh', user })
    }
    if (path === '/auth/v1/user') return json({ id: OWNER_ID, aud: 'authenticated', role: 'authenticated', email: 'owner@example.com' })
    if (path === '/auth/v1/logout') return route.fulfill({ status: 204 })

    // ---- Публичные справочники ----
    if (path === '/rest/v1/shops') return rows(this.telegramConfigured ? [{ id: 'shop' }] : [])
    if (path === '/rest/v1/services') return rows(SERVICES)
    if (path === '/rest/v1/employees') {
      return rows(EMPLOYEES.map((e) => ({ ...e, employee_services: SERVICES.map((s) => ({ service_id: s.id })) })))
    }

    // ---- Публичные RPC ----
    if (path === '/rest/v1/rpc/get_available_dates') {
      return json(Array.from({ length: 15 }, (_, i) => ({ day: shopDay(i), slots: i === 0 ? 0 : 4 })))
    }
    if (path === '/rest/v1/rpc/get_available_slots') {
      return json(this.slotsFor(body.p_date, body.p_employee_id))
    }
    if (path === '/rest/v1/rpc/create_booking') {
      if (this.takenByOthers.has(new Date(body.p_starts_at).toISOString())) {
        return json({ code: 'P0001', message: 'SLOT_TAKEN', details: null, hint: null }, 400)
      }
      const a = this.addAppointment({
        service_id: body.p_service_id,
        employee_id: body.p_employee_id ?? 'emp-adil',
        starts_at: new Date(body.p_starts_at).toISOString(),
        comment: body.p_comment,
        client: { name: body.p_name, phone: body.p_phone },
      })
      return json({ appointment_id: a.id, cancel_token: a.cancel_token, employee_id: a.employee_id, starts_at: a.starts_at, ends_at: a.ends_at, price: a.price })
    }
    if (path === '/rest/v1/rpc/get_booking_by_token') {
      const a = this.appointments.find((x) => x.cancel_token === body.p_token)
      return json(a ? this.bookingView(a) : null)
    }
    if (path === '/rest/v1/rpc/cancel_booking') {
      const a = this.appointments.find((x) => x.cancel_token === body.p_token)
      if (!a) return json({ code: 'P0001', message: 'NOT_FOUND' }, 400)
      a.status = 'cancelled'
      return json(this.bookingView(a))
    }

    // ---- Админка ----
    if (path === '/rest/v1/staff_users') {
      if (eq('user_id') === BARBER_ID) {
        return rows([{ user_id: BARBER_ID, shop_id: 'shop', role: 'barber', employee_id: 'emp-adil', employee: { name: 'Адиль' } }])
      }
      return rows([{ user_id: OWNER_ID, shop_id: 'shop', role: 'owner', employee_id: null, employee: null }])
    }
    if (path === '/rest/v1/appointments' && req.method() === 'GET') {
      const all = url.searchParams.getAll('starts_at')
      const gte = all.find((v) => v.startsWith('gte.'))?.slice(4)
      const lt = all.find((v) => v.startsWith('lt.'))?.slice(3)
      const list = this.appointments
        .filter((a) => (!gte || a.starts_at >= new Date(gte).toISOString()) && (!lt || a.starts_at < new Date(lt).toISOString()))
        .sort((a, b) => a.starts_at.localeCompare(b.starts_at))
      return rows(list.map((a) => this.adminAppointment(a)))
    }
    if (path === '/rest/v1/appointments' && req.method() === 'PATCH') {
      const id = eq('id')
      const a = this.appointments.find((x) => x.id === id)
      if (a) Object.assign(a, body)
      return route.fulfill({ status: 204, headers: { 'content-range': `0-0/${a ? 1 : 0}` } })
    }
    if (path === '/rest/v1/clients') {
      const phone = eq('phone')
      const found = this.appointments.find((a) => a.client.phone === phone)
      return rows(found ? [{ name: found.client.name }] : [])
    }
    if (path === '/rest/v1/rpc/admin_create_booking') {
      const a = this.addAppointment({
        service_id: body.p_service_id,
        employee_id: body.p_employee_id,
        starts_at: new Date(body.p_starts_at).toISOString(),
        comment: body.p_comment || null,
        source: 'admin',
        client: { name: body.p_name, phone: body.p_phone },
      })
      return json({ appointment_id: a.id })
    }
    if (['/rest/v1/time_off', '/rest/v1/notifications', '/rest/v1/working_hours'].includes(path)) return rows([])

    return json({ message: `E2E: нет заглушки для ${req.method()} ${path}` }, 501)
  }
}
