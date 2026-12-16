# AGENTS.md — правила работы над проектом

Этот файл читает любой AI-агент (и человек) **перед началом работы**.

## Порядок чтения
1. `AGENTS.md` — правила (этот файл)
2. `PROGRESS.md` — где мы сейчас, что следующее, принятые решения, открытые вопросы
3. `SPEC.md` — что строим (архитектура, БД, API, логика слотов, UX)
4. `PLAN.md` — этапы по неделям, деплой, риски

## Проект
MVP онлайн-записи в один барбершоп. Mobile-first. Один разработчик, 2–3 месяца.

## Стек (зафиксирован)
- Frontend: React 19 + Vite + TypeScript + Tailwind CSS, React Router, TanStack Query, supabase-js
- Backend: Supabase (Postgres, Auth, RLS, RPC-функции на SQL/plpgsql, Edge Functions на Deno)
- Тесты: Vitest (фронт + SQL-тесты схемы и RPC на PGlite — Postgres в памяти, `web/db-tests`), Playwright (E2E)
- Хостинг: Cloudflare Workers static assets (фронт, `web/wrangler.jsonc`, автосборка из `main`) + Supabase Free (один проект)

## Структура (целевая)
```
barber-booking/
  AGENTS.md  SPEC.md  PLAN.md  PROGRESS.md
  web/                      # Vite-приложение
    src/
      app/                  # роутинг, провайдеры
      features/booking/     # клиентский flow записи
      features/manage/      # /b/:token
      features/admin/       # админка
      shared/ui/            # кнопки, инпуты, layout
      shared/lib/           # supabase client, форматирование дат/телефонов
  supabase/
    migrations/             # ТОЛЬКО так меняем схему
    functions/              # Edge Functions
    seed.sql
    tests/
```

## Жёсткие правила
1. **Двойная запись невозможна на уровне БД.** Не трогать exclusion constraint `no_overlap`. Любая логика бронирования — только в RPC `create_booking` / `admin_create_booking`.
2. **Фронт не считает доступность** и не передаёт цену/`ends_at` — их считает сервер.
3. **Время:** в БД только `timestamptz` (UTC). Конвертация в таймзону салона (`shops.timezone`) — в SQL при расчёте слотов и на фронте только для отображения.
4. **Схема меняется только миграциями** (`supabase/migrations/ГГГГММДДNNNNNN_имя.sql`, применяет пользователь в SQL Editor, затем `sh supabase/build-setup.sh`). Сначала миграция в БД — потом push фронта.
5. **RLS включён на всех таблицах.** anon — только справочники + публичные RPC.
6. **Скоуп = SPEC.md.** Новая идея → в PROGRESS.md «После MVP», не в код.
7. **Mobile-first:** вёрстка сначала для 360px, тап-зоны ≥ 44px, ключевая кнопка внизу экрана.
8. Персональные данные (телефон, имя) — не в URL, не в логах, не в аналитике.
9. Без тяжёлых UI-китов и календарных библиотек без обсуждения.
10. Тексты интерфейса — на языке из SPEC (§6).
11. **Репозиторий публичный.** Никаких почт, телефонов, ключей кроме publishable, дампов БД. `web/.env.local` — в .gitignore. Коммиты от `bigmac0056@users.noreply.github.com`.
12. Стиль кода: без `;`, одинарные кавычки, ширина ~120. Prettier с дефолтами не запускать.
13. Новые SQL-функции админки: проверка роли внутри (`is_manager` / `my_employee_id`), `revoke ... from public, anon`, тест в `web/db-tests/`.
14. Новая таблица: в Supabase anon/authenticated получают права на неё по умолчанию — сразу `revoke all ... from anon, authenticated` и выдать только нужное.
15. Edge Functions — один файл без внешних импортов (пользователь вставляет его в редактор Supabase); логика экспортируется и тестируется в `web/db-tests/` с подменённым `fetch`. Токены (Telegram и др.) — только в Secrets Supabase.
16. Агент не вводит пароли пользователя и не удаляет данные в проде — это делает пользователь (SQL Editor). Проверки на проде — через публичный API с тестовыми именами `TEST …`, потом пользователь запускает `supabase/cleanup-test-data.sql`.

## Рабочий цикл агента
1. Прочитать PROGRESS.md → взять задачу из «Следующее».
2. Если задача меняет поведение — сверить со SPEC; при расхождении спросить пользователя.
3. Сделать маленький законченный шаг (миграция + тест, или экран + проверка на мобильной ширине).
4. Прогнать в `web/`: `npm run lint && npx tsc -b && npm test && npm run build && npm run e2e`. Новый экран или сценарий — добавить E2E в `web/e2e/` (заглушки API — в `fake-backend.ts`).
5. **Обновить PROGRESS.md**: отметить сделанное, дописать «Следующее», занести принятые решения в журнал.
6. Коммит с понятным сообщением (только когда пользователь просит).

## Definition of Done для задачи
- Работает на мобильной ширине (360px) и десктопе
- Есть тест для серверной логики (RPC/SQL)
- Нет ошибок lint/typecheck
- PROGRESS.md обновлён
