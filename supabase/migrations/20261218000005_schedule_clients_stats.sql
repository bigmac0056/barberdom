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
