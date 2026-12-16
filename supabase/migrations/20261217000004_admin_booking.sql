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
