// Проверка защиты от двойной записи на РЕАЛЬНОЙ базе Supabase.
// Запуск: node scripts/race-check.mjs   (читает web/.env.local)
// Делает N одновременных create_booking на одно время, затем отменяет успешные.
// Остаётся тестовый клиент «RACE TEST» (+77000000001/2) — удалить в Table Editor.
import { readFileSync } from 'node:fs'

const env = Object.fromEntries(
  readFileSync(new URL('../.env.local', import.meta.url), 'utf8')
    .split('\n')
    .filter((l) => l.includes('='))
    .map((l) => l.split('=').map((s) => s.trim())),
)
const URL_ = env.VITE_SUPABASE_URL
const KEY = env.VITE_SUPABASE_ANON_KEY
const N = 20
const ADIL = '00000000-0000-0000-0000-0000000000a1'

async function rpc(fn, body) {
  const res = await fetch(`${URL_}/rest/v1/rpc/${fn}`, {
    method: 'POST',
    headers: { apikey: KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  const json = await res.json()
  return res.ok ? { ok: true, data: json } : { ok: false, error: json.message }
}

async function race(label, startsAt, serviceId, employeeId, phone) {
  const results = await Promise.all(
    Array.from({ length: N }, () =>
      rpc('create_booking', {
        p_service_id: serviceId,
        p_starts_at: startsAt,
        p_name: 'RACE TEST',
        p_phone: phone,
        p_employee_id: employeeId,
      }),
    ),
  )
  const ok = results.filter((r) => r.ok)
  const errors = {}
  for (const r of results.filter((r) => !r.ok)) errors[r.error] = (errors[r.error] ?? 0) + 1
  console.log(`${label}: успешно ${ok.length} из ${N}; ошибки:`, errors)
  for (const r of ok) {
    const c = await rpc('cancel_booking', { p_token: r.data.cancel_token })
    if (!c.ok) console.log('  не удалось отменить:', c.error)
  }
  console.log(`  отменено тестовых записей: ${ok.length}`)
  return ok.length
}

const services = await (
  await fetch(`${URL_}/rest/v1/services?select=id,name_ru&name_ru=eq.Мужская стрижка`, { headers: { apikey: KEY } })
).json()
const serviceId = services[0].id

const dates = await rpc('get_available_dates', { p_service_id: serviceId })
console.log('Дней в выдаче:', dates.data.length, '| первые:', dates.data.slice(0, 3))

const day = dates.data[10].day
const slots = await rpc('get_available_slots', { p_service_id: serviceId, p_date: day })
console.log(`Слотов на ${day}:`, slots.data.length, '| первый:', slots.data[0]?.local_time, '| последний:', slots.data.at(-1)?.local_time, 'ночь:', slots.data.at(-1)?.is_night)

const slot = slots.data.find((s) => s.local_time === '12:00')
const a = await race('Конкретный мастер (Адиль), 12:00', slot.starts_at, serviceId, ADIL, '+77000000001')
const slot2 = slots.data.find((s) => s.local_time === '14:00')
const b = await race('Любой мастер, 14:00', slot2.starts_at, serviceId, null, '+77000000002')

const pass = a === 1 && b === 2
console.log(pass ? '\n✅ ПРОЙДЕНО: двойная запись невозможна' : '\n❌ ПРОВАЛ')
process.exit(pass ? 0 : 1)
