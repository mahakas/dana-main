# دیتابیس دانا (`db/`)

اسکیمای PostgreSQL 16 + pgvector برای دانا. اصل: **`db/migrations/*.sql` تنها منبع حقیقت است** و هیچ فایلی دستی شمرده نمی‌شود.

## اجرا

```bash
export DATABASE_URL=postgres://dana:dana@localhost:5432/dana
bash scripts/migrate.sh    # یا: pnpm db:migrate
pnpm db:seed               # فقط توسعه/تست - در production اجرا نکن
```

`scripts/migrate.sh`:

- همهٔ فایل‌های `db/migrations/*.sql` را به ترتیب نام اجرا می‌کند (۱۷ فایل فعلی، `0001` تا `0017`).
- هر مایگریشن را یک بار اجرا و در جدول `schema_migrations(version, checksum, applied_at)` ثبت می‌کند.
- اگر فایل یک مایگریشن **اجراشده** تغییر کرده باشد، با خطا متوقف می‌شود؛ تغییر اسکیما باید با مایگریشن جدید باشد.
- روی دیتابیس قدیمی که جدول‌ها را دارد ولی تاریخچه ندارد، وضعیت فعلی را baseline ثبت می‌کند (بدون اجرای دوباره که شکست می‌خورد).
- اگر `psql` روی میزبان نباشد، از سرویس `postgres` در Docker Compose استفاده می‌کند.

مایگریشن‌های تاریخی را بازنویسی نکن و داده را reset نکن. فایل جدید با شمارهٔ بعدی (`0018_...`) اضافه کن.

## فایل‌ها

| مسیر | محتوا |
|---|---|
| `migrations/0001_init.sql` | افزونه‌ها، enumها و جدول‌های پایه (هویت، نشست، OTP، مواد و chunk بردار، چت، کوییز، کاتالوگ، مالی، اعلان، AI usage، audit، outbox) |
| `migrations/0002_admin.sql` | پنل ادمین: نقش، approvals چهارچشمی، refund، گزارش تخلف، feature flag، کمپین اعلان + ایندکس‌ها و قفل append-only روی `audit_logs` |
| `migrations/0003_legal.sql` | `user_consents` برای نسخه‌بندی پذیرش اسناد قانونی |
| `migrations/0004_app_settings.sql` | `app_settings` تنظیم‌های زمان‌اجرای پنل ادمین |
| `0005` … `0017` | OTP/IP، پین گفتگو، نسخهٔ chunk، آماده‌سازی امتحان و فلش‌کارت، آزمون آزمایشی/شفاهی، توالی فاکتور، رسانه (پادکست/تخته)، خانواده/معلم، گیمیفیکیشن، idempotency سفارش، رزرو سهمیهٔ AI، ویژگی‌های تکمیلی فاز ۷ و آرشیو امتحانات فاز ۹ |
| `seed.sql` | داده نمونهٔ فارسی و تکرارپذیر (۷ درس، ۳ پلن، ادمین owner، flagها، کوپن `DANA10`) - `ON CONFLICT` |

## داده seed (فقط توسعه)

- ادمین owner: موبایل `09999000000` (بدون TOTP؛ در اولین ورود راه‌اندازی می‌شود).
- پلن‌ها: `free` (۰ ریال)، `plus` (۹۹۰٬۰۰۰ ریال)، `pro` (۱٬۹۹۰٬۰۰۰ ریال) - ماهانه.
- Flagها: `ai.chat` و `payments.enabled` فعال؛ کوپن `DANA10`.

هیچ حساب یا رمز پیش‌فرضی نباید در production seed شود.

## نکته‌های طراحی

- همه کلیدها `uuid` (به‌جز `audit_logs` و `outbox` که `bigserial` هستند)، همه پول‌ها `bigint` ریال، همه زمان‌ها `timestamptz`.
- `material_chunks.embedding` از نوع `vector(1024)` است؛ مدل embedding با ابعاد دیگر یعنی مایگریشن جدید.
- `REVOKE/GRANT` روی `audit_logs` فقط وقتی اعمال می‌شود که نقش `app_role` وجود داشته باشد (بلوک `DO`).
- بازنشانی کامل دیتابیس توسعه: `docker compose down -v` (همه داده پاک می‌شود).
- پشتیبان/بازگردانی: `scripts/backup.sh` و `scripts/restore.sh` در [`docs/ops/backup-restore.md`](../docs/ops/backup-restore.md).
