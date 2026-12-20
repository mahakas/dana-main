# پشتیبان‌گیری و بازگردانی دیتابیس دانا

پیاده‌سازی: `scripts/backup.sh` و `scripts/restore.sh` (فاز ۹، سند ۲۰ §۱۶٫۳).
هدف: پشتیبان رمزگذاری‌شدهٔ PostgreSQL با `pg_dump -Fc`، بررسی سلامت آرشیو،
نگهداری روزانه و بازگردانی کنترل‌شدهٔ قابل‌آزمایش.

## پیش‌نیازها

- `pg_dump`/`pg_restore` (PostgreSQL 16 روی این سرور) و `gpg` (GnuPG 2).
- فایل گذرواژهٔ رمزگذاری **خارج از مخزن** با مجوز `600` یا `400`:

```bash
umask 077
openssl rand -base64 48 > /etc/dana/backup.pass   # نمونه؛ مسیر واقعی را خودت انتخاب کن
chmod 600 /etc/dana/backup.pass
```

- متغیر `DATABASE_URL` (اتصال مبدأ) و برای بازگردانی
  `RESTORE_DATABASE_URL` (دیتابیس مقصد).

## پشتیبان‌گیری

```bash
export DATABASE_URL='postgres://dana:***@localhost:5432/dana'
export BACKUP_PASSPHRASE_FILE=/etc/dana/backup.pass
export BACKUP_DIR=/var/backups/dana                 # پیش‌فرض: .backups در ریشهٔ پروژه
export BACKUP_RETENTION_DAYS=14                     # پیش‌فرض ۱۴ روز
scripts/backup.sh
```

خروجی: `dana-<UTC>.dump.gpg` (رمز متقارن AES256 با GnuPG در حالت
`--pinentry-mode loopback --passphrase-file`، بدون گذرواژه در آرگومان خط فرمان)
و `dana-<UTC>.dump.gpg.sha256`. پس از ساخت، اسکریپت آرشیو را رمزگشایی و با
`pg_restore --list` بررسی می‌کند؛ در صورت خرابی، خطا برمی‌گرداند. پشتیبان‌های
قدیمی‌تر از `BACKUP_RETENTION_DAYS` حذف می‌شوند. پوشهٔ `.backups/` در
`.gitignore` است و هرگز نباید کامیت شود.

نکته: `BACKUP_DIR` داخل مخزن فقط زیر `.backups/` مجاز است؛ مسیرهای دلخواه
بیرون مخزن آزادند. فایل گذرواژه باید جدا از پشتیبان‌ها نگهداری شود (مثلاً
مدیر راز / رسانهٔ جدا).

## بازگردانی

```bash
export CONFIRM_RESTORE=yes
export RESTORE_DATABASE_URL='postgres://dana:***@localhost:5432/dana_restore'
export BACKUP_PASSPHRASE_FILE=/etc/dana/backup.pass
scripts/restore.sh /var/backups/dana/dana-20261216T210745Z.dump.gpg
```

ایمنی‌ها:

- بدون `CONFIRM_RESTORE=yes` اجرا نمی‌شود.
- اگر `RESTORE_DATABASE_URL` برابر `DATABASE_URL` باشد بدون
  `ALLOW_OVERWRITE_SAME_DB=yes` رد می‌شود.
- checksum فایل `.sha256` کنار پشتیبان پیش از رمزگشایی بررسی می‌شود؛ نبود آن
  مانع نیست ولی توصیه می‌شود نگه داشته شود.
- فایل رمزگشایی‌شده فقط در پوشهٔ موقت با مجوز `600` ساخته و با `trap` در هر
  حالت (موفق/ناموفق) حذف می‌شود.
- ابتدا `pg_restore --list` روی نسخهٔ رمزگشایی‌شده اجرا می‌شود، سپس
  `pg_restore --clean --if-exists --no-owner --no-acl --exit-on-error`.

## تمرین آزمایش‌شده (فاز ۹)

روی همین سرور در تاریخ ۲۰۲۶-۱۲-۱۷ (UTC) اجرا شد:

1. `scripts/backup.sh` → فایل `dana-20261216T210745Z.dump.gpg` با اندازهٔ
   ۱۴۳٫۷۶۸ بایت و checksum `sha256:90a847d1…253c9` ساخته شد و بررسی
   `pg_restore --list` سبز بود.
2. دیتابیس موقت `dana_restore_test` ساخته شد. اجرای بازگردانی بدون
   `CONFIRM_RESTORE=yes` با کد ۱ رد شد.
3. بازگردانی با `CONFIRM_RESTORE=yes` موفق بود. شمارش‌ها: ۵۸ جدول در
   `public` (برابر مبدأ)، ۶۶ کاربر (برابر مبدأ)، ۳ امتحان رسمی با ۳۰ سؤال
   برای هر کدام (برابر مبدأ).
4. کنترل‌های منفی: گذرواژهٔ اشتباه → خطای `Bad session key` (کد ۲)؛
   checksum دست‌کاری‌شده → `checksum mismatch` (کد ۱).
5. دیتابیس موقت حذف شد. فایل پشتیبان آزمایشی و گذرواژه در `/tmp/opencode`
   (خارج از مخزن) ماندند و در مخزن چیزی اضافه نشد.

## بازیابی در عمل (Runbook)

1. سرویس‌های API/worker/web را متوقف یا ترافیک را به حالت تعمیر ببرید
   (`maintenance_mode` یا توقف سرویس).
2. پشتیبان را در دیتابیس تازه بازگردانی کنید (`RESTORE_DATABASE_URL` جدا)،
   سپس `pnpm db:migrate` را فقط در صورت نیاز (مایگریشن‌های بعد از پشتیبان)
   اجرا کنید و `GET /v1/health` و چند پرس‌وجوی دود (تعداد کاربر/امتحان) را
   بررسی کنید.
3. در صورت تأیید، `DATABASE_URL` سرویس‌ها را به دیتابیس بازگردانی‌شده بدهید یا
   بازگردانی را با `ALLOW_OVERWRITE_SAME_DB=yes` روی دیتابیس اصلی انجام دهید.
4. `scripts/backup.sh` تازه بگیرید و `audit_log`/لاگ‌ها را بررسی کنید.
