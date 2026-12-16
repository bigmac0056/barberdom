-- =====================================================================
-- Доступ в админку BarberDom.
-- ШАГ 1 (в интерфейсе Supabase, не здесь):
--   Authentication → Users → Add user → Create new user
--   email + пароль, галочка «Auto Confirm User». Так для каждого человека.
--   Authentication → Sign In / Providers → выключить «Allow new users to sign up»
--   (регистрироваться самим нельзя — аккаунты создаёт только владелец).
-- ШАГ 2: заменить email ниже на настоящие и выполнить в SQL Editor.
-- Роли: owner — всё; admin — всё, кроме управления доступами; barber — только своё.
-- =====================================================================

-- Адиль: владелец + мастер (видит всё, в календаре — своя колонка «Адиль»)
insert into public.staff_users (user_id, shop_id, role, employee_id)
select id, '00000000-0000-0000-0000-000000000001', 'owner', '00000000-0000-0000-0000-0000000000a1'
from auth.users where email = 'ADIL@example.com'
on conflict (user_id) do update set role = excluded.role, employee_id = excluded.employee_id;

-- Разработчик: администратор без своей колонки (для поддержки)
insert into public.staff_users (user_id, shop_id, role, employee_id)
select id, '00000000-0000-0000-0000-000000000001', 'admin', null
from auth.users where email = 'DEV@example.com'
on conflict (user_id) do update set role = excluded.role, employee_id = excluded.employee_id;

-- Сергей: мастер (видит только свои записи) — когда будет его email
-- insert into public.staff_users (user_id, shop_id, role, employee_id)
-- select id, '00000000-0000-0000-0000-000000000001', 'barber', '00000000-0000-0000-0000-0000000000a2'
-- from auth.users where email = 'SERGEY@example.com'
-- on conflict (user_id) do update set role = excluded.role, employee_id = excluded.employee_id;

-- Проверка: должно показать всех, кому выдан доступ
select u.email, s.role, e.name as master
from public.staff_users s
join auth.users u on u.id = s.user_id
left join public.employees e on e.id = s.employee_id;
