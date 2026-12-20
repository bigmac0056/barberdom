#!/bin/sh
# Собирает supabase/setup-all.sql (все миграции + seed) для нового пустого проекта.
set -eu
cd "$(dirname "$0")"

generate_setup() {
  echo "-- СГЕНЕРИРОВАНО build-setup.sh из migrations/*.sql + seed.sql — не редактировать вручную."
  echo "-- Для НОВОГО пустого проекта: вставить целиком в Supabase → SQL Editor → Run."
  for f in migrations/*.sql; do echo; echo "-- ===== $f ====="; cat "$f"; done
  echo; echo "-- ===== seed.sql ====="; cat seed.sql
}

case "${1:-}" in
  --check)
    tmp=$(mktemp)
    trap 'rm -f "$tmp"' EXIT
    generate_setup > "$tmp"
    if ! diff -q setup-all.sql "$tmp" >/dev/null; then
      echo "setup-all.sql устарел: выполните sh supabase/build-setup.sh" >&2
      exit 1
    fi
    ;;
  "")
    generate_setup > setup-all.sql
    echo "setup-all.sql: $(wc -l < setup-all.sql) строк"
    ;;
  *)
    echo "Usage: $0 [--check]" >&2
    exit 2
    ;;
esac
