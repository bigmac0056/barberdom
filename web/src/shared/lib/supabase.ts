import { PostgrestClient } from '@supabase/postgrest-js'

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined

/**
 * Лёгкий клиент только для запросов к БД (таблицы + RPC) — для публичных страниц.
 * Полный supabase-js (вход, realtime) тянет ~4× больше кода; его грузим лениво
 * только в админке (неделя 5) через `import('@supabase/supabase-js')`.
 * null, пока не заданы переменные окружения (см. web/.env.example).
 */
export const supabase: PostgrestClient | null =
  url && anonKey ? new PostgrestClient(`${url}/rest/v1`, { headers: { apikey: anonKey } }) : null

export const SUPABASE_URL = url
export const SUPABASE_ANON_KEY = anonKey
export const SHOP_ID = '00000000-0000-0000-0000-000000000001'
