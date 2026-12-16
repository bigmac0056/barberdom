import type { PGlite } from '@electric-sql/pglite'
import { beforeEach, describe, expect, it } from 'vitest'
import { ADIL, asRole, createDb, SERGEY, SHOP } from './db.ts'

const OWNER = '10000000-0000-0000-0000-000000000001'
const BARBER = '10000000-0000-0000-0000-000000000002'
let db: PGlite
let adilAppt: string
let sergeyAppt: string

beforeEach(async () => {
  db = await createDb()
  await db.exec(`
    insert into auth.users (id) values ('${OWNER}'), ('${BARBER}');
    insert into staff_users (user_id, shop_id, role, employee_id) values
      ('${OWNER}', '${SHOP}', 'owner', '${ADIL}'),
      ('${BARBER}', '${SHOP}', 'barber', '${SERGEY}');
  `)
  const svc = (await db.query<{ id: string }>(`select id from services limit 1`)).rows[0].id
  const cl = (
    await db.query<{ id: string }>(`insert into clients (shop_id, phone, name) values ($1, '+77011112233', 'К') returning id`, [
      SHOP,
    ])
  ).rows[0].id
  const ins = async (emp: string) =>
    (
      await db.query<{ id: string }>(
        `insert into appointments (shop_id, employee_id, service_id, client_id, starts_at, ends_at, price)
         values ($1, $2, $3, $4, '2027-03-01 10:00+05', '2027-03-01 10:45+05', 5000) returning id`,
        [SHOP, emp, svc, cl],
      )
    ).rows[0].id
  adilAppt = await ins(ADIL)
  sergeyAppt = await ins(SERGEY)
})

const status = async (id: string) =>
  (await db.query<{ status: string; cancelled_at: string | null }>(`select status, cancelled_at from appointments where id = $1`, [id]))
    .rows[0]

describe('админка: изменение записей', () => {
  it('мастер ставит статус своей записи; cancelled_at выставляется и снимается автоматически', async () => {
    await asRole(db, 'authenticated', BARBER, `update appointments set status = 'cancelled' where id = '${sergeyAppt}'`)
    expect((await status(sergeyAppt)).cancelled_at).not.toBeNull()
    await asRole(db, 'authenticated', BARBER, `update appointments set status = 'booked' where id = '${sergeyAppt}'`)
    expect(await status(sergeyAppt)).toEqual({ status: 'booked', cancelled_at: null })
  })

  it('мастер не может изменить чужую запись (RLS: 0 строк)', async () => {
    await asRole(db, 'authenticated', BARBER, `update appointments set status = 'no_show' where id = '${adilAppt}'`)
    expect((await status(adilAppt)).status).toBe('booked')
  })

  it('никто из персонала не может напрямую сдвинуть время или цену', async () => {
    await expect(
      asRole(db, 'authenticated', BARBER, `update appointments set starts_at = starts_at + interval '1 hour' where id = '${sergeyAppt}'`),
    ).rejects.toThrow(/permission denied/)
    await expect(
      asRole(db, 'authenticated', OWNER, `update appointments set price = 0 where id = '${adilAppt}'`),
    ).rejects.toThrow(/permission denied/)
  })

  it('owner меняет статус любой записи и отмечает напоминание', async () => {
    await asRole(db, 'authenticated', OWNER, `update appointments set status = 'completed' where id = '${sergeyAppt}'`)
    await asRole(db, 'authenticated', OWNER, `update appointments set reminder_sent_at = now() where id = '${adilAppt}'`)
    expect((await status(sergeyAppt)).status).toBe('completed')
  })

  it('мастер видит телефон клиента для своей записи (calendar select с join)', async () => {
    const res = await asRole<{ n: number }>(
      db,
      'authenticated',
      BARBER,
      `select count(*)::int n from appointments a join clients c on c.id = a.client_id`,
    )
    expect(res.rows[0].n).toBe(1)
  })
})
