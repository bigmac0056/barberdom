// Edge Function notify-telegram: забирает очередь notifications и шлёт сообщения в Telegram-группу салона.
// Вызывается pg_cron раз в минуту (supabase/telegram-setup.sql) с заголовком x-notify-secret.
// Один файл без импортов — можно вставить прямо в редактор функций Supabase.
// Секреты функции: TELEGRAM_BOT_TOKEN, NOTIFY_SECRET. SUPABASE_URL и SUPABASE_SERVICE_ROLE_KEY Supabase даёт сам.

export type QueuedNotification = {
  id: number
  kind: 'new' | 'cancelled'
  chat_id: string
  timezone: string
  starts_at: string
  ends_at: string
  price: number
  source: 'online' | 'admin'
  comment: string | null
  service: string
  master: string
  client_name: string
  client_phone: string
}

type Env = { get(key: string): string | undefined }
type Fetch = (url: string, init: RequestInit) => Promise<Response>

const SHOP_NAME = 'BarberDom'
const ADMIN_URL = 'https://barberdom.barberdom-pvl.workers.dev/admin'

const escapeHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

/** +77011112233 → +7 701 111 22 33 */
export function formatPhone(e164: string): string {
  const m = /^\+7(\d{3})(\d{3})(\d{2})(\d{2})$/.exec(e164)
  return m ? `+7 ${m[1]} ${m[2]} ${m[3]} ${m[4]}` : e164
}

const formatPrice = (n: number) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ' ')

function formatWhen(n: QueuedNotification) {
  const day = new Intl.DateTimeFormat('ru-RU', {
    weekday: 'short',
    day: 'numeric',
    month: 'long',
    timeZone: n.timezone,
  }).format(new Date(n.starts_at))
  const time = (iso: string) =>
    new Intl.DateTimeFormat('ru-RU', { hour: '2-digit', minute: '2-digit', timeZone: n.timezone }).format(new Date(iso))
  return { day, start: time(n.starts_at), end: time(n.ends_at) }
}

export function whatsappText(n: QueuedNotification): string {
  const { day, start } = formatWhen(n)
  return n.kind === 'new'
    ? `Здравствуйте, ${n.client_name}! Вы записаны в ${SHOP_NAME}: ${n.service}, ${day}, ${start}, мастер ${n.master}. ` +
        `Адрес: Павлодар, ул. Уральская 42. Если планы изменятся — напишите нам, пожалуйста.`
    : `Здравствуйте, ${n.client_name}! Видим, что запись в ${SHOP_NAME} на ${day}, ${start} отменена. ` +
        `Хотите выбрать другое время? Напишите — подберём.`
}

/** Текст сообщения (HTML) и кнопки для Telegram sendMessage */
export function buildMessage(n: QueuedNotification) {
  const { day, start, end } = formatWhen(n)
  const title =
    n.kind === 'new'
      ? n.source === 'online'
        ? '🆕 <b>Новая онлайн-запись</b>'
        : '🆕 <b>Новая запись (мастер)</b>'
      : '❌ <b>Запись отменена</b>'
  const lines = [
    title,
    `🕐 ${escapeHtml(day)}, ${start}–${end}`,
    `💈 ${escapeHtml(n.service)} · ${formatPrice(n.price)} ₸`,
    `✂️ Мастер: ${escapeHtml(n.master)}`,
    `👤 ${escapeHtml(n.client_name)}, ${formatPhone(n.client_phone)}`,
  ]
  if (n.comment) lines.push(`💬 ${escapeHtml(n.comment)}`)
  const wa = `https://wa.me/${n.client_phone.replace(/\D/g, '')}?text=${encodeURIComponent(whatsappText(n))}`
  return {
    chat_id: n.chat_id,
    text: lines.join('\n'),
    parse_mode: 'HTML',
    link_preview_options: { is_disabled: true },
    reply_markup: {
      inline_keyboard: [[{ text: 'Написать в WhatsApp', url: wa }], [{ text: 'Открыть админку', url: ADMIN_URL }]],
    },
  }
}

/** Один проход: забрать очередь → отправить → отметить итог. Ошибка одной записи не мешает остальным. */
export async function handle(req: Request, env: Env, fetchFn: Fetch = fetch): Promise<Response> {
  const secret = env.get('NOTIFY_SECRET')
  if (!secret || req.headers.get('x-notify-secret') !== secret) return new Response('forbidden', { status: 403 })

  const token = env.get('TELEGRAM_BOT_TOKEN')
  const base = env.get('SUPABASE_URL')
  const key = env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!token || !base || !key) return new Response('missing env', { status: 500 })

  const rpc = async (name: string, body: unknown) => {
    const res = await fetchFn(`${base}/rest/v1/rpc/${name}`, {
      method: 'POST',
      headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
    if (!res.ok) throw new Error(`${name}: ${res.status} ${await res.text()}`)
    return res.status === 204 ? null : res.json()
  }

  const queue = ((await rpc('claim_notifications', { p_limit: 20 })) ?? []) as QueuedNotification[]
  let sent = 0
  for (const n of queue) {
    let error: string | null = null
    try {
      const res = await fetchFn(`https://api.telegram.org/bot${token}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(buildMessage(n)),
      })
      if (!res.ok) error = `Telegram ${res.status}: ${(await res.text()).slice(0, 300)}`
    } catch (e) {
      error = `Telegram: ${e instanceof Error ? e.message : String(e)}`
    }
    await rpc('finish_notification', { p_id: n.id, p_error: error })
    if (!error) sent++
  }
  return Response.json({ claimed: queue.length, sent })
}

type DenoLike = { env: Env; serve(handler: (req: Request) => Promise<Response>): void }
const deno = (globalThis as { Deno?: DenoLike }).Deno
if (deno) deno.serve((req) => handle(req, deno.env))
