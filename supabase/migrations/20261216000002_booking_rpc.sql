-- =====================================================================
-- Неделя 2: логика записи (SPEC.md §5)
--   _free_slots            — ядро: свободные окна мастера(ов) на рабочий день
--   get_available_slots    — публичный: время на дату (для «любого» — список мастеров)
--   get_available_dates    — публичный: какие дни вообще есть свободные
--   create_booking         — публичный: атомарная запись
--   get_booking_by_token   — публичный: данные записи по ссылке
--   cancel_booking         — публичный: отмена клиентом
-- Ошибки — exception с кодом в message: INVALID_INPUT, SLOT_TAKEN,
-- LIMIT_REACHED, NOT_FOUND, NOT_CANCELLABLE, TOO_LATE.
-- =====================================================================

-- ---------------------------------------------------------------------
-- Нормализация телефона KZ/RU → E.164 (+7XXXXXXXXXX). null — если невалиден.
-- ---------------------------------------------------------------------
create or replace function public.normalize_phone(p_phone text)
returns text language sql immutable as $$
  select case
    when d ~ '^[78][0-9]{10}$' then '+7' || substr(d, 2)
    when d ~ '^[0-9]{10}$'     then '+7' || d
    else null
  end
  from (select regexp_replace(coalesce(p_phone, ''), '[^0-9]', '', 'g') as d) x
$$;

-- ---------------------------------------------------------------------
-- Ядро расчёта. p_date — РАБОЧИЙ день (смена 09:00–01:00 понедельника
-- включает 00:00–01:00 вторника). p_now — для тестов.
-- Слоты идут от начала смены с шагом shops.slot_step_min.
-- ---------------------------------------------------------------------
create or replace function public._free_slots(
  p_service_id  uuid,
  p_date        date,
  p_employee_id uuid default null,
  p_now         timestamptz default now()
)
returns table (employee_id uuid, starts_at timestamptz, ends_at timestamptz, price int)
language sql stable security definer set search_path = public as $$
  with svc as (
    select s.id, s.shop_id, s.duration_min, s.price
    from services s
    where s.id = p_service_id and s.is_active
  ),
  shop as (
    select sh.* from shops sh join svc on svc.shop_id = sh.id
  ),
  emp as (
    select e.id,
           coalesce(es.duration_override_min, svc.duration_min) as dur,
           coalesce(es.price_override, svc.price)               as price
    from svc
    join employees e          on e.shop_id = svc.shop_id and e.is_active
    join employee_services es on es.employee_id = e.id and es.service_id = svc.id
    where p_employee_id is null or e.id = p_employee_id
  ),
  bounds as (
    -- окно, в котором вообще можно записываться
    select p_now + make_interval(mins => shop.min_lead_min) as earliest,
           (p_now at time zone shop.timezone)::date             as today_local,
           shop.max_days_ahead, shop.slot_step_min, shop.timezone
    from shop
  ),
  shifts as (
    select emp.id as employee_id, emp.dur, emp.price,
           (p_date + wh.start_time) at time zone b.timezone as shift_start,
           (p_date + wh.end_time
              + case when wh.end_time <= wh.start_time then interval '1 day' else interval '0' end
           ) at time zone b.timezone                          as shift_end,
           b.slot_step_min, b.earliest
    from emp
    join working_hours wh on wh.employee_id = emp.id
    cross join bounds b
    where wh.weekday = extract(isodow from p_date)
      and p_date between b.today_local - 1 and b.today_local + b.max_days_ahead
  ),
  candidates as (
    select sh.employee_id, t as starts_at, t + make_interval(mins => sh.dur) as ends_at, sh.price, sh.earliest
    from shifts sh
    cross join lateral generate_series(
      sh.shift_start,
      sh.shift_end - make_interval(mins => sh.dur),
      make_interval(mins => sh.slot_step_min)
    ) as t
  )
  select c.employee_id, c.starts_at, c.ends_at, c.price
  from candidates c
  where c.starts_at >= c.earliest
    and not exists (
      select 1 from appointments a
      where a.employee_id = c.employee_id
        and a.status in ('booked', 'completed')
        and tstzrange(a.starts_at, a.ends_at, '[)') && tstzrange(c.starts_at, c.ends_at, '[)')
    )
    and not exists (
      select 1 from time_off o
      where o.employee_id = c.employee_id
        and tstzrange(o.starts_at, o.ends_at, '[)') && tstzrange(c.starts_at, c.ends_at, '[)')
    )
$$;

-- ---------------------------------------------------------------------
-- Публичный: свободное время на рабочий день.
-- local_time — время в таймзоне салона ('HH24:MI'), is_night — после полуночи.
-- ---------------------------------------------------------------------
create or replace function public.get_available_slots(
  p_service_id  uuid,
  p_date        date,
  p_employee_id uuid default null
)
returns table (starts_at timestamptz, local_time text, is_night boolean, employee_ids uuid[])
language sql stable security definer set search_path = public as $$
  select f.starts_at,
         to_char(f.starts_at at time zone sh.timezone, 'HH24:MI'),
         (f.starts_at at time zone sh.timezone)::date > p_date,
         array_agg(f.employee_id order by e.sort_order, e.name)
  from public._free_slots(p_service_id, p_date, p_employee_id) f
  join employees e on e.id = f.employee_id
  join shops sh    on sh.id = e.shop_id
  group by f.starts_at, sh.timezone
  order by f.starts_at
$$;

-- ---------------------------------------------------------------------
-- Публичный: дни с количеством свободных слотов (от сегодня до max_days_ahead).
-- ---------------------------------------------------------------------
create or replace function public.get_available_dates(
  p_service_id  uuid,
  p_employee_id uuid default null
)
returns table (day date, slots int)
language sql stable security definer set search_path = public as $$
  with b as (
    select (now() at time zone sh.timezone)::date as today, sh.max_days_ahead
    from services s join shops sh on sh.id = s.shop_id
    where s.id = p_service_id
  )
  select d::date,
         (select count(distinct f.starts_at)::int
            from public._free_slots(p_service_id, d::date, p_employee_id) f)
  from b, generate_series(b.today, b.today + b.max_days_ahead, interval '1 day') d
  order by 1
$$;

-- ---------------------------------------------------------------------
-- Публичный: создать запись.
-- p_employee_id = null → «любой мастер»: берём наименее загруженного в этот день.
-- Финальная гарантия от гонок — exclusion constraint appointments_no_overlap.
-- ---------------------------------------------------------------------
create or replace function public.create_booking(
  p_service_id  uuid,
  p_starts_at   timestamptz,
  p_name        text,
  p_phone       text,
  p_employee_id uuid    default null,
  p_comment     text    default null
)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  v_shop    shops;
  v_phone   text := public.normalize_phone(p_phone);
  v_name    text := btrim(coalesce(p_name, ''));
  v_client  uuid;
  v_local   date;
  v_cand    record;
  v_appt    appointments;
begin
  select sh.* into v_shop
  from services s join shops sh on sh.id = s.shop_id
  where s.id = p_service_id and s.is_active;

  if v_shop.id is null or v_phone is null or length(v_name) not between 1 and 60
     or length(coalesce(p_comment, '')) > 300 then
    raise exception 'INVALID_INPUT';
  end if;

  -- Антиспам: не больше 3 активных будущих записей на один телефон
  if (select count(*) from appointments a join clients c on c.id = a.client_id
      where c.shop_id = v_shop.id and c.phone = v_phone
        and a.status = 'booked' and a.starts_at > now()) >= 3 then
    raise exception 'LIMIT_REACHED';
  end if;

  v_local := (p_starts_at at time zone v_shop.timezone)::date;

  insert into clients (shop_id, phone, name)
  values (v_shop.id, v_phone, v_name)
  on conflict (shop_id, phone) do update set name = excluded.name
  returning id into v_client;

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
                                starts_at, ends_at, price, source, comment)
      values (v_shop.id, v_cand.employee_id, p_service_id, v_client,
              v_cand.starts_at, v_cand.ends_at, v_cand.price, 'online', nullif(btrim(p_comment), ''))
      returning * into v_appt;

      return jsonb_build_object(
        'appointment_id', v_appt.id,
        'cancel_token',   v_appt.cancel_token,
        'employee_id',    v_appt.employee_id,
        'starts_at',      v_appt.starts_at,
        'ends_at',        v_appt.ends_at,
        'price',          v_appt.price
      );
    exception when exclusion_violation then
      -- кто-то занял это время у этого мастера за долю секунды — пробуем следующего
      null;
    end;
  end loop;

  raise exception 'SLOT_TAKEN';
end;
$$;

-- ---------------------------------------------------------------------
-- Публичный: запись по токену из ссылки /b/:token
-- ---------------------------------------------------------------------
create or replace function public.get_booking_by_token(p_token uuid)
returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'id',              a.id,
    'status',          a.status,
    'starts_at',       a.starts_at,
    'ends_at',         a.ends_at,
    'price',           a.price,
    'service_name_ru', s.name_ru,
    'service_name_kz', s.name_kz,
    'employee_name',   e.name,
    'client_name',     c.name,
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

-- ---------------------------------------------------------------------
-- Публичный: отмена клиентом (не позже cancel_before_min до начала)
-- ---------------------------------------------------------------------
create or replace function public.cancel_booking(p_token uuid)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  v_appt appointments;
  v_before int;
begin
  select * into v_appt from appointments where cancel_token = p_token for update;
  if v_appt.id is null then raise exception 'NOT_FOUND'; end if;

  select cancel_before_min into v_before from shops where id = v_appt.shop_id;
  if v_appt.status <> 'booked' then raise exception 'NOT_CANCELLABLE'; end if;
  if v_appt.starts_at - make_interval(mins => v_before) <= now() then raise exception 'TOO_LATE'; end if;

  update appointments set status = 'cancelled', cancelled_at = now() where id = v_appt.id;
  return public.get_booking_by_token(p_token);
end;
$$;

-- ---------------------------------------------------------------------
-- Права: ядро скрыто, публичные функции доступны всем
-- ---------------------------------------------------------------------
revoke execute on function public._free_slots(uuid, date, uuid, timestamptz) from public, anon, authenticated;
grant execute on function
  public.normalize_phone(text),
  public.get_available_slots(uuid, date, uuid),
  public.get_available_dates(uuid, uuid),
  public.create_booking(uuid, timestamptz, text, text, uuid, text),
  public.get_booking_by_token(uuid),
  public.cancel_booking(uuid)
to anon, authenticated;
