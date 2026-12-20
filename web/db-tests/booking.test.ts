import type { PGlite } from '@electric-sql/pglite'
import { beforeEach, describe, expect, it } from 'vitest'
import { ADIL, asRole, createDb, SERGEY, SHOP } from './db.ts'

let db: PGlite
let haircut: string // Мужская стрижка, 45 мин, 5000

// Фиксированный рабочий день для тестов ядра (понедельник)
const D = '2027-03-01'
const NOW_BEFORE = '2027-02-28 12:00+05'

beforeEach(async () => {
  db = await createDb()
  haircut = (await db.query<{ id: string }>(`select id from services where name_ru = 'Мужская стрижка'`)).rows[0].id
})

async function freeSlots(employee: string | null, date = D, now = NOW_BEFORE) {
  const { rows } = await db.query<{ t: string; employee_id: string }>(
    `select to_char(starts_at at time zone 'Asia/Almaty', 'YYYY-MM-DD HH24:MI') t, employee_id
     from _free_slots($1, $2, $3, $4) order by starts_at`,
    [haircut, date, employee, now],
  )
  return rows
}

async function bookDirect(employee: string, start: string, end: string) {
  const client = await db.query<{ id: string }>(
    `insert into clients (shop_id, phone, name) values ($1, '+77000000000', 'X')
     on conflict (shop_id, phone) do update set name = excluded.name returning id`,
    [SHOP],
  )
  await db.query(
    `insert into appointments (shop_id, employee_id, service_id, client_id, starts_at, ends_at, price)
     values ($1, $2, $3, $4, $5, $6, 5000)`,
    [SHOP, employee, haircut, client.rows[0].id, start, end],
  )
}

/** Локальная дата салона через N дней от реального now() */
async function localDay(offset: number) {
  const { rows } = await db.query<{ d: string }>(
    `select to_char((now() at time zone 'Asia/Almaty')::date + $1::int, 'YYYY-MM-DD') d`,
    [offset],
  )
  return rows[0].d
}

async function rpc<T = unknown>(sql: string, params: unknown[] = []) {
  return (await db.query<{ r: T }>(sql, params)).rows[0]?.r
}

function book(startLocal: string, opts: { employee?: string | null; phone?: string; name?: string } = {}) {
  return rpc<{ cancel_token: string; employee_id: string; price: number; ends_at: string }>(
    `select create_booking($1, ($2 || '+05')::timestamptz, $3, $4, $5) r`,
    [haircut, startLocal, opts.name ?? 'Иван', opts.phone ?? '+7 701 123 45 67', opts.employee ?? null],
  )
}

// ---------------------------------------------------------------------
describe('_free_slots: расчёт свободного времени', () => {
  it('полная смена 09:00–01:00, шаг 30, услуга 45 мин → 31 слот, последний 00:00', async () => {
    const slots = await freeSlots(ADIL)
    expect(slots).toHaveLength(31)
    expect(slots[0].t).toBe('2027-03-01 09:00')
    expect(slots.at(-1)!.t).toBe('2027-03-02 00:00') // ночь: 00:00–00:45, до закрытия в 01:00
  })

  it('запись 10:00–10:45 убирает 09:30, 10:00, 10:30 (пересечения), 09:00 и 11:00 остаются', async () => {
    await bookDirect(ADIL, '2027-03-01 10:00+05', '2027-03-01 10:45+05')
    const times = (await freeSlots(ADIL)).map((s) => s.t.slice(11))
    expect(times).toHaveLength(28)
    expect(times).toContain('09:00')
    expect(times).not.toContain('09:30')
    expect(times).not.toContain('10:00')
    expect(times).not.toContain('10:30')
    expect(times).toContain('11:00')
  })

  it('отменённая запись не занимает время', async () => {
    await bookDirect(ADIL, '2027-03-01 10:00+05', '2027-03-01 10:45+05')
    await db.exec(`update appointments set status = 'cancelled'`)
    expect(await freeSlots(ADIL)).toHaveLength(31)
  })

  it('time_off 14:00–16:00 (перерыв) убирает 5 слотов', async () => {
    await db.query(`insert into time_off (employee_id, starts_at, ends_at) values ($1, $2, $3)`, [
      ADIL,
      '2027-03-01 14:00+05',
      '2027-03-01 16:00+05',
    ])
    const times = (await freeSlots(ADIL)).map((s) => s.t.slice(11))
    expect(times).toHaveLength(26)
    expect(times).toContain('13:00')
    expect(times).not.toContain('13:30')
    expect(times).not.toContain('15:30')
    expect(times).toContain('16:00')
  })

  it('выходной (time_off на всю смену) → нет слотов', async () => {
    await db.query(`insert into time_off (employee_id, starts_at, ends_at) values ($1, $2, $3)`, [
      ADIL,
      '2027-03-01 00:00+05',
      '2027-03-02 02:00+05',
    ])
    expect(await freeSlots(ADIL)).toHaveLength(0)
  })

  it('нельзя записаться раньше чем через 30 мин: в 11:10 первый слот — 12:00', async () => {
    const slots = await freeSlots(ADIL, D, '2027-03-01 11:10+05')
    expect(slots[0].t).toBe('2027-03-01 12:00')
  })

  it('ночью после полуночи ещё можно записаться на текущую смену', async () => {
    // 23:20 пн → ближайший слот 00:00 (смена пн до 01:00)
    const slots = await freeSlots(ADIL, D, '2027-03-01 23:20+05')
    expect(slots.map((s) => s.t)).toEqual(['2027-03-02 00:00'])
  })

  it('дальше чем на 14 дней — пусто', async () => {
    expect(await freeSlots(ADIL, '2027-03-20', '2027-03-01 12:00+05')).toHaveLength(0)
  })

  it('«любой мастер» → слоты обоих мастеров', async () => {
    const slots = await freeSlots(null)
    expect(slots).toHaveLength(62)
    expect(new Set(slots.map((s) => s.employee_id))).toEqual(new Set([ADIL, SERGEY]))
  })

  it('мастер, который не делает услугу, и неактивный мастер — без слотов', async () => {
    await db.query(`delete from employee_services where employee_id = $1`, [SERGEY])
    expect(await freeSlots(SERGEY)).toHaveLength(0)
    await db.query(`update employees set is_active = false where id = $1`, [ADIL])
    expect(await freeSlots(ADIL)).toHaveLength(0)
  })

  it('индивидуальная длительность мастера (override) учитывается', async () => {
    await db.query(`update employee_services set duration_override_min = 60 where employee_id = $1 and service_id = $2`, [
      ADIL,
      haircut,
    ])
    const slots = await freeSlots(ADIL)
    expect(slots.at(-1)!.t).toBe('2027-03-02 00:00') // 00:00–01:00 ровно до закрытия
    expect(slots).toHaveLength(31)
  })
})

// ---------------------------------------------------------------------
describe('get_available_slots / get_available_dates (публичные)', () => {
  it('возвращает локальное время, ночной флаг и список мастеров', async () => {
    const day = await localDay(3)
    const { rows } = await db.query<{ local_time: string; is_night: boolean; employee_ids: string[] }>(
      `select local_time, is_night, employee_ids from get_available_slots($1, $2)`,
      [haircut, day],
    )
    expect(rows).toHaveLength(31)
    expect(rows[0]).toMatchObject({ local_time: '09:00', is_night: false })
    expect(rows[0].employee_ids).toEqual([ADIL, SERGEY])
    expect(rows.at(-1)).toMatchObject({ local_time: '00:00', is_night: true })
  })

  it('дни: от сегодня на 14 дней вперёд, будущие дни полностью свободны', async () => {
    const { rows } = await db.query<{ day: string; slots: number }>(
      `select to_char(day, 'YYYY-MM-DD') as day, slots from get_available_dates($1)`,
      [haircut],
    )
    expect(rows).toHaveLength(15)
    expect(rows[0].day).toBe(await localDay(0))
    expect(rows[3].slots).toBe(31)
  })

  it('anon может вызывать публичные функции, но не ядро _free_slots', async () => {
    const day = await localDay(2)
    const ok = await asRole<{ n: number }>(
      db,
      'anon',
      null,
      `select count(*)::int n from get_available_slots('${haircut}', '${day}')`,
    )
    expect(ok.rows[0].n).toBe(31)
    await expect(
      asRole(db, 'anon', null, `select * from _free_slots('${haircut}', '${day}')`),
    ).rejects.toThrow(/permission denied/)
  })
})

// ---------------------------------------------------------------------
describe('create_booking', () => {
  it('создаёт запись: цена и конец считаются на сервере, телефон нормализуется', async () => {
    const day = await localDay(3)
    const r = await book(`${day} 10:00`, { employee: ADIL, phone: '8 (701) 123-45-67' })
    expect(r).toMatchObject({ employee_id: ADIL, price: 5000 })
    expect(r!.cancel_token).toMatch(/^[0-9a-f-]{36}$/)
    const c = await db.query<{ phone: string; name: string }>(`select phone, name from clients`)
    expect(c.rows).toEqual([{ phone: '+77011234567', name: 'Иван' }])
  })

  it('«любой мастер»: второй клиент на то же время попадает к другому мастеру, третий — SLOT_TAKEN', async () => {
    const day = await localDay(3)
    const a = await book(`${day} 10:00`, { phone: '+77010000001' })
    const b = await book(`${day} 10:00`, { phone: '+77010000002' })
    expect(new Set([a!.employee_id, b!.employee_id])).toEqual(new Set([ADIL, SERGEY]))
    await expect(book(`${day} 10:00`, { phone: '+77010000003' })).rejects.toThrow('SLOT_TAKEN')
  })

  it('«любой мастер» выбирает менее загруженного', async () => {
    const day = await localDay(3)
    await book(`${day} 12:00`, { employee: ADIL, phone: '+77010000001' })
    const r = await book(`${day} 15:00`, { phone: '+77010000002' })
    expect(r!.employee_id).toBe(SERGEY)
  })

  it('конкретный мастер занят → SLOT_TAKEN, даже если другой свободен', async () => {
    const day = await localDay(3)
    await book(`${day} 10:00`, { employee: ADIL, phone: '+77010000001' })
    await expect(book(`${day} 10:30`, { employee: ADIL, phone: '+77010000002' })).rejects.toThrow('SLOT_TAKEN')
  })

  it('ночная запись на 00:00 (после полуночи) проходит', async () => {
    const night = await localDay(4)
    const r = await book(`${night} 00:00`, { employee: ADIL })
    expect(r!.employee_id).toBe(ADIL)
  })

  it('время не по сетке, вне смены, в прошлом или слишком далеко → SLOT_TAKEN', async () => {
    const day = await localDay(3)
    await expect(book(`${day} 10:10`)).rejects.toThrow('SLOT_TAKEN')
    await expect(book(`${day} 03:00`)).rejects.toThrow('SLOT_TAKEN')
    await expect(book(`${await localDay(-2)} 12:00`)).rejects.toThrow('SLOT_TAKEN')
    await expect(book(`${await localDay(30)} 12:00`)).rejects.toThrow('SLOT_TAKEN')
  })

  it('неверные данные → INVALID_INPUT', async () => {
    const day = await localDay(3)
    await expect(book(`${day} 10:00`, { phone: '12345' })).rejects.toThrow('INVALID_INPUT')
    await expect(book(`${day} 10:00`, { name: '   ' })).rejects.toThrow('INVALID_INPUT')
  })

  it('не больше 3 активных записей на один телефон → LIMIT_REACHED', async () => {
    const day = await localDay(3)
    await book(`${day} 10:00`)
    await book(`${day} 12:00`)
    await book(`${day} 14:00`)
    await expect(book(`${day} 16:00`)).rejects.toThrow('LIMIT_REACHED')
  })

  it('повтор формы с тем же ключом возвращает результат даже на лимите', async () => {
    const day = await localDay(3)
    const key = '71000000-0000-4000-8000-000000000001'
    const retry = (name = 'Иван') => rpc<{ cancel_token: string }>(
      `select create_booking($1, $2, $3, $4, $5, null, $6) r`,
      [haircut, `${day} 10:00+05`, name, '+77011234567', ADIL, key],
    )
    const original = await retry()
    await book(`${day} 12:00`)
    await book(`${day} 14:00`)
    expect(await retry()).toEqual(original)
    await expect(retry('Другое имя')).rejects.toThrow('IDEMPOTENCY_CONFLICT')
    expect((await db.query(`select count(*)::int as n from appointments`)).rows).toEqual([{ n: 3 }])
    await expect(asRole(db, 'anon', null, `select * from booking_requests`)).rejects.toThrow(/permission denied/)
  })

  it('сохраняет имя для каждой записи отдельно и не переименовывает карточку клиента', async () => {
    const day = await localDay(3)
    const first = (await book(`${day} 10:00`, { name: 'Первый клиент' }))!
    const second = (await book(`${day} 12:00`, { name: 'Второй клиент' }))!
    expect((await db.query(`select name from clients`)).rows).toEqual([{ name: 'Первый клиент' }])
    const view = (token: string) => rpc<{ client_name: string }>(`select get_booking_by_token($1) r`, [token])
    expect((await view(first.cancel_token))?.client_name).toBe('Первый клиент')
    expect((await view(second.cancel_token))?.client_name).toBe('Второй клиент')
  })

  it('anon может записаться (через RPC), но не видит таблицу записей', async () => {
    const day = await localDay(3)
    const res = await asRole<{ r: { employee_id: string } }>(
      db,
      'anon',
      null,
      `select create_booking('${haircut}', '${day} 10:00+05', 'Аня', '+77010000009', '${SERGEY}') r`,
    )
    expect(res.rows[0].r.employee_id).toBe(SERGEY)
    await expect(asRole(db, 'anon', null, `select * from appointments`)).rejects.toThrow(/permission denied/)
  })
})

// ---------------------------------------------------------------------
describe('просмотр и отмена по ссылке', () => {
  it('get_booking_by_token отдаёт данные для страницы записи', async () => {
    const day = await localDay(3)
    const r = await book(`${day} 10:00`, { employee: ADIL })
    const b = await rpc<Record<string, unknown>>(`select get_booking_by_token($1) r`, [r!.cancel_token])
    expect(b).toMatchObject({
      status: 'booked',
      service_name_ru: 'Мужская стрижка',
      employee_name: 'Адиль',
      client_name: 'Иван',
      price: 5000,
      can_cancel: true,
    })
  })

  it('отмена освобождает время; повторная отмена → NOT_CANCELLABLE', async () => {
    const day = await localDay(3)
    const r = await book(`${day} 10:00`, { employee: ADIL })
    const c = await rpc<{ status: string; can_cancel: boolean }>(`select cancel_booking($1) r`, [r!.cancel_token])
    expect(c).toMatchObject({ status: 'cancelled', can_cancel: false })
    await expect(book(`${day} 10:00`, { employee: ADIL, phone: '+77010000002' })).resolves.toBeDefined()
    await expect(rpc(`select cancel_booking($1) r`, [r!.cancel_token])).rejects.toThrow('NOT_CANCELLABLE')
  })

  it('меньше чем за час до начала → TOO_LATE', async () => {
    await bookDirect(ADIL, new Date(Date.now() + 40 * 60_000).toISOString(), new Date(Date.now() + 85 * 60_000).toISOString())
    const token = (await db.query<{ t: string }>(`select cancel_token t from appointments`)).rows[0].t
    await expect(rpc(`select cancel_booking($1) r`, [token])).rejects.toThrow('TOO_LATE')
  })

  it('несуществующий токен → NOT_FOUND / null', async () => {
    const fake = '00000000-0000-0000-0000-00000000dead'
    expect(await rpc(`select get_booking_by_token($1) r`, [fake])).toBeNull()
    await expect(rpc(`select cancel_booking($1) r`, [fake])).rejects.toThrow('NOT_FOUND')
  })
})
