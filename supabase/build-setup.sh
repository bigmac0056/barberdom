#!/bin/sh
# Собирает supabase/setup-all.sql (все миграции + seed) для нового пустого проекта.
cd "$(dirname "$0")"
{
  echo "-- СГЕНЕРИРОВАНО build-setup.sh из migrations/*.sql + seed.sql — не редактировать вручную."
  echo "-- Для НОВОГО пустого проекта: вставить целиком в Supabase → SQL Editor → Run."
  for f in migrations/*.sql; do echo; echo "-- ===== $f ====="; cat "$f"; done
  echo; echo "-- ===== seed.sql ====="; cat seed.sql
} > setup-all.sql
echo "setup-all.sql: $(wc -l < setup-all.sql) строк"
