#!/usr/bin/env bash
# بازگردانی پشتیبان رمزگذاری‌شدهٔ دانا در دیتابیس مقصد (فاز ۹، سند ۲۰ §۱۶٫۳).
#
# استفاده:
#   CONFIRM_RESTORE=yes \
#   RESTORE_DATABASE_URL=postgres://.../dana_restore \
#   BACKUP_PASSPHRASE_FILE=/secure/pass \
#   scripts/restore.sh .backups/dana-<UTC>.dump.gpg
#
# ایمنی:
#   - بدون CONFIRM_RESTORE=yes اجرا نمی‌شود.
#   - اگر RESTORE_DATABASE_URL برابر DATABASE_URL باشد بدون ALLOW_OVERWRITE_SAME_DB=yes رد می‌شود.
#   - checksum .sha256 کنار فایل (در صورت وجود) پیش از رمزگشایی بررسی می‌شود.
#   - ابتدا pg_restore --list، سپس بازگردانی با --clean --if-exists --exit-on-error.
#   - فایل رمزگشایی‌شده در پوشهٔ موقت با مجوز 600 ساخته و در پایان (حتی خطا) حذف می‌شود.
set -euo pipefail

if [[ "${CONFIRM_RESTORE:-}" != "yes" ]]; then
  echo "restore: refusing to run without CONFIRM_RESTORE=yes" >&2
  exit 1
fi
: "${RESTORE_DATABASE_URL:?RESTORE_DATABASE_URL is required}"
: "${BACKUP_PASSPHRASE_FILE:?BACKUP_PASSPHRASE_FILE is required}"
BACKUP_FILE="${1:-${BACKUP_FILE:-}}"
if [[ -z "${BACKUP_FILE}" || ! -s "${BACKUP_FILE}" ]]; then
  echo "restore: provide a backup file path as the first argument or BACKUP_FILE" >&2
  exit 1
fi
if [[ -n "${DATABASE_URL:-}" && "${RESTORE_DATABASE_URL}" == "${DATABASE_URL}" && "${ALLOW_OVERWRITE_SAME_DB:-}" != "yes" ]]; then
  echo "restore: RESTORE_DATABASE_URL equals DATABASE_URL; set ALLOW_OVERWRITE_SAME_DB=yes to overwrite intentionally" >&2
  exit 1
fi
if [[ "$(uname)" == "Linux" ]]; then
  PERMS="$(stat -c '%a' "${BACKUP_PASSPHRASE_FILE}")"
  if [[ "${PERMS}" != "600" && "${PERMS}" != "400" ]]; then
    echo "restore: passphrase file permissions must be 600 or 400 (got ${PERMS})" >&2
    exit 1
  fi
fi

if [[ -f "${BACKUP_FILE}.sha256" ]]; then
  EXPECTED="$(awk '{print $1}' "${BACKUP_FILE}.sha256")"
  ACTUAL="$(sha256sum "${BACKUP_FILE}" | awk '{print $1}')"
  if [[ "${EXPECTED}" != "${ACTUAL}" ]]; then
    echo "restore: checksum mismatch for ${BACKUP_FILE}" >&2
    exit 1
  fi
fi

umask 077
TMP_DIR="$(mktemp -d "${TMPDIR:-/tmp}/dana-restore.XXXXXX")"
trap 'rm -rf "${TMP_DIR}"' EXIT
PLAIN="${TMP_DIR}/dump.pgc"

gpg --batch --quiet --pinentry-mode loopback \
  --passphrase-file "${BACKUP_PASSPHRASE_FILE}" \
  --decrypt "${BACKUP_FILE}" > "${PLAIN}"
pg_restore --list "${PLAIN}" > /dev/null

pg_restore --clean --if-exists --no-owner --no-acl --exit-on-error \
  --dbname "${RESTORE_DATABASE_URL}" "${PLAIN}"

echo "restore: restored ${BACKUP_FILE} into target database successfully"
