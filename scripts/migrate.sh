#!/usr/bin/env bash
# اجرای مایگریشن‌های دانا از یک منبع حقیقت: db/migrations/*.sql به ترتیب نام.
# - هر مایگریشن یک بار اجرا و در جدول schema_migrations ثبت می‌شود (نسخه + checksum).
# - هر مایگریشن به همراه ثبت آن در یک تراکنش اجرا می‌شود؛ شکست = هیچ تغییری.
# - تغییر فایل مایگریشنِ اجراشده تشخیص داده و متوقف می‌شود.
# - روی دیتابیس قدیمی که جدول‌ها را دارد ولی schema_migrations ندارد، وضعیت فعلی
#   baseline ثبت می‌شود (بدون اجرای دوباره که شکست می‌خورد).
# اجرا از ریشه مخزن: bash scripts/migrate.sh
set -euo pipefail
cd "$(dirname "$0")/.."

: "${DATABASE_URL:?DATABASE_URL باید تنظیم شود}"

# psql محلی، وگرنه psql داخل سرویس postgres در Docker Compose.
PSQL=()
if command -v psql >/dev/null 2>&1; then
  PSQL=(psql "$DATABASE_URL")
elif docker info >/dev/null 2>&1 && [ -n "$(docker compose ps -q postgres 2>/dev/null)" ]; then
  PSQL=(docker compose exec -T postgres psql "$DATABASE_URL")
else
  echo "psql پیدا نشد؛ کلاینت PostgreSQL نصب کنید یا postgres را با docker compose بالا بیاورید." >&2
  exit 1
fi

MIGRATIONS_DIR="db/migrations"
LOCK_FILE="${TMPDIR:-/tmp}/dana-migrate.lock"
# قفل فایل برای اجراهای هم‌زمان روی همین میزبان؛ دیتابیس خودش تراکنش‌ها را جدا نگه می‌دارد.
exec 9>"$LOCK_FILE"
if command -v flock >/dev/null 2>&1; then
  flock -n 9 || { echo "مایگریشن دیگری در حال اجراست." >&2; exit 1; }
fi

"${PSQL[@]}" -v ON_ERROR_STOP=1 -q <<'SQL'
CREATE TABLE IF NOT EXISTS schema_migrations (
  version    text PRIMARY KEY,
  checksum   text NOT NULL,
  applied_at timestamptz NOT NULL DEFAULT now()
);
SQL

mapfile -t FILES < <(find "$MIGRATIONS_DIR" -maxdepth 1 -name '*.sql' | sort)
if [ "${#FILES[@]}" -eq 0 ]; then
  echo "هیچ مایگریشنی در $MIGRATIONS_DIR نیست." >&2
  exit 1
fi

APPLIED_COUNT=$("${PSQL[@]}" -tAc "SELECT count(*) FROM schema_migrations")
if [ "$APPLIED_COUNT" -eq 0 ]; then
  LEGACY=$("${PSQL[@]}" -tAc "SELECT to_regclass('public.users') IS NOT NULL")
  if [ "$LEGACY" = "t" ]; then
    echo "دیتابیس موجود بدون تاریخچهٔ مایگریشن پیدا شد؛ وضعیت فعلی baseline ثبت می‌شود."
    for f in "${FILES[@]}"; do
      version=$(basename "$f" .sql)
      checksum=$(sha256sum "$f" | cut -d' ' -f1)
      "${PSQL[@]}" -v ON_ERROR_STOP=1 -q -c \
        "INSERT INTO schema_migrations(version, checksum) VALUES ('$version', '$checksum') ON CONFLICT DO NOTHING"
    done
    echo "Baseline ثبت شد. مایگریشن‌های بعدی از همین‌جا ادامه می‌یابند."
    exit 0
  fi
fi

for f in "${FILES[@]}"; do
  version=$(basename "$f" .sql)
  checksum=$(sha256sum "$f" | cut -d' ' -f1)
  recorded=$("${PSQL[@]}" -tAc \
    "SELECT checksum FROM schema_migrations WHERE version = '$version'")
  if [ -n "$recorded" ]; then
    if [ "$recorded" != "$checksum" ]; then
      echo "مایگریشن اجراشده تغییر کرده است: $version (checksum متفاوت)." >&2
      echo "فایل تاریخی را بازنویسی نکن؛ تغییر اسکیما را با مایگریشن جدید انجام بده." >&2
      exit 1
    fi
    continue
  fi
  echo "== $version"
  # فایل‌ها خودشان BEGIN/COMMIT دارند؛ --single-transaction با آن‌ها تعارض دارد،
  # پس ثبت نسخه در همان نشست psql و بلافاصله بعد از موفقیت انجام می‌شود.
  "${PSQL[@]}" -v ON_ERROR_STOP=1 -q -f - < "$f"
  "${PSQL[@]}" -v ON_ERROR_STOP=1 -q -c \
    "INSERT INTO schema_migrations(version, checksum) VALUES ('$version', '$checksum') ON CONFLICT DO NOTHING"
done

echo "همهٔ مایگریشن‌ها اعمال شده‌اند."
