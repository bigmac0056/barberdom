-- =====================================================================
-- Неделя 5: админка — календарь и статусы
-- 1) Персонал меняет в записи ТОЛЬКО статус / комментарий / отметку
--    напоминания. Время, мастер, цена — только через RPC (неделя 6),
--    чтобы мастер не мог «подвинуть» запись мимо проверок.
-- 2) cancelled_at ставится автоматически при смене статуса.
-- 3) Записи публикуются в Supabase Realtime (календарь обновляется сам).
-- =====================================================================

revoke update on public.appointments from authenticated;
grant update (status, comment, reminder_sent_at) on public.appointments to authenticated;

create or replace function public.tg_appointments_status()
returns trigger language plpgsql as $$
begin
  if new.status = 'cancelled' and old.status <> 'cancelled' then
    new.cancelled_at := now();
  elsif new.status <> 'cancelled' then
    new.cancelled_at := null;
  end if;
  return new;
end;
$$;

drop trigger if exists appointments_status on public.appointments;
create trigger appointments_status
  before update of status on public.appointments
  for each row execute function public.tg_appointments_status();

-- Realtime: только если публикация существует (в Supabase — да)
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables
                     where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'appointments') then
    alter publication supabase_realtime add table public.appointments;
  end if;
end;
$$;
