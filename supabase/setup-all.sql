-- СГЕНЕРИРОВАНО build-setup.sh из migrations/*.sql + seed.sql — не редактировать вручную.
-- Для НОВОГО пустого проекта: вставить целиком в Supabase → SQL Editor → Run.

-- ===== migrations/20261216000001_init.sql =====
-- =====================================================================
-- BarberDom MVP — схема БД (SPEC.md §3)
-- Все времена timestamptz (UTC). Таймзона салона — shops.timezone.
-- Деньги — integer, тенге.
-- =====================================================================

create extension if not exists btree_gist;

-- ---------------------------------------------------------------------
-- Салон
-- ---------------------------------------------------------------------
create table public.shops (
  id                 uuid primary key default gen_random_uuid(),
  name               text not null,
  slug               text not null unique,
  phone              text,
  address            text,
  timezone           text not null default 'Asia/Almaty',
  slot_step_min      int  not null default 30 check (slot_step_min in (10, 15, 20, 30, 60)),
  min_lead_min       int  not null default 30 check (min_lead_min >= 0),
  max_days_ahead     int  not null default 14 check (max_days_ahead between 1 and 90),
  cancel_before_min  int  not null default 60 check (cancel_before_min >= 0),
  telegram_chat_id   text,
  created_at         timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- Мастера
-- ---------------------------------------------------------------------
create table public.employees (
  id          uuid primary key default gen_random_uuid(),
  shop_id     uuid not null references public.shops(id) on delete cascade,
  name        text not null,
  photo_url   text,
  bio_ru      text,
  bio_kz      text,
  is_active   boolean not null default true,
  sort_order  int not null default 0,
  created_at  timestamptz not null default now()
);
create index employees_shop_idx on public.employees (shop_id);

-- ---------------------------------------------------------------------
-- Доступ в админку (связь auth.users ↔ салон ↔ роль)
-- ---------------------------------------------------------------------
create table public.staff_users (
  user_id      uuid primary key references auth.users(id) on delete cascade,
  shop_id      uuid not null references public.shops(id) on delete cascade,
  role         text not null check (role in ('owner', 'admin', 'barber')),
  employee_id  uuid references public.employees(id) on delete set null,
  created_at   timestamptz not null default now(),
  check (role <> 'barber' or employee_id is not null)
);

-- ---------------------------------------------------------------------
-- Услуги
-- ---------------------------------------------------------------------
create table public.services (
  id            uuid primary key default gen_random_uuid(),
  shop_id       uuid not null references public.shops(id) on delete cascade,
  name_ru       text not null,
  name_kz       text not null,
  duration_min  int  not null check (duration_min > 0 and duration_min <= 480),
  price         int  not null check (price >= 0),
  is_active     boolean not null default true,
  sort_order    int not null default 0,
  created_at    timestamptz not null default now()
);
create index services_shop_idx on public.services (shop_id);

-- Кто какие услуги делает (M:N), опционально своя цена/длительность
create table public.employee_services (
  employee_id           uuid not null references public.employees(id) on delete cascade,
  service_id            uuid not null references public.services(id) on delete cascade,
  price_override        int check (price_override >= 0),
  duration_override_min int check (duration_override_min > 0),
  primary key (employee_id, service_id)
);

-- ---------------------------------------------------------------------
-- График: недельный шаблон. Смена может переходить через полночь:
-- end_time <= start_time ⇒ конец на следующий календарный день.
-- weekday — ISO: 1 = пн … 7 = вс (день НАЧАЛА смены).
-- ---------------------------------------------------------------------
create table public.working_hours (
  id           uuid primary key default gen_random_uuid(),
  employee_id  uuid not null references public.employees(id) on delete cascade,
  weekday      smallint not null check (weekday between 1 and 7),
  start_time   time not null,
  end_time     time not null,
  check (end_time <> start_time)
);
create index working_hours_emp_idx on public.working_hours (employee_id, weekday);

-- Исключения: отпуск, больничный, перерыв, ранний уход
create table public.time_off (
  id           uuid primary key default gen_random_uuid(),
  employee_id  uuid not null references public.employees(id) on delete cascade,
  starts_at    timestamptz not null,
  ends_at      timestamptz not null,
  reason       text,
  created_at   timestamptz not null default now(),
  check (ends_at > starts_at)
);
create index time_off_emp_idx on public.time_off (employee_id, starts_at);

-- ---------------------------------------------------------------------
-- Клиенты (без регистрации; ключ — телефон в E.164)
-- ---------------------------------------------------------------------
create table public.clients (
  id          uuid primary key default gen_random_uuid(),
  shop_id     uuid not null references public.shops(id) on delete cascade,
  phone       text not null check (phone ~ '^\+[1-9][0-9]{7,14}$'),
  name        text not null,
  notes       text,
  created_at  timestamptz not null default now(),
  unique (shop_id, phone)
);

-- ---------------------------------------------------------------------
-- Записи
-- ---------------------------------------------------------------------
create table public.appointments (
  id                uuid primary key default gen_random_uuid(),
  shop_id           uuid not null references public.shops(id) on delete cascade,
  employee_id       uuid not null references public.employees(id),
  service_id        uuid not null references public.services(id),
  client_id         uuid not null references public.clients(id),
  starts_at         timestamptz not null,
  ends_at           timestamptz not null,
  price             int not null check (price >= 0),
  status            text not null default 'booked'
                    check (status in ('booked', 'completed', 'no_show', 'cancelled')),
  source            text not null default 'online' check (source in ('online', 'admin')),
  cancel_token      uuid not null default gen_random_uuid() unique,
  comment           text,
  reminder_sent_at  timestamptz,
  created_at        timestamptz not null default now(),
  cancelled_at      timestamptz,
  check (ends_at > starts_at),

  -- ГЛАВНАЯ ЗАЩИТА ОТ ДВОЙНОЙ ЗАПИСИ: у одного мастера не может быть
  -- двух пересекающихся активных записей. Отмена освобождает время.
  constraint appointments_no_overlap exclude using gist (
    employee_id with =,
    tstzrange(starts_at, ends_at, '[)') with &&
  ) where (status in ('booked', 'completed'))
);
create index appointments_emp_time_idx on public.appointments (employee_id, starts_at);
create index appointments_shop_time_idx on public.appointments (shop_id, starts_at);
create index appointments_client_idx on public.appointments (client_id);

-- =====================================================================
-- Хелперы для RLS
-- =====================================================================
create or replace function public.staff_role(p_shop uuid)
returns text language sql stable security definer set search_path = public as $$
  select role from public.staff_users where user_id = auth.uid() and shop_id = p_shop
$$;

create or replace function public.is_manager(p_shop uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(public.staff_role(p_shop) in ('owner', 'admin'), false)
$$;

create or replace function public.is_staff(p_shop uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.staff_role(p_shop) is not null
$$;

create or replace function public.my_employee_id()
returns uuid language sql stable security definer set search_path = public as $$
  select employee_id from public.staff_users where user_id = auth.uid()
$$;

create or replace function public.employee_shop(p_employee uuid)
returns uuid language sql stable security definer set search_path = public as $$
  select shop_id from public.employees where id = p_employee
$$;

-- =====================================================================
-- RLS: anon видит только справочники; клиентские действия — через RPC
-- (неделя 2). Owner/admin — всё в своём салоне. Barber — только своё.
-- =====================================================================
alter table public.shops             enable row level security;
alter table public.employees         enable row level security;
alter table public.staff_users       enable row level security;
alter table public.services          enable row level security;
alter table public.employee_services enable row level security;
alter table public.working_hours     enable row level security;
alter table public.time_off          enable row level security;
alter table public.clients           enable row level security;
alter table public.appointments      enable row level security;

-- shops
create policy shops_public_read on public.shops for select using (true);
create policy shops_manager_update on public.shops for update
  using (public.is_manager(id)) with check (public.is_manager(id));

-- employees
create policy employees_public_read on public.employees for select
  using (is_active or public.is_staff(shop_id));
create policy employees_manager_write on public.employees for all
  using (public.is_manager(shop_id)) with check (public.is_manager(shop_id));

-- services
create policy services_public_read on public.services for select
  using (is_active or public.is_staff(shop_id));
create policy services_manager_write on public.services for all
  using (public.is_manager(shop_id)) with check (public.is_manager(shop_id));

-- employee_services
create policy emp_services_public_read on public.employee_services for select using (true);
create policy emp_services_manager_write on public.employee_services for all
  using (public.is_manager(public.employee_shop(employee_id)))
  with check (public.is_manager(public.employee_shop(employee_id)));

-- working_hours: публичные (нужны для показа «работает сегодня»), правит manager
create policy working_hours_public_read on public.working_hours for select using (true);
create policy working_hours_manager_write on public.working_hours for all
  using (public.is_manager(public.employee_shop(employee_id)))
  with check (public.is_manager(public.employee_shop(employee_id)));

-- time_off: видит персонал; manager — всем, barber — себе
create policy time_off_staff_read on public.time_off for select
  using (public.is_staff(public.employee_shop(employee_id)));
create policy time_off_write on public.time_off for all
  using (public.is_manager(public.employee_shop(employee_id)) or employee_id = public.my_employee_id())
  with check (public.is_manager(public.employee_shop(employee_id)) or employee_id = public.my_employee_id());

-- staff_users: каждый видит себя, owner управляет всеми
create policy staff_self_read on public.staff_users for select
  using (user_id = auth.uid() or public.staff_role(shop_id) = 'owner');
create policy staff_owner_write on public.staff_users for all
  using (public.staff_role(shop_id) = 'owner') with check (public.staff_role(shop_id) = 'owner');

-- clients: читает персонал салона, пишет manager
create policy clients_staff_read on public.clients for select using (public.is_staff(shop_id));
create policy clients_manager_write on public.clients for all
  using (public.is_manager(shop_id)) with check (public.is_manager(shop_id));

-- appointments: manager — всё; barber — читать и менять статус своих
create policy appointments_manager_all on public.appointments for all
  using (public.is_manager(shop_id)) with check (public.is_manager(shop_id));
create policy appointments_barber_read on public.appointments for select
  using (employee_id = public.my_employee_id());
create policy appointments_barber_update on public.appointments for update
  using (employee_id = public.my_employee_id())
  with check (employee_id = public.my_employee_id());

-- =====================================================================
-- Права для ролей Data API (RLS всё равно ограничивает строки)
-- =====================================================================
grant usage on schema public to anon, authenticated;
grant select on public.shops, public.employees, public.services,
                public.employee_services, public.working_hours to anon;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant execute on function public.staff_role(uuid), public.is_manager(uuid), public.is_staff(uuid),
                         public.my_employee_id(), public.employee_shop(uuid) to anon, authenticated;

-- ===== migrations/20261216000002_booking_rpc.sql =====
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

-- ===== migrations/20261217000003_admin_calendar.sql =====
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

-- ===== migrations/20261217000004_admin_booking.sql =====
-- =====================================================================
-- Неделя 6: действия администратора
--   admin_create_booking  — ручная запись (звонок / пришёл с улицы)
--   admin_move_booking    — перенос записи на другое время / к другому мастеру
--   admin_create_employee — новый мастер сразу с графиком и всеми услугами
-- Права: owner/admin — всё в своём салоне; barber — только к себе.
-- Защита от пересечений — тот же exclusion constraint → 'SLOT_TAKEN'.
-- Ручная запись НЕ ограничена сеткой, «за 30 мин» и лимитом на телефон:
-- администратор видит ситуацию и решает сам.
-- =====================================================================

create or replace function public.admin_create_booking(
  p_service_id  uuid,
  p_employee_id uuid,
  p_starts_at   timestamptz,
  p_name        text,
  p_phone       text,
  p_comment     text default null
)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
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
  where e.id = p_employee_id;

  if v_shop is null then raise exception 'INVALID_INPUT'; end if;
  if not (public.is_manager(v_shop) or p_employee_id = public.my_employee_id()) then
    raise exception 'FORBIDDEN';
  end if;
  if v_phone is null or length(v_name) not between 1 and 60 or p_starts_at is null then
    raise exception 'INVALID_INPUT';
  end if;

  insert into clients (shop_id, phone, name) values (v_shop, v_phone, v_name)
  on conflict (shop_id, phone) do update set name = excluded.name
  returning id into v_client;

  begin
    insert into appointments (shop_id, employee_id, service_id, client_id, starts_at, ends_at, price, source, comment)
    values (v_shop, p_employee_id, p_service_id, v_client, p_starts_at,
            p_starts_at + make_interval(mins => v_dur), v_price, 'admin', nullif(btrim(p_comment), ''))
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
language plpgsql volatile security definer set search_path = public as $$
declare
  v_appt appointments;
  v_emp  uuid;
  v_dur  int;
begin
  select * into v_appt from appointments where id = p_appointment_id for update;
  if v_appt.id is null then raise exception 'NOT_FOUND'; end if;

  v_emp := coalesce(p_employee_id, v_appt.employee_id);
  -- manager — что угодно; мастер — только свою запись и только у себя
  if not (public.is_manager(v_appt.shop_id)
          or (v_appt.employee_id = public.my_employee_id() and v_emp = v_appt.employee_id)) then
    raise exception 'FORBIDDEN';
  end if;
  if v_appt.status <> 'booked' then raise exception 'NOT_BOOKED'; end if;

  select coalesce(es.duration_override_min, s.duration_min) into v_dur
  from employees e
  join services s on s.id = v_appt.service_id
  left join employee_services es on es.employee_id = e.id and es.service_id = s.id
  where e.id = v_emp and e.shop_id = v_appt.shop_id;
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

create or replace function public.admin_create_employee(p_name text)
returns uuid
language plpgsql volatile security definer set search_path = public as $$
declare
  v_shop uuid;
  v_id   uuid;
begin
  select shop_id into v_shop from staff_users
  where user_id = auth.uid() and role in ('owner', 'admin');
  if v_shop is null then raise exception 'FORBIDDEN'; end if;
  if length(btrim(coalesce(p_name, ''))) not between 1 and 40 then raise exception 'INVALID_INPUT'; end if;

  insert into employees (shop_id, name, sort_order)
  values (v_shop, btrim(p_name),
          coalesce((select max(sort_order) from employees where shop_id = v_shop), 0) + 1)
  returning id into v_id;

  -- по умолчанию: все активные услуги и полная смена салона каждый день
  insert into employee_services (employee_id, service_id)
  select v_id, s.id from services s where s.shop_id = v_shop and s.is_active;

  insert into working_hours (employee_id, weekday, start_time, end_time)
  select v_id, d, '09:00', '01:00' from generate_series(1, 7) d;

  return v_id;
end;
$$;

revoke execute on function
  public.admin_create_booking(uuid, uuid, timestamptz, text, text, text),
  public.admin_move_booking(uuid, timestamptz, uuid),
  public.admin_create_employee(text)
from public, anon;
grant execute on function
  public.admin_create_booking(uuid, uuid, timestamptz, text, text, text),
  public.admin_move_booking(uuid, timestamptz, uuid),
  public.admin_create_employee(text)
to authenticated;

-- ===== migrations/20261218000005_schedule_clients_stats.sql =====
-- =====================================================================
-- Неделя 7: график мастеров, записи вне графика, клиенты, статистика.
-- =====================================================================

-- ---------------------------------------------------------------------
-- Клиенты: мастер видит только тех, кто записывался к нему (раньше — всех).
-- ---------------------------------------------------------------------
drop policy if exists clients_staff_read on public.clients;
create policy clients_staff_read on public.clients for select using (
  public.is_manager(shop_id)
  or exists (
    select 1 from public.appointments a
    where a.client_id = clients.id and a.employee_id = public.my_employee_id()
  )
);

-- ---------------------------------------------------------------------
-- Запись вне графика: не попадает целиком ни в одну смену мастера
-- (смена могла начаться накануне и перейти через полночь) или пересекает
-- выходной/перерыв. Вычисляемое поле для PostgREST: select=...,out_of_schedule
-- ---------------------------------------------------------------------
create or replace function public.out_of_schedule(a public.appointments)
returns boolean
language sql stable set search_path = public as $$
  select not exists (
      select 1
      from working_hours wh
      cross join lateral (
        select d::date as d
        from generate_series(
          (a.starts_at at time zone 'Asia/Almaty')::date - 1,
          (a.starts_at at time zone 'Asia/Almaty')::date,
          interval '1 day'
        ) d
      ) days
      where wh.employee_id = a.employee_id
        and wh.weekday = extract(isodow from days.d)
        and a.starts_at >= (days.d + wh.start_time) at time zone 'Asia/Almaty'
        and a.ends_at   <= (days.d + wh.end_time
                              + case when wh.end_time <= wh.start_time then interval '1 day' else interval '0' end
                           ) at time zone 'Asia/Almaty'
    )
    or exists (
      select 1 from time_off o
      where o.employee_id = a.employee_id
        and tstzrange(o.starts_at, o.ends_at, '[)') && tstzrange(a.starts_at, a.ends_at, '[)')
    )
$$;
grant execute on function public.out_of_schedule(public.appointments) to authenticated;

-- ---------------------------------------------------------------------
-- Сохранить недельный график мастера целиком (атомарно).
-- p_hours: [{"weekday":1,"start":"09:00","end":"01:00"}, ...]
-- Интервалы не должны пересекаться (с учётом перехода через полночь и вс→пн).
-- Возвращает число будущих активных записей, оказавшихся вне нового графика.
-- ---------------------------------------------------------------------
create or replace function public.admin_set_working_hours(p_employee_id uuid, p_hours jsonb)
returns int
language plpgsql security definer set search_path = public as $$
declare
  v_shop uuid := public.employee_shop(p_employee_id);
  v_outside int;
begin
  if v_shop is null or not public.is_manager(v_shop) then
    raise exception 'FORBIDDEN';
  end if;
  if jsonb_typeof(p_hours) <> 'array' or jsonb_array_length(p_hours) > 28 then
    raise exception 'INVALID_INPUT';
  end if;

  drop table if exists _wh;
  create temp table _wh on commit drop as
  select (h->>'weekday')::smallint as weekday,
         (h->>'start')::time      as start_time,
         (h->>'end')::time        as end_time
  from jsonb_array_elements(p_hours) h;

  if exists (
    select 1 from _wh
    where weekday is null or weekday not between 1 and 7
       or start_time is null or end_time is null or start_time = end_time
  ) then
    raise exception 'INVALID_INPUT';
  end if;

  -- пересечения: смена как отрезок минут недели [начало, конец), плюс сдвиг на неделю для вс→пн
  if exists (
    with m as (
      select (weekday - 1) * 1440 + extract(epoch from start_time)::int / 60 as s,
             extract(epoch from end_time - start_time)::int / 60            as d
      from _wh
    ),
    r as (
      select row_number() over () as n, s, s + case when d > 0 then d else d + 1440 end as e from m
    )
    select 1 from r a join r b on a.n < b.n
    where int4range(a.s, a.e) && int4range(b.s, b.e)
       or int4range(a.s + 10080, a.e + 10080) && int4range(b.s, b.e)
       or int4range(a.s, a.e) && int4range(b.s + 10080, b.e + 10080)
  ) then
    raise exception 'OVERLAP';
  end if;

  delete from working_hours where employee_id = p_employee_id;
  insert into working_hours (employee_id, weekday, start_time, end_time)
  select p_employee_id, weekday, start_time, end_time from _wh;

  select count(*) into v_outside
  from appointments a
  where a.employee_id = p_employee_id and a.status = 'booked' and a.starts_at > now()
    and public.out_of_schedule(a);
  return v_outside;
end;
$$;
revoke execute on function public.admin_set_working_hours(uuid, jsonb) from public, anon;
grant execute on function public.admin_set_working_hours(uuid, jsonb) to authenticated;

-- ---------------------------------------------------------------------
-- Список клиентов с агрегатами. SECURITY INVOKER: работают RLS —
-- мастер видит только своих клиентов и свои визиты.
-- ---------------------------------------------------------------------
create or replace function public.admin_clients(p_search text default null, p_limit int default 200)
returns table (
  id uuid, name text, phone text, notes text, created_at timestamptz,
  visits int, upcoming int, no_shows int, cancelled int,
  last_visit timestamptz, next_visit timestamptz, total_spent int
)
language sql stable set search_path = public as $$
  select c.id, c.name, c.phone, c.notes, c.created_at,
         count(*) filter (where a.status = 'completed')::int,
         count(*) filter (where a.status = 'booked' and a.starts_at > now())::int,
         count(*) filter (where a.status = 'no_show')::int,
         count(*) filter (where a.status = 'cancelled')::int,
         max(a.starts_at) filter (where a.status = 'completed'),
         min(a.starts_at) filter (where a.status = 'booked' and a.starts_at > now()),
         coalesce(sum(a.price) filter (where a.status = 'completed'), 0)::int
  from clients c
  left join appointments a on a.client_id = c.id
  where p_search is null or btrim(p_search) = ''
     or c.name ilike '%' || btrim(p_search) || '%'
     or c.phone like '%' || nullif(regexp_replace(p_search, '\D', '', 'g'), '') || '%'
  group by c.id
  order by max(a.starts_at) desc nulls last, c.created_at desc
  limit least(greatest(coalesce(p_limit, 200), 1), 500)
$$;
revoke execute on function public.admin_clients(text, int) from public, anon;
grant execute on function public.admin_clients(text, int) to authenticated;

-- ---------------------------------------------------------------------
-- Статистика за период [p_from, p_to). SECURITY INVOKER: мастер — только свои.
-- revenue — пришедшие (completed); expected — ещё ожидаемые (booked).
-- ---------------------------------------------------------------------
create or replace function public.admin_stats(p_from timestamptz, p_to timestamptz)
returns jsonb
language sql stable set search_path = public as $$
  with a as (
    select ap.*, e.name as employee_name, s.name_ru as service_name
    from appointments ap
    join employees e on e.id = ap.employee_id
    join services s on s.id = ap.service_id
    where ap.starts_at >= p_from and ap.starts_at < p_to
  ),
  first_visit as (
    select client_id, min(starts_at) as first_at
    from appointments where status <> 'cancelled'
    group by client_id
  )
  select jsonb_build_object(
    'total',      (select count(*) from a where status <> 'cancelled'),
    'booked',     (select count(*) from a where status = 'booked'),
    'completed',  (select count(*) from a where status = 'completed'),
    'no_show',    (select count(*) from a where status = 'no_show'),
    'cancelled',  (select count(*) from a where status = 'cancelled'),
    'online',     (select count(*) from a where status <> 'cancelled' and source = 'online'),
    'admin',      (select count(*) from a where status <> 'cancelled' and source = 'admin'),
    'revenue',    (select coalesce(sum(price), 0) from a where status = 'completed'),
    'expected',   (select coalesce(sum(price), 0) from a where status = 'booked'),
    'new_clients',(select count(*) from first_visit where first_at >= p_from and first_at < p_to),
    'by_employee', coalesce((
      select jsonb_agg(x order by x->>'name') from (
        select jsonb_build_object(
          'employee_id', employee_id, 'name', employee_name,
          'total',     count(*) filter (where status <> 'cancelled'),
          'completed', count(*) filter (where status = 'completed'),
          'no_show',   count(*) filter (where status = 'no_show'),
          'cancelled', count(*) filter (where status = 'cancelled'),
          'revenue',   coalesce(sum(price) filter (where status = 'completed'), 0)
        ) as x
        from a group by employee_id, employee_name
      ) t), '[]'::jsonb),
    'by_service', coalesce((
      select jsonb_agg(x order by (x->>'count')::int desc) from (
        select jsonb_build_object('name', service_name, 'count', count(*),
                                  'revenue', coalesce(sum(price) filter (where status = 'completed'), 0)) as x
        from a where status <> 'cancelled' group by service_name
      ) t), '[]'::jsonb)
  )
$$;
revoke execute on function public.admin_stats(timestamptz, timestamptz) from public, anon;
grant execute on function public.admin_stats(timestamptz, timestamptz) to authenticated;

-- ===== migrations/20261219000006_telegram_notifications.sql =====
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

-- ===== migrations/20261220000007_booking_hardening.sql =====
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

-- ===== seed.sql =====
-- =====================================================================
-- Seed: BarberDom (Павлодар, Уральская 42)
-- Длительности услуг — ПРЕДПОЛОЖЕНИЕ, Адиль поправит в админке.
-- График Сергея = вся смена — ПРЕДПОЛОЖЕНИЕ, уточнить.
-- Третий мастер не добавлен — Адиль добавит сам.
-- =====================================================================

insert into public.shops (id, name, slug, phone, address, timezone,
                          slot_step_min, min_lead_min, max_days_ahead, cancel_before_min)
values ('00000000-0000-0000-0000-000000000001', 'BarberDom', 'barberdom',
        '+77714755421', 'Павлодар, ул. Уральская 42', 'Asia/Almaty',
        30, 30, 14, 60);

insert into public.employees (id, shop_id, name, sort_order) values
  ('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-000000000001', 'Адиль', 1),
  ('00000000-0000-0000-0000-0000000000a2', '00000000-0000-0000-0000-000000000001', 'Сергей', 2);

insert into public.services (shop_id, name_ru, name_kz, duration_min, price, sort_order) values
  ('00000000-0000-0000-0000-000000000001', 'Мужская стрижка',                'Ерлер шаш қиюы',                 45, 5000, 1),
  ('00000000-0000-0000-0000-000000000001', 'Стрижка + борода',               'Шаш қию + сақал',                60, 8000, 2),
  ('00000000-0000-0000-0000-000000000001', 'Отдельно борода',                'Тек сақал',                      30, 4000, 3),
  ('00000000-0000-0000-0000-000000000001', 'Подростковая стрижка',           'Жасөспірімдер шаш қиюы',         30, 4000, 4),
  ('00000000-0000-0000-0000-000000000001', 'Детская стрижка',                'Балалар шаш қиюы',               30, 3500, 5),
  ('00000000-0000-0000-0000-000000000001', 'Тонировка бороды',               'Сақалды бояу',                   30, 3500, 6),
  ('00000000-0000-0000-0000-000000000001', 'Побрить под 0',                  'Шашты 0-ге алу',                 20, 2000, 7),
  ('00000000-0000-0000-0000-000000000001', 'Помыть голову, сделать укладку', 'Бас жуу және сәндеу',            15, 2000, 8),
  ('00000000-0000-0000-0000-000000000001', 'Побрить под триммер',            'Триммермен алу',                 15, 1000, 9);

-- Оба мастера делают все услуги
insert into public.employee_services (employee_id, service_id)
select e.id, s.id from public.employees e cross join public.services s;

-- Смена 09:00 → 01:00 (следующего дня), каждый день, оба мастера
insert into public.working_hours (employee_id, weekday, start_time, end_time)
select e.id, d, '09:00', '01:00'
from public.employees e cross join generate_series(1, 7) as d;
