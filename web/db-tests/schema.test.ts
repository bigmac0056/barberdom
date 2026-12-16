import type { PGlite } from '@electric-sql/pglite'
import { beforeEach, describe, expect, it } from 'vitest'
import { ADIL, asRole, createDb, SERGEY, SHOP } from './db.ts'

let db: PGlite
let serviceId: string
let clientId: string

async function book(employee: string, start: string, end: string, status = 'booked') {
  return db.query(
    `insert into appointments (shop_id, employee_id, service_id, client_id, starts_at, ends_at, price, status)
     values ($1, $2, $3, $4, $5, $6, 5000, $7) returning id`,
    [SHOP, employee, serviceId, clientId, start, end, status],
  )
}

beforeEach(async () => {
  db = await createDb()
  serviceId = (await db.query<{ id: string }>(`select id from services where name_ru = 'Мужская стрижка'`)).rows[0].id
  clientId = (
    await db.query<{ id: string }>(
      `insert into clients (shop_id, phone, name) values ($1, '+77011234567', 'Тест') returning id`,
      [SHOP],
    )
  ).rows[0].id
})

describe('seed', () => {
  it('BarberDom: 2 мастера, 9 услуг, смена 09:00–01:00 каждый день', async () => {
    const counts = await db.query<{ e: number; s: number; w: number; es: number }>(`
      select (select count(*)::int from employees) e, (select count(*)::int from services) s,
             (select count(*)::int from working_hours) w, (select count(*)::int from employee_services) es`)
    expect(counts.rows[0]).toEqual({ e: 2, s: 9, w: 14, es: 18 })
  })
})

describe('защита от двойной записи (exclusion constraint)', () => {
  it('отклоняет пересекающуюся запись к тому же мастеру', async () => {
    await book(ADIL, '2026-12-20 10:00+05', '2026-12-20 10:45+05')
    await expect(book(ADIL, '2026-12-20 10:30+05', '2026-12-20 11:15+05')).rejects.toThrow(/appointments_no_overlap/)
  })

  it('разрешает запись встык (10:45 сразу после 10:00–10:45)', async () => {
    await book(ADIL, '2026-12-20 10:00+05', '2026-12-20 10:45+05')
    await expect(book(ADIL, '2026-12-20 10:45+05', '2026-12-20 11:30+05')).resolves.toBeDefined()
  })

  it('разрешает то же время у другого мастера', async () => {
    await book(ADIL, '2026-12-20 10:00+05', '2026-12-20 10:45+05')
    await expect(book(SERGEY, '2026-12-20 10:00+05', '2026-12-20 10:45+05')).resolves.toBeDefined()
  })

  it('отменённая запись освобождает время', async () => {
    const { rows } = await book(ADIL, '2026-12-20 10:00+05', '2026-12-20 10:45+05')
    await db.query(`update appointments set status = 'cancelled' where id = $1`, [(rows[0] as { id: string }).id])
    await expect(book(ADIL, '2026-12-20 10:00+05', '2026-12-20 10:45+05')).resolves.toBeDefined()
  })

  it('ночная запись после полуночи тоже защищена', async () => {
    await book(ADIL, '2026-12-20 23:45+05', '2026-12-21 00:30+05')
    await expect(book(ADIL, '2026-12-21 00:00+05', '2026-12-21 00:45+05')).rejects.toThrow(/appointments_no_overlap/)
  })
})

describe('RLS', () => {
  it('anon видит услуги и мастеров', async () => {
    const res = await asRole<{ n: number }>(db, 'anon', null, `select count(*)::int n from services`)
    expect(res.rows[0].n).toBe(9)
  })

  it('anon НЕ имеет доступа к записям и клиентам', async () => {
    await expect(asRole(db, 'anon', null, `select * from appointments`)).rejects.toThrow(/permission denied/)
    await expect(asRole(db, 'anon', null, `select * from clients`)).rejects.toThrow(/permission denied/)
  })

  it('мастер видит только свои записи, owner — все', async () => {
    const owner = '10000000-0000-0000-0000-000000000001'
    const barber = '10000000-0000-0000-0000-000000000002'
    await db.exec(`
      insert into auth.users (id) values ('${owner}'), ('${barber}');
      insert into staff_users (user_id, shop_id, role, employee_id) values
        ('${owner}', '${SHOP}', 'owner', '${ADIL}'),
        ('${barber}', '${SHOP}', 'barber', '${SERGEY}');
    `)
    await book(ADIL, '2026-12-20 10:00+05', '2026-12-20 10:45+05')
    await book(SERGEY, '2026-12-20 10:00+05', '2026-12-20 10:45+05')

    const q = `select count(*)::int n from appointments`
    expect((await asRole<{ n: number }>(db, 'authenticated', owner, q)).rows[0].n).toBe(2)
    expect((await asRole<{ n: number }>(db, 'authenticated', barber, q)).rows[0].n).toBe(1)
  })

  it('мастер не может добавлять услуги, owner может', async () => {
    const owner = '10000000-0000-0000-0000-000000000001'
    const barber = '10000000-0000-0000-0000-000000000002'
    await db.exec(`
      insert into auth.users (id) values ('${owner}'), ('${barber}');
      insert into staff_users (user_id, shop_id, role, employee_id) values
        ('${owner}', '${SHOP}', 'owner', '${ADIL}'),
        ('${barber}', '${SHOP}', 'barber', '${SERGEY}');
    `)
    const insert = `insert into services (shop_id, name_ru, name_kz, duration_min, price)
                    values ('${SHOP}', 'Тест', 'Тест', 30, 1000)`
    await expect(asRole(db, 'authenticated', barber, insert)).rejects.toThrow(/row-level security/)
    await expect(asRole(db, 'authenticated', owner, insert)).resolves.toBeDefined()
  })
})
