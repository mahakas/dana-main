#!/usr/bin/env bash
# پشتیبان‌گیری رمزگذاری‌شده از PostgreSQL دانا (فاز ۹، سند ۲۰ §۱۶٫۳).
#
# الزامات:
#   DATABASE_URL           اتصال دیتابیس مبدأ (فقط خواندنی کافی است)
#   BACKUP_PASSPHRASE_FILE مسیر فایل کلید رمزگذاری با دسترسی 600 و خارج از مخزن
#   BACKUP_DIR             مقصد پشتیبان‌ها (پیش‌فرض: .backups در ریشهٔ پروژه)
#   BACKUP_RETENTION_DAYS  نگهداری روزانه (پیش‌فرض: 14)
#
# خروجی: dana-<UTC>.dump.gpg (pg_dump -Fc، رمز AES256 با GnuPG) و فایل .sha256.
# پس از ساخت، رمزگشایی و pg_restore --list برای اطمینان از سلامت آرشیو اجرا می‌شود.
set -euo pipefail

: "${DATABASE_URL:?DATABASE_URL is required}"
: "${BACKUP_PASSPHRASE_FILE:?BACKUP_PASSPHRASE_FILE is required (chmod 600, outside repo)}"

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"
BACKUP_DIR="${BACKUP_DIR:-${ROOT_DIR}/.backups}"
BACKUP_RETENTION_DAYS="${BACKUP_RETENTION_DAYS:-14}"

if [[ ! -s "${BACKUP_PASSPHRASE_FILE}" ]]; then
  echo "backup: passphrase file is missing or empty" >&2
  exit 1
fi
if [[ "$(uname)" == "Linux" ]]; then
  PERMS="$(stat -c '%a' "${BACKUP_PASSPHRASE_FILE}")"
  if [[ "${PERMS}" != "600" && "${PERMS}" != "400" ]]; then
    echo "backup: passphrase file permissions must be 600 or 400 (got ${PERMS})" >&2
    exit 1
  fi
fi
case "${BACKUP_DIR}" in
  "${ROOT_DIR}/.backups"*) ;;
  *)
    if [[ "${BACKUP_DIR}" == "${ROOT_DIR}"/* && "${BACKUP_DIR}" != "${ROOT_DIR}/.backups"* ]]; then
      echo "backup: BACKUP_DIR inside the repository must be under .backups/" >&2
      exit 1
    fi
    ;;
esac

umask 077
mkdir -p "${BACKUP_DIR}"
chmod 700 "${BACKUP_DIR}" 2>/dev/null || true

STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
OUT="${BACKUP_DIR}/dana-${STAMP}.dump.gpg"
SHA="${OUT}.sha256"
TMP_OUT="${OUT}.partial"
trap 'rm -f "${TMP_OUT}"' EXIT

# pg_dump -Fc خروجی قابل pg_restore می‌سازد؛ GnuPG با گذرواژه از فایل (حالت loopback)
# رمز متقارن AES256 اعمال می‌کند و هیچ گذرواژه‌ای در آرگومان خط فرمان یا لاگ نیست.
pg_dump "${DATABASE_URL}" --format=custom --no-owner --no-acl \
  | gpg --batch --yes --quiet --pinentry-mode loopback \
      --passphrase-file "${BACKUP_PASSPHRASE_FILE}" \
      --symmetric --cipher-algo AES256 --output "${TMP_OUT}"
mv "${TMP_OUT}" "${OUT}"
chmod 600 "${OUT}"

# بررسی سلامت: رمزگشایی و لیست‌کردن محتوای pg_restore بدون نوشتن روی دیسک.
# pg_restore --list پس از خواندن فهرست، لوله را می‌بندد و gpg با SIGPIPE خارج می‌شود؛
# برای همین pipefail فقط داخل این بررسی موقتاً خاموش است و موفقیت pg_restore ملاک است.
if ! ( set +o pipefail
  gpg --batch --quiet --pinentry-mode loopback \
    --passphrase-file "${BACKUP_PASSPHRASE_FILE}" \
    --decrypt "${OUT}" 2>/dev/null | pg_restore --list > /dev/null ); then
  echo "backup: health check failed (cannot decrypt or list archive)" >&2
  exit 1
fi

( cd "${BACKUP_DIR}" && sha256sum "$(basename "${OUT}")" > "$(basename "${SHA}")" )
chmod 600 "${SHA}"

# نگهداری: پشتیبان‌های قدیمی‌تر از BACKUP_RETENTION_DAYS حذف می‌شوند.
if [[ "${BACKUP_RETENTION_DAYS}" =~ ^[0-9]+$ && "${BACKUP_RETENTION_DAYS}" -gt 0 ]]; then
  find "${BACKUP_DIR}" -maxdepth 1 -type f \
    \( -name 'dana-*.dump.gpg' -o -name 'dana-*.dump.gpg.sha256' \) \
    -mtime +"${BACKUP_RETENTION_DAYS}" -delete
fi

echo "backup: wrote ${OUT} ($(sha256sum "${OUT}" | awk '{print $1}'))"
