import type { PGlite } from '@electric-sql/pglite'
import { beforeEach, describe, expect, it } from 'vitest'
import { ADIL, asRole, createDb, SERGEY, SHOP } from './db.ts'

const OWNER = '10000000-0000-0000-0000-000000000001'
const BARBER = '10000000-0000-0000-0000-000000000002' // Сергей
let db: PGlite
let haircut: string // 45 мин, 5000

beforeEach(async () => {
  db = await createDb()
  await db.exec(`
    insert into auth.users (id) values ('${OWNER}'), ('${BARBER}');
    insert into staff_users (user_id, shop_id, role, employee_id) values
      ('${OWNER}', '${SHOP}', 'owner', null),
      ('${BARBER}', '${SHOP}', 'barber', '${SERGEY}');
  `)
  haircut = (await db.query<{ id: string }>(`select id from services where name_ru = 'Мужская стрижка'`)).rows[0].id
})

const book = (emp: string, start: string, phone = '+77011112233', name = 'Гость') =>
  asRole<{ r: { appointment_id: string } }>(
    db,
    'authenticated',
    OWNER,
    `select admin_create_booking('${haircut}', '${emp}', '${start}', '${name}', '${phone}', null) r`,
  ).then((res) => res.rows[0].r.appointment_id)

const setHours = (user: string, emp: string, hours: unknown[]) =>
  asRole<{ n: number }>(
    db,
    'authenticated',
    user,
    `select admin_set_working_hours('${emp}', '${JSON.stringify(hours)}'::jsonb) n`,
  ).then((r) => r.rows[0].n)

const outside = async (id: string) =>
  (await db.query<{ o: boolean }>(`select out_of_schedule(a) o from appointments a where id = $1`, [id])).rows[0].o

const allDays = (start: string, end: string) =>
  [1, 2, 3, 4, 5, 6, 7].map((weekday) => ({ weekday, start, end }))

describe('out_of_schedule', () => {
  it('внутри смены 09:00–01:00 — нет; ночная 00:10 (смена накануне) — нет', async () => {
    expect(await outside(await book(ADIL, '2027-03-01 12:00+05'))).toBe(false)
    expect(await outside(await book(ADIL, '2027-03-02 00:10+05'))).toBe(false)
  })

  it('после конца смены (00:30–01:15) и до начала (08:00) — да', async () => {
    expect(await outside(await book(ADIL, '2027-03-02 00:30+05'))).toBe(true)
    expect(await outside(await book(ADIL, '2027-03-01 08:00+05', '+77010000002'))).toBe(true)
  })

  it('пересекает выходной/перерыв — да', async () => {
    const id = await book(ADIL, '2027-03-01 14:00+05')
    await db.exec(`insert into time_off (employee_id, starts_at, ends_at)
                   values ('${ADIL}', '2027-03-01 14:30+05', '2027-03-01 15:00+05')`)
    expect(await outside(id)).toBe(true)
  })
})

describe('admin_set_working_hours', () => {
  it('заменяет график целиком; перерыв = два интервала; слоты считаются по новому графику', async () => {
    const n = await setHours(OWNER, SERGEY, [
      { weekday: 1, start: '10:00', end: '14:00' },
      { weekday: 1, start: '15:00', end: '20:00' },
    ])
    expect(n).toBe(0)
    const rows = await db.query<{ weekday: number }>(`select weekday from working_hours where employee_id = '${SERGEY}'`)
    expect(rows.rows).toHaveLength(2)
    const slots = await db.query<{ t: string }>(
      `select to_char(starts_at at time zone 'Asia/Almaty', 'HH24:MI') t
       from _free_slots('${haircut}', '2027-03-01', '${SERGEY}', '2027-02-28 12:00+05') order by 1`,
    )
    const times = slots.rows.map((r) => r.t)
    expect(times[0]).toBe('10:00')
    expect(times).toContain('13:00') // 13:00–13:45 помещается до 14:00
    expect(times).not.toContain('13:30')
    expect(times).not.toContain('14:30')
    expect(times).toContain('15:00')
    // вторник — выходной
    const tue = await db.query(`select 1 from _free_slots('${haircut}', '2027-03-02', '${SERGEY}', '2027-02-28 12:00+05')`)
    expect(tue.rows).toHaveLength(0)
  })

  it('возвращает число будущих записей вне нового графика', async () => {
    await book(SERGEY, '2030-03-04 21:00+05') // понедельник
    expect(await setHours(OWNER, SERGEY, allDays('10:00', '20:00'))).toBe(1)
  })

  it('пересечения отклоняются: в один день, через полночь, вс→пн', async () => {
    await expect(
      setHours(OWNER, SERGEY, [
        { weekday: 1, start: '10:00', end: '14:00' },
        { weekday: 1, start: '13:00', end: '18:00' },
      ]),
    ).rejects.toThrow('OVERLAP')
    await expect(
      setHours(OWNER, SERGEY, [
        { weekday: 1, start: '18:00', end: '02:00' },
        { weekday: 2, start: '01:00', end: '10:00' },
      ]),
    ).rejects.toThrow('OVERLAP')
    await expect(
      setHours(OWNER, SERGEY, [
        { weekday: 7, start: '20:00', end: '03:00' },
        { weekday: 1, start: '02:00', end: '05:00' },
      ]),
    ).rejects.toThrow('OVERLAP')
    // встык — можно
    await expect(
      setHours(OWNER, SERGEY, [
        { weekday: 1, start: '10:00', end: '14:00' },
        { weekday: 1, start: '14:00', end: '18:00' },
      ]),
    ).resolves.toBe(0)
  })

  it('мусор → INVALID_INPUT, график не меняется', async () => {
    await expect(setHours(OWNER, SERGEY, [{ weekday: 8, start: '10:00', end: '12:00' }])).rejects.toThrow(
      'INVALID_INPUT',
    )
    await expect(setHours(OWNER, SERGEY, [{ weekday: 1, start: '10:00', end: '10:00' }])).rejects.toThrow(
      'INVALID_INPUT',
    )
    const n = await db.query(`select 1 from working_hours where employee_id = '${SERGEY}'`)
    expect(n.rows).toHaveLength(7)
  })

  it('пустой список = мастер не работает; мастер и anon менять график не могут', async () => {
    await expect(setHours(OWNER, SERGEY, [])).resolves.toBe(0)
    await expect(setHours(BARBER, SERGEY, allDays('10:00', '20:00'))).rejects.toThrow('FORBIDDEN')
    await expect(
      asRole(db, 'anon', null, `select admin_set_working_hours('${ADIL}', '[]'::jsonb)`),
    ).rejects.toThrow()
  })
})

describe('admin_clients', () => {
  beforeEach(async () => {
    const a1 = await book(ADIL, '2027-03-01 12:00+05', '+77011112233', 'Ерлан')
    await book(ADIL, '2027-03-02 12:00+05', '+77011112233', 'Ерлан')
    await book(SERGEY, '2027-03-01 12:00+05', '+77015556677', 'Данияр')
    await db.exec(`update appointments set status = 'completed' where id = '${a1}'`)
  })

  const list = (user: string, search: string | null = null) =>
    asRole<{ name: string; visits: number; total_spent: number; upcoming: number }>(
      db,
      'authenticated',
      user,
      `select name, visits, total_spent, upcoming from admin_clients(${search === null ? 'null' : `'${search}'`}) order by name`,
    ).then((r) => r.rows)

  it('owner видит всех с агрегатами', async () => {
    const rows = await list(OWNER)
    expect(rows.map((r) => r.name)).toEqual(['Данияр', 'Ерлан'])
    expect(rows[1]).toMatchObject({ visits: 1, total_spent: 5000 })
  })

  it('поиск по имени и по части номера', async () => {
    expect((await list(OWNER, 'ерл')).map((r) => r.name)).toEqual(['Ерлан'])
    expect((await list(OWNER, '555 66')).map((r) => r.name)).toEqual(['Данияр'])
  })

  it('мастер видит только своих клиентов', async () => {
    expect((await list(BARBER)).map((r) => r.name)).toEqual(['Данияр'])
    const direct = await asRole<{ name: string }>(db, 'authenticated', BARBER, `select name from clients`)
    expect(direct.rows.map((r) => r.name)).toEqual(['Данияр'])
  })
})

describe('admin_stats', () => {
  it('считает по статусам, выручку, мастеров; мастер видит только себя', async () => {
    const a = await book(ADIL, '2027-03-01 12:00+05', '+77011112233')
    const b = await book(ADIL, '2027-03-01 13:00+05', '+77012223344')
    await book(SERGEY, '2027-03-01 12:00+05', '+77013334455')
    const c = await book(SERGEY, '2027-03-01 14:00+05', '+77014445566')
    await db.exec(`
      update appointments set status = 'completed' where id = '${a}';
      update appointments set status = 'no_show' where id = '${b}';
      update appointments set status = 'cancelled' where id = '${c}';
    `)
    const range = `'2027-03-01 06:00+05', '2027-03-02 06:00+05'`
    type Stats = { total: number; completed: number; no_show: number; cancelled: number; revenue: number; expected: number; new_clients: number; by_employee: { name: string }[] }
    const owner = (await asRole<{ s: Stats }>(db, 'authenticated', OWNER, `select admin_stats(${range}) s`)).rows[0].s
    expect(owner).toMatchObject({ total: 3, completed: 1, no_show: 1, cancelled: 1, revenue: 5000, expected: 5000, new_clients: 3 })
    expect(owner.by_employee.map((e) => e.name)).toEqual(['Адиль', 'Сергей'])

    const barber = (await asRole<{ s: Stats }>(db, 'authenticated', BARBER, `select admin_stats(${range}) s`)).rows[0].s
    expect(barber).toMatchObject({ total: 1, cancelled: 1, revenue: 0 })
    expect(barber.by_employee.map((e) => e.name)).toEqual(['Сергей'])
  })
})
