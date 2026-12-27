#!/usr/bin/env bash
# پاک‌سازی مستقل داده‌های تست‌های PostgreSQL کنکور (WP-KONKUR-PG-CLEANUP-01).
#
# رفتار پیش‌فرض: DRY RUN. فقط گزارش می‌دهد چه چیزی پاک می‌شود و هیچ ردیفی حذف
# نمی‌کند. برای حذف واقعی باید هم صریحاً `--apply` بدهید و هم نام دیتابیس تست را
# با `--confirm-db=dana_konkur_pg_test` تکرار کنید. هر دو تأیید لازم‌اند.
#
# این اسکریپت فقط یک دیتابیس را می‌شناسد: dana_konkur_pg_test.
# دیتابیس `dana` و هر دیتابیس Production در هر شرایطی رد می‌شوند.
#
# نمونه اجرا:
#   bash scripts/pg-konkur-test-cleanup.sh                              # فقط گزارش
#   bash scripts/pg-konkur-test-cleanup.sh --apply --confirm-db=dana_konkur_pg_test
set -euo pipefail
cd "$(dirname "$0")/.."

TEST_DB="dana_konkur_pg_test"
FORBIDDEN_DB="dana"
PREFIX="konkur-pgtest-"

APPLY=0
CONFIRM_DB=""
for arg in "$@"; do
  case "$arg" in
    --apply) APPLY=1 ;;
    --confirm-db=*) CONFIRM_DB="${arg#--confirm-db=}" ;;
    --help|-h)
      sed -n '2,14p' "$0"
      exit 0
      ;;
    *) echo "آرگومان ناشناخته: $arg" >&2; exit 2 ;;
  esac
done

die() { echo "توقف: $*" >&2; exit 1; }

# --- ۱. گارد هویت: هرگز به دیتابیس اصلی یا هر نام دیگر متصل نشو ---
if [ -n "$CONFIRM_DB" ] && [ "$CONFIRM_DB" != "$TEST_DB" ]; then
  if [ "$CONFIRM_DB" = "$FORBIDDEN_DB" ]; then
    die "دیتابیس اصلی '${FORBIDDEN_DB}' هرگز هدف این اسکریپت نیست."
  fi
  die "نام تأییدشده با دیتابیس تست تطابق ندارد (دریافتی: '${CONFIRM_DB}')."
fi
if [ "$APPLY" = "1" ] && [ "$CONFIRM_DB" != "$TEST_DB" ]; then
  die "حذف واقعی نیازمند --confirm-db=${TEST_DB} است. (پیش‌فرض: فقط Dry Run.)"
fi

# --- ۲. سرویس و نسخه ---
if [ -z "$(docker compose ps -q postgres 2>/dev/null)" ]; then
  die "سرویس postgres در حال اجرا نیست."
fi
PG=(docker compose exec -T postgres)
SERVER_NUM="$("${PG[@]}" psql -U dana -d postgres -tAc "SHOW server_version_num" | tr -d '[:space:]')"
[ -n "$SERVER_NUM" ] && [ "$SERVER_NUM" -ge 160000 ] || die "نسخهٔ PostgreSQL باید ۱۶ یا بالاتر باشد (دریافتی: $SERVER_NUM)."

# --- ۳. تأیید وجود و مالکیت دیتابیس تست، جدا از دیتابیس اصلی ---
read -r OWNER NAME < <("${PG[@]}" psql -U dana -d postgres -tAc \
  "SELECT pg_get_userbyid(datdba) || ' ' || datname FROM pg_database WHERE datname='${TEST_DB}'")
NAME="$(echo "${NAME:-}" | tr -d '[:space:]')"
OWNER="$(echo "${OWNER:-}" | tr -d '[:space:]')"
[ "$NAME" = "$TEST_DB" ] || die "هویت دیتابیس تست تأیید نشد (دریافتی: '${NAME}')."
[ "$OWNER" = "dana" ] || die "مالک دیتابیس تست 'dana' نیست (دریافتی: '${OWNER}')."
[ "$NAME" != "$FORBIDDEN_DB" ] || die "هدف با دیتابیس اصلی یکی شد؛ عملیات متوقف شد."
echo "هویت تأیید شد: ${NAME} (owner=${OWNER}) روی PostgreSQL ${SERVER_NUM}، جدا از ${FORBIDDEN_DB}."

Q=("${PG[@]}" psql -U dana -d "${TEST_DB}" -v ON_ERROR_STOP=1 -tAc)

# --- ۴. گزارش وضعیت (Dry Run یا پیش از حذف واقعی) ---
echo "--- وضعیت داده‌های تست با پیشوند '${PREFIX}' ---"
"${Q[@]}" "
  SELECT 'konkur_blueprints   : ' || count(*) FROM konkur_blueprints WHERE slug LIKE '${PREFIX}%' OR created_by IN (SELECT id FROM users WHERE name LIKE '${PREFIX}%')
  UNION ALL SELECT 'konkur_attempts     : ' || count(*) FROM konkur_attempts WHERE blueprint_id IN (SELECT id FROM konkur_blueprints WHERE slug LIKE '${PREFIX}%')
  UNION ALL SELECT 'audit_logs          : ' || count(*) FROM audit_logs WHERE entity_id::text IN (SELECT id::text FROM konkur_blueprints WHERE slug LIKE '${PREFIX}%')
  UNION ALL SELECT 'subjects            : ' || count(*) FROM subjects WHERE slug LIKE '${PREFIX}%'
  UNION ALL SELECT 'official_exams      : ' || count(*) FROM official_exams WHERE slug LIKE '${PREFIX}%'
  UNION ALL SELECT 'official_exam_questions : ' || count(*) FROM official_exam_questions WHERE exam_id IN (SELECT id FROM official_exams WHERE slug LIKE '${PREFIX}%')
  UNION ALL SELECT 'users               : ' || count(*) FROM users WHERE name LIKE '${PREFIX}%'
"

if [ "$APPLY" != "1" ]; then
  echo "حالت Dry Run: هیچ داده‌ای حذف نشد. برای حذف واقعی: --apply --confirm-db=${TEST_DB}"
  exit 0
fi

# --- ۵. حذف واقعی: بازسازی دیتابیس اختصاصی تست ---
# چرا DELETE کافی نیست: محافظ چرخهٔ عمر (۰۰۳۴) و محافظ اقلام (۰۰۳۵) حذف ردیف‌های
# published/retired و اقلامشان را عمداً ممنوع کرده‌اند (DA001/DA002). این محافظ‌ها
# برای پاک‌سازی تضعیف یا خاموش نمی‌شوند؛ به‌جای آن همین دیتابیس اختصاصی تست (که
# هیچ دادهٔ واقعی ندارد و هویت مالکیتش بالا تأیید شد) از نو ساخته و همهٔ
# مهاجرت‌ها روی آن اعمال می‌شود تا اسکیما و Triggerها کامل و دست‌نخورده باشند.
echo "حذف واقعی: بازسازی دیتابیس اختصاصی ${TEST_DB} از روی مهاجرت‌ها ..."
"${PG[@]}" psql -U dana -d postgres -v ON_ERROR_STOP=1 -q -c \
  "DROP DATABASE IF EXISTS ${TEST_DB} WITH (FORCE);"
"${PG[@]}" psql -U dana -d postgres -v ON_ERROR_STOP=1 -q -c \
  "CREATE DATABASE ${TEST_DB} OWNER dana;"

# تأیید مجدد هویت پایگاه تازه‌ساخته‌شده پیش از هر کار دیگر.
NEW_OWNER="$("${PG[@]}" psql -U dana -d postgres -tAc \
  "SELECT pg_get_userbyid(datdba) FROM pg_database WHERE datname='${TEST_DB}'" | tr -d '[:space:]')"
[ "$NEW_OWNER" = "dana" ] || die "مالک دیتابیس بازسازی‌شده 'dana' نیست (دریافتی: '${NEW_OWNER}')."

DATABASE_URL="postgres://dana:${POSTGRES_PASSWORD:-dana}@localhost:5432/${TEST_DB}" \
  bash scripts/migrate.sh

echo "--- وضعیت پس از پاک‌سازی ---"
"${Q[@]}" "
  SELECT 'مهاجرت‌های اعمال‌شده : ' || count(*) FROM schema_migrations
  UNION ALL SELECT 'باقی‌ماندهٔ Blueprint: ' || count(*) FROM konkur_blueprints
  UNION ALL SELECT 'باقی‌ماندهٔ تلاش: ' || count(*) FROM konkur_attempts
  UNION ALL SELECT 'باقی‌ماندهٔ Audit: ' || count(*) FROM audit_logs
"
echo "پاک‌سازی کامل شد."
