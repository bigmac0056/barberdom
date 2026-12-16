// Поднимает Postgres в памяти (PGlite) с миграциями и seed из ../supabase.
// Docker и Supabase CLI не нужны. Схема auth эмулируется минимально.
import { PGlite } from '@electric-sql/pglite'
import { btree_gist } from '@electric-sql/pglite/contrib/btree_gist'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

const SUPABASE_DIR = join(import.meta.dirname, '..', '..', 'supabase')

const AUTH_STUB = `
  create role anon nologin;
  create role authenticated nologin;
  create role service_role nologin bypassrls;
  create schema auth;
  create table auth.users (id uuid primary key, email text);
  create function auth.uid() returns uuid language sql stable as $$
    select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
  $$;
  grant usage on schema auth to anon, authenticated;
  grant execute on function auth.uid() to anon, authenticated;
`

export async function createDb({ seed = true } = {}) {
  const db = new PGlite({ extensions: { btree_gist } })
  await db.exec(AUTH_STUB)
  const migrationsDir = join(SUPABASE_DIR, 'migrations')
  for (const file of readdirSync(migrationsDir).filter((f) => f.endsWith('.sql')).sort()) {
    await db.exec(readFileSync(join(migrationsDir, file), 'utf8'))
  }
  if (seed) await db.exec(readFileSync(join(SUPABASE_DIR, 'seed.sql'), 'utf8'))
  return db
}

/** Выполнить запрос от имени роли (anon / authenticated с user id) */
export async function asRole<T>(
  db: PGlite,
  role: 'anon' | 'authenticated' | 'service_role',
  userId: string | null,
  sql: string,
) {
  return db.transaction(async (tx) => {
    await tx.exec(`set local role ${role}`)
    if (userId) await tx.exec(`select set_config('request.jwt.claim.sub', '${userId}', true)`)
    return tx.query<T>(sql)
  })
}

export const SHOP = '00000000-0000-0000-0000-000000000001'
export const ADIL = '00000000-0000-0000-0000-0000000000a1'
export const SERGEY = '00000000-0000-0000-0000-0000000000a2'
