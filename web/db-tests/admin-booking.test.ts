import type { PGlite } from '@electric-sql/pglite'
import { beforeEach, describe, expect, it } from 'vitest'
import { ADIL, asRole, createDb, SERGEY, SHOP } from './db.ts'

const OWNER = '10000000-0000-0000-0000-000000000001'
const BARBER = '10000000-0000-0000-0000-000000000002' // Сергей
const NON_STAFF = '10000000-0000-0000-0000-000000000003'
let db: PGlite
let haircut: string // 45 мин, 5000

beforeEach(async () => {
  db = await createDb()
  await db.exec(`
    insert into auth.users (id) values ('${OWNER}'), ('${BARBER}'), ('${NON_STAFF}');
    insert into staff_users (user_id, shop_id, role, employee_id) values
      ('${OWNER}', '${SHOP}', 'owner', null),
      ('${BARBER}', '${SHOP}', 'barber', '${SERGEY}');
  `)
  haircut = (await db.query<{ id: string }>(`select id from services where name_ru = 'Мужская стрижка'`)).rows[0].id
})

const create = (user: string, emp: string, start: string, phone = '+77011112233') =>
  asRole<{ r: { appointment_id: string } }>(
    db,
    'authenticated',
    user,
    `select admin_create_booking('${haircut}', '${emp}', '${start}', 'Гость', '${phone}', 'по звонку') r`,
  ).then((res) => res.rows[0].r.appointment_id)

const move = (user: string, id: string, start: string, emp: string | null = null) =>
  asRole(db, 'authenticated', user, `select admin_move_booking('${id}', '${start}', ${emp ? `'${emp}'` : 'null'})`)

const row = async (id: string) =>
  (
    await db.query<{ employee_id: string; s: string; e: string; source: string; price: number }>(
      `select employee_id, source, price,
              to_char(starts_at at time zone 'Asia/Almaty', 'HH24:MI') s,
              to_char(ends_at at time zone 'Asia/Almaty', 'HH24:MI') e
       from appointments where id = $1`,
      [id],
    )
  ).rows[0]

describe('admin_create_booking', () => {
  it('owner записывает к любому мастеру на время вне сетки (10:10); source = admin, цена с сервера', async () => {
    const id = await create(OWNER, ADIL, '2027-03-01 10:10+05')
    expect(await row(id)).toEqual({ employee_id: ADIL, source: 'admin', price: 5000, s: '10:10', e: '10:55' })
  })

  it('пересечение → SLOT_TAKEN', async () => {
    await create(OWNER, ADIL, '2027-03-01 10:00+05')
    await expect(create(OWNER, ADIL, '2027-03-01 10:30+05', '+77019998877')).rejects.toThrow('SLOT_TAKEN')
  })

  it('мастер записывает только к себе', async () => {
    await expect(create(BARBER, SERGEY, '2027-03-01 12:00+05')).resolves.toBeDefined()
    await expect(create(BARBER, ADIL, '2027-03-01 12:00+05')).rejects.toThrow('FORBIDDEN')
  })

  it('anon не может вызвать', async () => {
    await expect(
      asRole(db, 'anon', null, `select admin_create_booking('${haircut}', '${ADIL}', now(), 'X', '+77011112233')`),
    ).rejects.toThrow(/permission denied/)
  })
})

describe('admin_move_booking', () => {
  it('перенос к другому мастеру на другое время, конец пересчитан, напоминание сброшено', async () => {
    const id = await create(OWNER, ADIL, '2027-03-01 10:00+05')
    await db.query(`update appointments set reminder_sent_at = now() where id = $1`, [id])
    await move(OWNER, id, '2027-03-01 18:30+05', SERGEY)
    expect(await row(id)).toMatchObject({ employee_id: SERGEY, s: '18:30', e: '19:15' })
    const r = await db.query<{ reminder_sent_at: string | null }>(`select reminder_sent_at from appointments where id = $1`, [id])
    expect(r.rows[0].reminder_sent_at).toBeNull()
  })

  it('перенос на занятое время → SLOT_TAKEN, запись не меняется', async () => {
    const a = await create(OWNER, ADIL, '2027-03-01 10:00+05')
    await create(OWNER, ADIL, '2027-03-01 12:00+05', '+77019998877')
    await expect(move(OWNER, a, '2027-03-01 12:15+05')).rejects.toThrow('SLOT_TAKEN')
    expect((await row(a)).s).toBe('10:00')
  })

  it('мастер двигает свою запись у себя, но не может отдать её другому и трогать чужие', async () => {
    const mine = await create(BARBER, SERGEY, '2027-03-01 10:00+05')
    const adils = await create(OWNER, ADIL, '2027-03-01 11:00+05', '+77019998877')
    await expect(move(BARBER, mine, '2027-03-01 14:00+05')).resolves.toBeDefined()
    await expect(move(BARBER, mine, '2027-03-01 15:00+05', ADIL)).rejects.toThrow('FORBIDDEN')
    await expect(move(BARBER, adils, '2027-03-01 15:00+05')).rejects.toThrow('FORBIDDEN')
  })

  it('отменённую запись перенести нельзя', async () => {
    const id = await create(OWNER, ADIL, '2027-03-01 10:00+05')
    await db.query(`update appointments set status = 'cancelled' where id = $1`, [id])
    await expect(move(OWNER, id, '2027-03-01 11:00+05')).rejects.toThrow('NOT_BOOKED')
  })
})

describe('права ручного бронирования', () => {
  it('учётная запись без роли сотрудника не имеет права изменять расписание', async () => {
    const id = await create(OWNER, ADIL, '2027-03-01 10:00+05')
    await expect(create(NON_STAFF, ADIL, '2027-03-01 12:00+05')).rejects.toThrow('FORBIDDEN')
    await expect(move(NON_STAFF, id, '2027-03-01 14:00+05')).rejects.toThrow('FORBIDDEN')
    expect((await row(id)).s).toBe('10:00')
  })
})

describe('admin_create_employee', () => {
  it('новый мастер: все 9 услуг и смена 09:00–01:00 на 7 дней; сразу доступен для записи', async () => {
    const res = await asRole<{ id: string }>(db, 'authenticated', OWNER, `select admin_create_employee('Тимур') id`)
    const id = res.rows[0].id
    const c = await db.query<{ s: number; w: number; sort: number }>(
      `select (select count(*)::int from employee_services where employee_id = $1) s,
              (select count(*)::int from working_hours where employee_id = $1) w,
              (select sort_order from employees where id = $1) sort`,
      [id],
    )
    expect(c.rows[0]).toEqual({ s: 9, w: 7, sort: 3 })
    const slots = await db.query<{ n: number }>(
      `select count(*)::int n from _free_slots($1, '2027-03-01', $2, '2027-02-28 12:00+05')`,
      [haircut, id],
    )
    expect(slots.rows[0].n).toBe(31)
  })

  it('мастер не может добавлять мастеров', async () => {
    await expect(asRole(db, 'authenticated', BARBER, `select admin_create_employee('Х')`)).rejects.toThrow('FORBIDDEN')
  })
})
