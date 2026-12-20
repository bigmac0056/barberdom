-- Строгая проверка доступа к ручным записям, имя на момент записи,
-- атомарный лимит по телефону и безопасный повтор отправки формы.
alter table public.appointments add column client_name_snapshot text;

create table public.booking_requests (
  request_id uuid primary key,
  appointment_id uuid not null references public.appointments(id) on delete cascade,
  fingerprint bytea not null,
  result jsonb not null
);
create index booking_requests_appointment_idx on public.booking_requests (appointment_id);
alter table public.booking_requests enable row level security;
revoke all on table public.booking_requests from public, anon, authenticated;

-- Меняем сигнатуру RPC. Последний параметр необязательный для старых клиентов.
drop function public.create_booking(uuid, timestamptz, text, text, uuid, text);

create or replace function public.create_booking(
  p_service_id  uuid,
  p_starts_at   timestamptz,
  p_name        text,
  p_phone       text,
  p_employee_id uuid    default null,
  p_comment     text    default null,
  p_request_id  uuid    default null
)
returns jsonb
language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  v_shop    shops;
  v_phone   text := public.normalize_phone(p_phone);
  v_name    text := btrim(coalesce(p_name, ''));
  v_client  uuid;
  v_local   date;
  v_cand    record;
  v_appt    appointments;
  v_comment text := nullif(btrim(p_comment), '');
  v_fingerprint bytea;
  v_previous booking_requests;
  v_result jsonb;
begin
  if v_phone is null or length(v_name) not between 1 and 60
     or length(coalesce(p_comment, '')) > 300 or p_starts_at is null or not isfinite(p_starts_at) then
    raise exception 'INVALID_INPUT';
  end if;

  -- Повтор запроса после потери ответа возвращает ту же запись, даже если лимит уже достигнут.
  if p_request_id is not null then
    perform pg_advisory_xact_lock(hashtextextended(p_request_id::text, 0));
    v_fingerprint := sha256(convert_to(jsonb_build_array(
      p_service_id, extract(epoch from p_starts_at), v_name, v_phone, p_employee_id, v_comment
    )::text, 'UTF8'));
    select * into v_previous from booking_requests where request_id = p_request_id;
    if found then
      if v_previous.fingerprint <> v_fingerprint then raise exception 'IDEMPOTENCY_CONFLICT'; end if;
      return v_previous.result;
    end if;
  end if;

  select sh.* into v_shop
  from services s join shops sh on sh.id = s.shop_id
  where s.id = p_service_id and s.is_active;
  if v_shop.id is null then raise exception 'INVALID_INPUT'; end if;

  -- Существующее имя карточки не меняется из-за чужой записи с тем же номером.
  insert into clients (shop_id, phone, name) values (v_shop.id, v_phone, v_name)
  on conflict (shop_id, phone) do nothing;
  -- Блокировка по клиенту держится до конца транзакции: проверка лимита и вставка атомарны.
  select id into strict v_client from clients where shop_id = v_shop.id and phone = v_phone for update;
  if (select count(*) from appointments a where a.client_id = v_client
        and a.status = 'booked' and a.starts_at > now()) >= 3 then
    raise exception 'LIMIT_REACHED';
  end if;

  v_local := (p_starts_at at time zone v_shop.timezone)::date;

  -- Кандидаты: этот рабочий день и предыдущий (ночные слоты после 00:00)
  for v_cand in
    select f.employee_id, f.starts_at, f.ends_at, f.price
    from (
      select * from public._free_slots(p_service_id, v_local, p_employee_id)
      union all
      select * from public._free_slots(p_service_id, v_local - 1, p_employee_id)
    ) f
    join employees e on e.id = f.employee_id
    where f.starts_at = p_starts_at
    order by (select count(*) from appointments a
              where a.employee_id = f.employee_id and a.status = 'booked'
                and (a.starts_at at time zone v_shop.timezone)::date = v_local),
             e.sort_order
  loop
    begin
      insert into appointments (shop_id, employee_id, service_id, client_id,
                                starts_at, ends_at, price, source, comment, client_name_snapshot)
      values (v_shop.id, v_cand.employee_id, p_service_id, v_client,
              v_cand.starts_at, v_cand.ends_at, v_cand.price, 'online', v_comment, v_name)
      returning * into v_appt;

      v_result := jsonb_build_object(
        'appointment_id', v_appt.id,
        'cancel_token',   v_appt.cancel_token,
        'employee_id',    v_appt.employee_id,
        'starts_at',      v_appt.starts_at,
        'ends_at',        v_appt.ends_at,
        'price',          v_appt.price
      );
      if p_request_id is not null then
        insert into booking_requests (request_id, appointment_id, fingerprint, result)
          values (p_request_id, v_appt.id, v_fingerprint, v_result);
      end if;
      return v_result;
    exception when exclusion_violation then
      -- кто-то занял это время у этого мастера за долю секунды — пробуем следующего
      null;
    end;
  end loop;

  raise exception 'SLOT_TAKEN';
end;
$$;

create or replace function public.admin_create_booking(
  p_service_id  uuid,
  p_employee_id uuid,
  p_starts_at   timestamptz,
  p_name        text,
  p_phone       text,
  p_comment     text default null
)
returns jsonb
language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  v_shop   uuid;
  v_dur    int;
  v_price  int;
  v_phone  text := public.normalize_phone(p_phone);
  v_name   text := btrim(coalesce(p_name, ''));
  v_client uuid;
  v_appt   appointments;
begin
  select e.shop_id,
         coalesce(es.duration_override_min, s.duration_min),
         coalesce(es.price_override, s.price)
    into v_shop, v_dur, v_price
  from employees e
  join services s on s.id = p_service_id and s.shop_id = e.shop_id
  left join employee_services es on es.employee_id = e.id and es.service_id = s.id
  where e.id = p_employee_id and e.is_active and s.is_active;

  if v_shop is null then raise exception 'INVALID_INPUT'; end if;
  if not exists (
    select 1 from staff_users su where su.user_id = auth.uid() and su.shop_id = v_shop
      and (su.role in ('owner', 'admin') or (su.role = 'barber' and su.employee_id = p_employee_id))
  ) then raise exception 'FORBIDDEN'; end if;
  if v_phone is null or length(v_name) not between 1 and 60 or p_starts_at is null then
    raise exception 'INVALID_INPUT';
  end if;

  insert into clients (shop_id, phone, name) values (v_shop, v_phone, v_name)
  on conflict (shop_id, phone) do nothing;
  select id into strict v_client from clients where shop_id = v_shop and phone = v_phone for update;

  begin
    insert into appointments (shop_id, employee_id, service_id, client_id, starts_at, ends_at, price, source, comment, client_name_snapshot)
    values (v_shop, p_employee_id, p_service_id, v_client, p_starts_at,
            p_starts_at + make_interval(mins => v_dur), v_price, 'admin', nullif(btrim(p_comment), ''), v_name)
    returning * into v_appt;
  exception when exclusion_violation then
    raise exception 'SLOT_TAKEN';
  end;

  return jsonb_build_object('appointment_id', v_appt.id, 'cancel_token', v_appt.cancel_token);
end;
$$;

create or replace function public.admin_move_booking(
  p_appointment_id uuid,
  p_starts_at      timestamptz,
  p_employee_id    uuid default null
)
returns jsonb
language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  v_appt appointments;
  v_emp  uuid;
  v_dur  int;
begin
  -- Не блокируем и не раскрываем записи вне области доступа сотрудника.
  select a.* into v_appt from appointments a
  where a.id = p_appointment_id and exists (
    select 1 from staff_users su where su.user_id = auth.uid() and su.shop_id = a.shop_id
      and (su.role in ('owner', 'admin') or (su.role = 'barber' and su.employee_id = a.employee_id
        and coalesce(p_employee_id, a.employee_id) = a.employee_id))
  ) for update of a;
  if not found then raise exception 'FORBIDDEN'; end if;
  v_emp := coalesce(p_employee_id, v_appt.employee_id);
  if v_appt.status <> 'booked' then raise exception 'NOT_BOOKED'; end if;

  select coalesce(es.duration_override_min, s.duration_min) into v_dur
  from employees e
  join services s on s.id = v_appt.service_id
  left join employee_services es on es.employee_id = e.id and es.service_id = s.id
  where e.id = v_emp and e.shop_id = v_appt.shop_id and (e.is_active or v_emp = v_appt.employee_id);
  if v_dur is null or p_starts_at is null then raise exception 'INVALID_INPUT'; end if;

  begin
    update appointments
       set starts_at = p_starts_at,
           ends_at = p_starts_at + make_interval(mins => v_dur),
           employee_id = v_emp,
           reminder_sent_at = null   -- время изменилось — напоминание нужно заново
     where id = v_appt.id
     returning * into v_appt;
  exception when exclusion_violation then
    raise exception 'SLOT_TAKEN';
  end;

  return jsonb_build_object('appointment_id', v_appt.id, 'starts_at', v_appt.starts_at,
                            'ends_at', v_appt.ends_at, 'employee_id', v_appt.employee_id);
end;
$$;

create or replace function public.get_booking_by_token(p_token uuid)
returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  select jsonb_build_object(
    'id',              a.id,
    'status',          a.status,
    'starts_at',       a.starts_at,
    'ends_at',         a.ends_at,
    'price',           a.price,
    'service_name_ru', s.name_ru,
    'service_name_kz', s.name_kz,
    'employee_name',   e.name,
    'client_name',     coalesce(a.client_name_snapshot, c.name),
    'timezone',        sh.timezone,
    'can_cancel',      a.status = 'booked'
                       and a.starts_at - make_interval(mins => sh.cancel_before_min) > now()
  )
  from appointments a
  join services s  on s.id = a.service_id
  join employees e on e.id = a.employee_id
  join clients c   on c.id = a.client_id
  join shops sh    on sh.id = a.shop_id
  where a.cancel_token = p_token
$$;

create or replace function public.claim_notifications(p_limit int default 20)
returns jsonb
language sql volatile security definer set search_path = public, pg_temp as $$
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
    'client_name',  coalesce(a.client_name_snapshot, c.name),
    'client_phone', c.phone
  ) order by l.id), '[]'::jsonb)
  from leased l
  join shops sh    on sh.id = l.shop_id
  join appointments a on a.id = l.appointment_id
  join services s  on s.id = a.service_id
  join employees e on e.id = a.employee_id
  join clients c   on c.id = a.client_id
$$;

revoke execute on function public.create_booking(uuid, timestamptz, text, text, uuid, text, uuid) from public;
grant execute on function public.create_booking(uuid, timestamptz, text, text, uuid, text, uuid) to anon, authenticated;
notify pgrst, 'reload schema';
