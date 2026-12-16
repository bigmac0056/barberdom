-- =====================================================================
-- Подключение Telegram-уведомлений (один раз, после миграции 006).
-- Выполнять по шагам в Supabase → SQL Editor. Значения в <угловых скобках>
-- подставить свои и НЕ коммитить их в репозиторий.
--
-- Перед этим:
--  1. @BotFather → /newbot → получить токен бота.
--  2. Создать группу (Адиль + разработчик), добавить в неё бота,
--     написать в группе /start@<имя_бота>.
--  3. Открыть в браузере https://api.telegram.org/bot<ТОКЕН>/getUpdates
--     и найти "chat":{"id":-100…} — это chat_id группы (с минусом).
--  4. Edge Functions → Deploy a new function → имя notify-telegram →
--     вставить supabase/functions/notify-telegram/index.ts → Deploy.
--     В настройках функции выключить «Verify JWT» (функция проверяет свой секрет).
--  5. Edge Functions → Secrets: TELEGRAM_BOT_TOKEN = <токен>,
--     NOTIFY_SECRET = значение из шага B ниже.
-- =====================================================================

-- A. Расширения для расписания и HTTP-запросов из базы
create extension if not exists pg_cron;
create extension if not exists pg_net;

-- B. Секрет для вызова функции: создаётся случайным в Vault, затем прочитать
--    и вставить в Secrets функции как NOTIFY_SECRET.
select vault.create_secret(encode(extensions.gen_random_bytes(24), 'hex'), 'notify_secret');
select decrypted_secret from vault.decrypted_secrets where name = 'notify_secret';

-- C. Группа салона
update public.shops set telegram_chat_id = '<CHAT_ID>' where slug = 'barberdom';

-- D. Раз в минуту: если в очереди есть что отправить — вызвать функцию
select cron.schedule('notify-telegram', '* * * * *', $cron$
  select net.http_post(
    url     := 'https://ngetwmjtpcqguerfwyom.supabase.co/functions/v1/notify-telegram',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-notify-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'notify_secret')
    ),
    body    := '{}'::jsonb
  )
  where exists (
    select 1 from public.notifications
    where sent_at is null and attempts < 5 and next_attempt_at <= now()
      and created_at > now() - interval '1 day'
  )
$cron$);

-- Проверка: последние уведомления и ошибки
-- select id, kind, created_at, sent_at, attempts, last_error from public.notifications order by id desc limit 10;
-- Ответы функции (pg_net): select status_code, content from net._http_response order by id desc limit 5;
-- Выключить: select cron.unschedule('notify-telegram');
