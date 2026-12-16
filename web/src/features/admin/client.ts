import { createClient } from '@supabase/supabase-js'
import { SUPABASE_ANON_KEY, SUPABASE_URL } from '../../shared/lib/supabase'

/**
 * Полный клиент Supabase (вход + realtime) — только для админки.
 * Этот файл попадает в отдельный чанк, публичные страницы его не грузят.
 */
export const adminDb = createClient(SUPABASE_URL!, SUPABASE_ANON_KEY!, {
  auth: { persistSession: true, autoRefreshToken: true, storageKey: 'bd.admin.auth' },
})
