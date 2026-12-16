-- =====================================================================
-- Неделя 8: Telegram-уведомления в группу салона
-- Очередь (outbox): триггер на appointments кладёт событие в notifications,
-- Edge Function notify-telegram (вызывается pg_cron раз в минуту, см.
-- supabase/telegram-setup.sql) забирает очередь и шлёт в Telegram.
-- Ошибка Telegram → повтор через 1, 5, 15, 60 мин; после 5 попыток —
-- остаётся в журнале неотправленных (видно в админке).
--
-- Что уведомляем: действия НЕ владельца/админа — онлайн-запись и запись,
-- которую мастер сделал сам; отмена клиентом по ссылке или мастером.
-- Свои действия владелец/админ и так знает.
-- =====================================================================

create table public.notifications (
  id               bigint generated always as identity primary key,
  shop_id          uuid not null references public.shops(id) on delete cascade,
  appointment_id   uuid not null references public.appointments(id) on delete cascade,
  kind             text not null check (kind in ('new', 'cancelled')),
  created_at       timestamptz not null default now(),
  sent_at          timestamptz,
  attempts         int not null default 0,
  next_attempt_at  timestamptz not null default now(),
  last_error       text
);
create index notifications_pending_idx on public.notifications (next_attempt_at) where sent_at is null;
create index notifications_appt_idx on public.notifications (appointment_id);

alter table public.notifications enable row level security;
create policy notifications_manager_read on public.notifications for select using (public.is_manager(shop_id));
-- В Supabase новые таблицы по умолчанию доступны anon/authenticated — забираем.
revoke all on public.notifications from anon, authenticated;
grant select on public.notifications to authenticated;

-- ---------------------------------------------------------------------
-- Триггер: событие → очередь
-- ---------------------------------------------------------------------
create or replace function public.tg_appointments_notify()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    if new.source = 'online' or not public.is_manager(new.shop_id) then
      insert into notifications (shop_id, appointment_id, kind) values (new.shop_id, new.id, 'new');
    end if;
  elsif new.status = 'cancelled' and old.status <> 'cancelled' and not public.is_manager(new.shop_id) then
    insert into notifications (shop_id, appointment_id, kind) values (new.shop_id, new.id, 'cancelled');
  end if;
  return null;
end;
$$;

drop trigger if exists appointments_notify on public.appointments;
create trigger appointments_notify
  after insert or update of status on public.appointments
  for each row execute function public.tg_appointments_notify();

-- ---------------------------------------------------------------------
-- Для Edge Function (только service_role):
-- claim_notifications — забрать пачку готовых к отправке (с данными записи)
-- и «арендовать» их на 2 минуты, чтобы параллельный вызов не отправил дважды.
-- Старше суток не шлём: после долгого сбоя группа не получит лавину.
-- ---------------------------------------------------------------------
create or replace function public.claim_notifications(p_limit int default 20)
returns jsonb
language sql volatile security definer set search_path = public as $$
  with picked as (
    select n.id
    from notifications n
    join shops sh on sh.id = n.shop_id
    where n.sent_at is null and n.attempts < 5 and n.next_attempt_at <= now()
      and n.created_at > now() - interval '1 day'
      and sh.telegram_chat_id is not null
    order by n.id
    limit p_limit
    for update of n skip locked
  ), leased as (
    update notifications n set next_attempt_at = now() + interval '2 minutes'
    from picked where n.id = picked.id
    returning n.id, n.kind, n.appointment_id, n.shop_id
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'id',           l.id,
    'kind',         l.kind,
    'chat_id',      sh.telegram_chat_id,
    'timezone',     sh.timezone,
    'starts_at',    a.starts_at,
    'ends_at',      a.ends_at,
    'price',        a.price,
    'source',       a.source,
    'comment',      a.comment,
    'service',      s.name_ru,
    'master',       e.name,
    'client_name',  c.name,
    'client_phone', c.phone
  ) order by l.id), '[]'::jsonb)
  from leased l
  join shops sh    on sh.id = l.shop_id
  join appointments a on a.id = l.appointment_id
  join services s  on s.id = a.service_id
  join employees e on e.id = a.employee_id
  join clients c   on c.id = a.client_id
$$;

-- Итог отправки: p_error = null — отправлено; иначе повтор с паузой 1/5/15/60 мин
create or replace function public.finish_notification(p_id bigint, p_error text default null)
returns void
language sql volatile security definer set search_path = public as $$
  update notifications set
    attempts        = attempts + 1,
    sent_at         = case when p_error is null then now() end,
    last_error      = left(p_error, 500),
    next_attempt_at = case when p_error is null then next_attempt_at
                           else now() + make_interval(mins => (array[1, 5, 15, 60])[least(attempts + 1, 4)]) end
  where id = p_id and sent_at is null
$$;

revoke execute on function public.claim_notifications(int), public.finish_notification(bigint, text)
  from public, anon, authenticated;
grant execute on function public.claim_notifications(int), public.finish_notification(bigint, text) to service_role;
