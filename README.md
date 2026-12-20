# BarberDom — онлайн-запись

Документация проекта: `AGENTS.md` → `PROGRESS.md` → `SPEC.md` → `PLAN.md`.

## Запуск локально
```bash
cd web
npm install
cp .env.example .env.local   # вписать URL и anon key из Supabase
npm run dev                  # http://localhost:5173
npm test                     # тесты фронта + схемы БД (PGlite, Docker не нужен)
npx playwright install chromium   # один раз
npm run e2e                  # E2E в браузере (телефон + компьютер), база подменена — реальную не трогает
npm run build
```

## База данных (Supabase)
1. supabase.com → New project `barberdom`.
2. SQL Editor → вставить целиком `supabase/setup-all.sql` (= все миграции + seed) → Run.
3. Project Settings → API Keys → скопировать `Project URL` и publishable key (`sb_publishable_…`) или legacy `anon` key в `web/.env.local`.

## Деплой (Cloudflare Workers, статический сайт)
Cloudflare → Workers & Pages → Create application → From Git repository → Connect GitHub → `barberdom`.
- Root directory / Path: `web`
- Build command: `npm run build`
- Deploy command: `npx wrangler deploy` (настройки в `web/wrangler.jsonc`, SPA-режим)
- Build variables: `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `NODE_VERSION=22`

Каждый push в `main` обновляет сайт сам. Требуйте зелёный CI до merge, а миграции применяйте до выкладки фронта. См. [порядок релиза и восстановления](docs/release-restore.md).

## Telegram-уведомления
Новая онлайн-запись / отмена клиентом → сообщение в Telegram-группу салона с кнопкой «Написать в WhatsApp».
Настройка один раз — по шагам в `supabase/telegram-setup.sql` (бот в @BotFather, chat_id группы, Edge Function `notify-telegram` без Verify JWT, секреты `TELEGRAM_BOT_TOKEN` и `NOTIFY_SECRET`, pg_cron раз в минуту).

## Автозадачи GitHub (работают на серверах GitHub, компьютер не нужен)
- `.github/workflows/ci.yml` — на push в `main` и на PR: lint, типы, тесты, сборка, E2E. Красный — не выкладывать.
- `.github/workflows/uptime.yml` — каждые 15 минут сайт и база отвечают; если нет — письмо от GitHub. Если 60 дней не было коммитов, GitHub отключает расписание — включить снова во вкладке Actions.
- `.github/workflows/keepalive.yml` — каждый день запрос к базе, чтобы Supabase Free не уходил на паузу.
- `.github/workflows/backup.yml` — каждую ночь копия базы (`pg_dump`, схема `public`), зашифрованная паролем; хранится 30 дней во вкладке Actions → Supabase backup → запуск → Artifacts.

Секреты (Settings → Secrets and variables → Actions):
| Секрет | Откуда |
|---|---|
| `SUPABASE_URL` | Project URL |
| `SUPABASE_ANON_KEY` | publishable key |
| `SUPABASE_DB_URL` | Supabase → Connect → **Session pooler** (URI), пароль БД вписать вместо `[YOUR-PASSWORD]` |
| `BACKUP_PASSPHRASE` | любой длинный пароль; хранить отдельно — без него копию не открыть |

Не импортируйте дамп поверх рабочего проекта. См. [что входит в бэкап и как провести репетицию восстановления](docs/release-restore.md#репетиция-восстановления).
