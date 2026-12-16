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
