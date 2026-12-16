// Edge Function notify-telegram без сети: подменяем fetch и окружение
import { describe, expect, it } from 'vitest'
import {
  buildMessage,
  formatPhone,
  handle,
  type QueuedNotification,
} from '../../supabase/functions/notify-telegram/index.ts'

const N: QueuedNotification = {
  id: 7,
  kind: 'new',
  chat_id: '-1001',
  timezone: 'Asia/Almaty',
  starts_at: '2027-03-01T09:00:00Z', // 14:00 по Павлодару (UTC+5)
  ends_at: '2027-03-01T09:45:00Z',
  price: 5000,
  source: 'online',
  comment: 'без <машинки>',
  service: 'Мужская стрижка',
  master: 'Адиль',
  client_name: 'Иван',
  client_phone: '+77011112233',
}

const env = (vars: Record<string, string>) => ({ get: (k: string) => vars[k] })
const ENV = env({
  NOTIFY_SECRET: 's3cret',
  TELEGRAM_BOT_TOKEN: 'TOKEN',
  SUPABASE_URL: 'https://x.supabase.co',
  SUPABASE_SERVICE_ROLE_KEY: 'srk',
})
const req = (secret?: string) =>
  new Request('https://x/functions/v1/notify-telegram', {
    method: 'POST',
    headers: secret ? { 'x-notify-secret': secret } : {},
  })

/** Фейковый fetch: очередь из claim, ответы Telegram по порядку; пишет все вызовы */
function fakeFetch(queue: QueuedNotification[], telegram: (Response | Error)[]) {
  const calls: { url: string; body: Record<string, unknown> }[] = []
  const fn = async (url: string, init: RequestInit) => {
    calls.push({ url, body: JSON.parse(String(init.body)) })
    if (url.endsWith('/rpc/claim_notifications')) return Response.json(queue)
    if (url.endsWith('/rpc/finish_notification')) return new Response(null, { status: 204 })
    const r = telegram.shift()!
    if (r instanceof Error) throw r
    return r
  }
  return { fn, calls }
}

describe('buildMessage', () => {
  it('время в таймзоне салона, экранирование HTML, кнопка wa.me', () => {
    const m = buildMessage(N)
    expect(m.chat_id).toBe('-1001')
    expect(m.text).toContain('Новая онлайн-запись')
    expect(m.text).toContain('14:00–14:45')
    expect(m.text).toContain('5 000 ₸')
    expect(m.text).toContain('+7 701 111 22 33')
    expect(m.text).toContain('без &lt;машинки&gt;')
    const wa = m.reply_markup.inline_keyboard[0][0].url
    expect(wa.startsWith('https://wa.me/77011112233?text=')).toBe(true)
    expect(decodeURIComponent(wa.split('text=')[1])).toContain('Вы записаны в BarberDom: Мужская стрижка')
  })

  it('отмена — другой заголовок и текст WhatsApp', () => {
    const m = buildMessage({ ...N, kind: 'cancelled', comment: null })
    expect(m.text).toContain('Запись отменена')
    expect(m.text).not.toContain('💬')
    expect(decodeURIComponent(m.reply_markup.inline_keyboard[0][0].url)).toContain('отменена')
  })

  it('formatPhone: казахстанский номер красиво, остальные как есть', () => {
    expect(formatPhone('+77011112233')).toBe('+7 701 111 22 33')
    expect(formatPhone('+4915112345678')).toBe('+4915112345678')
  })
})

describe('handle', () => {
  it('без правильного секрета — 403 и ни одного запроса', async () => {
    const f = fakeFetch([N], [])
    expect((await handle(req(), ENV, f.fn)).status).toBe(403)
    expect((await handle(req('wrong'), ENV, f.fn)).status).toBe(403)
    expect(f.calls).toHaveLength(0)
  })

  it('отправляет и отмечает итог; ошибка одной записи не мешает другой', async () => {
    const f = fakeFetch(
      [N, { ...N, id: 8 }, { ...N, id: 9 }],
      [new Response('{"ok":true}'), new Response('Too Many Requests', { status: 429 }), new Error('network down')],
    )
    const res = await handle(req('s3cret'), ENV, f.fn)
    expect(await res.json()).toEqual({ claimed: 3, sent: 1 })
    const finishes = f.calls.filter((c) => c.url.endsWith('/finish_notification')).map((c) => c.body)
    expect(finishes).toEqual([
      { p_id: 7, p_error: null },
      { p_id: 8, p_error: 'Telegram 429: Too Many Requests' },
      { p_id: 9, p_error: 'Telegram: network down' },
    ])
    expect(f.calls.some((c) => c.url === 'https://api.telegram.org/botTOKEN/sendMessage')).toBe(true)
  })
})
