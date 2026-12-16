import type { PGlite } from '@electric-sql/pglite'
import { beforeEach, describe, expect, it } from 'vitest'
import { ADIL, asRole, createDb, SERGEY, SHOP } from './db.ts'

const OWNER = '10000000-0000-0000-0000-000000000001'
const BARBER = '10000000-0000-0000-0000-000000000002' // Сергей
let db: PGlite
let haircut: string

beforeEach(async () => {
  db = await createDb()
  await db.exec(`
    insert into auth.users (id) values ('${OWNER}'), ('${BARBER}');
    insert into staff_users (user_id, shop_id, role, employee_id) values
      ('${OWNER}', '${SHOP}', 'owner', null),
      ('${BARBER}', '${SHOP}', 'barber', '${SERGEY}');
    update shops set telegram_chat_id = '-1001' where id = '${SHOP}';
  `)
  haircut = (await db.query<{ id: string }>(`select id from services where name_ru = 'Мужская стрижка'`)).rows[0].id
})

/** Будущий день салона: онлайн-запись через RPC от anon */
async function onlineBooking(time = '10:00', phone = '+77011112233') {
  const day = (await db.query<{ d: string }>(`select to_char((now() at time zone 'Asia/Almaty')::date + 3, 'YYYY-MM-DD') d`))
    .rows[0].d
  const res = await asRole<{ r: { appointment_id: string; cancel_token: string } }>(
    db,
    'anon',
    null,
    `select create_booking('${haircut}', '${day} ${time}+05', 'Иван', '${phone}', '${ADIL}', 'без машинки') r`,
  )
  return res.rows[0].r
}

const adminBooking = (user: string, emp: string, phone = '+77019998877') =>
  asRole<{ r: { appointment_id: string } }>(
    db,
    'authenticated',
    user,
    `select admin_create_booking('${haircut}', '${emp}', now() + interval '2 days', 'Гость', '${phone}', null) r`,
  ).then((r) => r.rows[0].r.appointment_id)

const queue = async () =>
  (await db.query<{ kind: string; appointment_id: string }>(`select kind, appointment_id from notifications order by id`))
    .rows

type Claimed = { id: number; kind: string; chat_id: string; service: string; master: string; client_phone: string }
const claim = async () =>
  (await asRole<{ r: Claimed[] }>(db, 'service_role', null, `select claim_notifications(20) r`)).rows[0].r
const finish = (id: number, error: string | null) =>
  asRole(db, 'service_role', null, `select finish_notification(${id}, ${error ? `'${error}'` : 'null'})`)

describe('очередь уведомлений: что попадает', () => {
  it('онлайн-запись и отмена клиентом по ссылке → new + cancelled', async () => {
    const r = await onlineBooking()
    await asRole(db, 'anon', null, `select cancel_booking('${r.cancel_token}')`)
    expect(await queue()).toEqual([
      { kind: 'new', appointment_id: r.appointment_id },
      { kind: 'cancelled', appointment_id: r.appointment_id },
    ])
  })

  it('владелец сам записал и сам отменил — без уведомлений', async () => {
    const id = await adminBooking(OWNER, ADIL)
    await asRole(db, 'authenticated', OWNER, `update appointments set status = 'cancelled' where id = '${id}'`)
    expect(await queue()).toEqual([])
  })

  it('мастер записал к себе и отменил — уведомления владельцу', async () => {
    const id = await adminBooking(BARBER, SERGEY)
    await asRole(db, 'authenticated', BARBER, `update appointments set status = 'cancelled' where id = '${id}'`)
    expect((await queue()).map((q) => q.kind)).toEqual(['new', 'cancelled'])
  })

  it('смена статуса на «пришёл» — без уведомления', async () => {
    const r = await onlineBooking()
    await asRole(db, 'authenticated', OWNER, `update appointments set status = 'completed' where id = '${r.appointment_id}'`)
    expect((await queue()).map((q) => q.kind)).toEqual(['new'])
  })
})

describe('отправка: claim / finish', () => {
  it('claim отдаёт данные записи и не отдаёт повторно (аренда 2 мин)', async () => {
    await onlineBooking()
    const [n] = await claim()
    expect(n).toMatchObject({
      kind: 'new',
      chat_id: '-1001',
      service: 'Мужская стрижка',
      master: 'Адиль',
      client_phone: '+77011112233',
      comment: 'без машинки',
    })
    expect(await claim()).toEqual([])
  })

  it('успех → sent_at; ошибка → повтор через минуту, после 5 попыток — больше не берём', async () => {
    await onlineBooking()
    const [n] = await claim()
    await finish(n.id, 'Telegram 500')
    const row = async () =>
      (
        await db.query<{ attempts: number; sent: boolean; err: string; wait: number }>(
          `select attempts, sent_at is not null sent, last_error err,
                  round(extract(epoch from next_attempt_at - now()) / 60)::int wait from notifications`,
        )
      ).rows[0]
    expect(await row()).toMatchObject({ attempts: 1, sent: false, err: 'Telegram 500', wait: 1 })

    // имитируем, что время подошло, и ещё 4 неудачи
    for (let i = 0; i < 4; i++) {
      await db.exec(`update notifications set next_attempt_at = now() - interval '1 second'`)
      const [again] = await claim()
      await finish(again.id, 'Telegram 500')
    }
    expect((await row()).attempts).toBe(5)
    await db.exec(`update notifications set next_attempt_at = now() - interval '1 second'`)
    expect(await claim()).toEqual([])
  })

  it('успешная отправка закрывает уведомление', async () => {
    await onlineBooking()
    const [n] = await claim()
    await finish(n.id, null)
    await db.exec(`update notifications set next_attempt_at = now() - interval '1 second'`)
    expect(await claim()).toEqual([])
    expect((await db.query<{ s: boolean }>(`select sent_at is not null s from notifications`)).rows[0].s).toBe(true)
  })

  it('без chat_id и старше суток — не отправляем', async () => {
    await onlineBooking()
    await db.exec(`update shops set telegram_chat_id = null`)
    expect(await claim()).toEqual([])
    await db.exec(`update shops set telegram_chat_id = '-1001';
                   update notifications set created_at = now() - interval '25 hours'`)
    expect(await claim()).toEqual([])
  })
})

describe('права', () => {
  it('anon и персонал не могут забирать очередь; мастер не видит журнал, владелец видит', async () => {
    await onlineBooking()
    await expect(asRole(db, 'anon', null, `select claim_notifications(20)`)).rejects.toThrow(/permission denied/)
    await expect(asRole(db, 'authenticated', OWNER, `select finish_notification(1, null)`)).rejects.toThrow(
      /permission denied/,
    )
    await expect(asRole(db, 'anon', null, `select * from notifications`)).rejects.toThrow(/permission denied/)
    const barber = await asRole(db, 'authenticated', BARBER, `select * from notifications`)
    expect(barber.rows).toHaveLength(0)
    const owner = await asRole(db, 'authenticated', OWNER, `select * from notifications`)
    expect(owner.rows).toHaveLength(1)
    await expect(asRole(db, 'authenticated', OWNER, `delete from notifications`)).rejects.toThrow(/permission denied/)
  })
})
