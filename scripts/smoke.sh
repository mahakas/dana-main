#!/usr/bin/env bash
# تست دودی MVP دانا: دیتابیس، مایگریشن، seed، تست پکیج‌ها و typecheck.
# اجرا از ریشه مخزن: bash scripts/smoke.sh
# نکته: روی برخی ماشین‌ها docker نیاز به sudo دارد؛ خودکار تشخیص داده می‌شود.
set -euo pipefail
cd "$(dirname "$0")/.."

if docker info >/dev/null 2>&1; then
  DOCKER=(docker)
else
  DOCKER=(sudo docker)
fi

echo "== 1) Postgres و Redis"
"${DOCKER[@]}" compose up -d postgres redis
for i in $(seq 1 30); do
  if "${DOCKER[@]}" compose exec -T postgres pg_isready -U dana -d dana >/dev/null 2>&1; then break; fi
  sleep 2
done
"${DOCKER[@]}" compose exec -T postgres pg_isready -U dana -d dana

echo "== 2) مایگریشن‌ها"
# یک منبع حقیقت: همهٔ db/migrations/*.sql به ترتیب، با ثبت در schema_migrations.
DATABASE_URL="${DATABASE_URL:-postgres://dana:dana@localhost:5432/dana}" bash scripts/migrate.sh

echo "== 3) Seed"
"${DOCKER[@]}" compose exec -T postgres psql -U dana -d dana -v ON_ERROR_STOP=1 < db/seed.sql

echo "== 4) تست‌ها"
pnpm --filter @dana/ai test
pnpm --filter @dana/api test

echo "== 5) Typecheck همه پکیج‌ها"
pnpm -r typecheck

echo "OK - smoke passed"
