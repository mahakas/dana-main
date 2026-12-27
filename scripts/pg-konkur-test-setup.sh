#!/usr/bin/env bash
# آماده‌سازی دیتابیس اختصاصی تست‌های PostgreSQL کنکور (WP-KONKUR-PG-TEST-INFRA-01).
#
# این اسکریپت فقط یک دیتابیس را می‌شناسد: dana_konkur_pg_test.
# هیچ‌گاه دیتابیس اصلی `dana` یا هر دیتابیس Production را هدف نمی‌گیرد و در صورت
# هرگونه ابهام متوقف می‌شود.
#
# اجرا از ریشه مخزن:  bash scripts/pg-konkur-test-setup.sh
# پیش‌نیاز: DATABASE_URL به همان سرور اشاره کند (نام دیتابیس در آن مهم نیست؛
# اسکریپت خودش دیتابیس تست را هدف می‌گیرد).
set -euo pipefail
cd "$(dirname "$0")/.."

TEST_DB="dana_konkur_pg_test"
MAIN_DB="dana"

die() { echo "توقف: $*" >&2; exit 1; }

# --- ۱. سرویس postgres ---
if ! docker compose ps -q postgres >/dev/null 2>&1; then
  die "سرویس postgres در docker compose پیدا نشد."
fi
if [ -z "$(docker compose ps -q postgres 2>/dev/null)" ]; then
  die "سرویس postgres در حال اجرا نیست."
fi

PG=(docker compose exec -T postgres)
PSQL_BASE=("${PG[@]}" psql -U dana -d postgres -tAc)

# --- ۲. نسخهٔ PostgreSQL باید ۱۶ یا بالاتر باشد ---
SERVER_NUM="$("${PSQL_BASE[@]}" "SHOW server_version_num")"
SERVER_NUM="${SERVER_NUM//[[:space:]]/}"
if [ -z "$SERVER_NUM" ] || [ "$SERVER_NUM" -lt 160000 ]; then
  die "نسخهٔ PostgreSQL باید ۱۶ یا بالاتر باشد (server_version_num=$SERVER_NUM)."
fi
echo "PostgreSQL server_version_num=$SERVER_NUM"

# --- ۳. دیتابیس اصلی باید وجود داشته باشد (فقط برای تأیید جدایی) ---
MAIN_OWNER="$("${PSQL_BASE[@]}" "SELECT pg_get_userbyid(datdba) FROM pg_database WHERE datname='${MAIN_DB}'")"
MAIN_OWNER="${MAIN_OWNER//[[:space:]]/}"
[ -n "$MAIN_OWNER" ] || die "دیتابیس اصلی '${MAIN_DB}' پیدا نشد؛ محیط به‌روز نیست."

# --- ۴. ساخت دیتابیس تست در صورت نبود، با تأیید هویت ---
EXISTS="$("${PSQL_BASE[@]}" "SELECT 1 FROM pg_database WHERE datname='${TEST_DB}'")"
EXISTS="${EXISTS//[[:space:]]/}"
if [ -z "$EXISTS" ]; then
  echo "دیتابیس تست وجود ندارد؛ ساخته می‌شود: ${TEST_DB}"
  "${PG[@]}" psql -U dana -d postgres -v ON_ERROR_STOP=1 -q -c \
    "CREATE DATABASE ${TEST_DB} OWNER dana"
else
  echo "دیتابیس تست از قبل وجود دارد: ${TEST_DB}"
fi

# --- ۵. تأیید قطعی جدایی و هویت ---
read -r OWNER TEST_NAME MAIN_NAME < <(
  "${PSQL_BASE[@]}" "SELECT pg_get_userbyid(datdba) || ' ' || datname FROM pg_database WHERE datname IN ('${TEST_DB}','${MAIN_DB}') ORDER BY (datname='${TEST_DB}') DESC"
)
TEST_NAME="${TEST_NAME//[[:space:]]/}"
OWNER="${OWNER//[[:space:]]/}"
if [ "$TEST_NAME" != "$TEST_DB" ]; then
  die "هویت دیتابیس تست تأیید نشد (دریافتی: '${TEST_NAME}')."
fi
[ "$OWNER" = "dana" ] || die "مالک دیتابیس تست 'dana' نیست (دریافتی: '${OWNER}')."
[ "$TEST_NAME" != "$MAIN_DB" ] || die "دیتابیس تست با دیتابیس اصلی یکی است؛ عملیات متوقف شد."
echo "هویت تأیید شد: ${TEST_DB} (owner=${OWNER}) جدا از ${MAIN_DB}."

# --- ۶. اجرای مهاجرت‌ها روی دیتابیس تست ---
echo "اجرای مهاجرت‌ها روی ${TEST_DB} ..."
DATABASE_URL="postgres://dana:${POSTGRES_PASSWORD:-dana}@localhost:5432/${TEST_DB}" \
  bash scripts/migrate.sh

# --- ۷. تأیید نهایی اسکیما و مهاجرت‌ها ---
APPLIED="$("${PG[@]}" psql -U dana -d "${TEST_DB}" -tAc "SELECT count(*) FROM schema_migrations")"
APPLIED="${APPLIED//[[:space:]]/}"
LATEST="$("${PG[@]}" psql -U dana -d "${TEST_DB}" -tAc "SELECT max(version) FROM schema_migrations")"
LATEST="${LATEST//[[:space:]]/}"
HAS_SNAPSHOT_COL="$("${PG[@]}" psql -U dana -d "${TEST_DB}" -tAc \
  "SELECT count(*) FROM information_schema.columns WHERE table_name='konkur_blueprints' AND column_name='question_snapshot'")"
HAS_SNAPSHOT_COL="${HAS_SNAPSHOT_COL//[[:space:]]/}"
HAS_EXAM_COL="$("${PG[@]}" psql -U dana -d "${TEST_DB}" -tAc \
  "SELECT count(*) FROM information_schema.columns WHERE table_name='konkur_blueprint_items' AND column_name='official_exam_id'")"
HAS_EXAM_COL="${HAS_EXAM_COL//[[:space:]]/}"

[ "$APPLIED" -gt 0 ] || die "هیچ مهاجرتی ثبت نشده است."
[ "$HAS_SNAPSHOT_COL" = "1" ] || die "ستون question_snapshot روی konkur_blueprints نیست (۰۰۳۰ اعمال نشده)."
[ "$HAS_EXAM_COL" = "1" ] || die "ستون official_exam_id روی konkur_blueprint_items نیست (۰۰۲۹ اعمال نشده)."

echo "مهاجرت‌ها: ${APPLIED} ردیف، آخرین نسخه: ${LATEST}"
echo "اسکیما تأیید شد: question_snapshot + official_exam_id موجودند."
echo "آماده برای تست. DATABASE_URL تست: postgres://dana:***@localhost:5432/${TEST_DB}"
