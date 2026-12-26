# ADR نهایی پیشنهادی: `RBAC-01` — بازطراحی ساختار دسترسی مدیران DANA

- **شناسه تصمیم:** `ADR-RBAC-01`
- **تاریخ:** 2026-12-24
- **وضعیت:** **پیشنهاد نهایی جهت تأیید مالک پروژه** (هیچ نقش، مجوز یا کد دسترسی در این مرحله تغییر نکرده است)
- **مرجع سورس واقعی:**
  - `dana/apps/api/src/lib/admin-permissions.ts`
  - `dana/apps/api/src/modules/admin.ts` (`makeRequireAdmin` متصل در `app.ts:286`)
  - `dana/apps/api/src/modules/adminAiGateway.ts`
  - `dana/apps/api/src/modules/adminContent.ts`
  - `dana/apps/api/src/modules/notifications.ts`
  - `dana/apps/api/src/modules/ops.ts`
  - `dana/apps/api/src/modules/support.ts`
  - `dana/apps/web/features/admin/AdminSidebar.tsx` و `dana/apps/web/app/admin/page.tsx`

---

## ۱. ساختار فعلی نقش‌ها و ۲۹ مجوز (استخراج از سورس واقعی)

### ۱.۱. نقش‌های فعلی (`ROLE_PERMISSIONS` در `admin-permissions.ts:47-72`)
۷ نقش ادمین در سیستم تعریف شده‌اند:

| نقش (`AdminRole`) | تعداد مجوز فعلی | توضیح |
|---|---|---|
| `owner` | **۲۹ / ۲۹** | تنها Super Admin؛ تنها نقشی که `admins.read` و `admins.write` دارد. |
| `admin` | **۲۷ / ۲۹** | آرایه ثابت `ALL` (همه ۲۹ مجوز به‌جز `admins.read` و `admins.write`) — **ریشه `RBAC-01`**. |
| `support` | ۶ / ۲۹ | `users.read`, `users.act`, `payments.read`, `payments.inquiry`, `support.read`, `support.write` |
| `finance` | ۸ / ۲۹ | `payments.read`, `payments.inquiry`, `payments.verify`, `payments.refund`, `plans.read`, `coupons.read`, `coupons.write`, `audit.read` |
| `content` | ۵ / ۲۹ | `content.read`, `content.write`, `content.publish`, `content.archive`, `audit.read` |
| `moderator` | ۳ / ۲۹ | `users.read`, `users.act`, `audit.read` |
| `analyst` | ۷ / ۲۹ | `users.read`, `payments.read`, `plans.read`, `ai.read`, `audit.read`, `content.read`, `ops.read` |

### ۱.۲. فهرست کامل ۲۹ مجوز موجود و وضعیت مصرف آن‌ها

| # | مجوز | دسته | محل مصرف (`requireAdmin`) | وابستگی / نکته ممیزی |
|---|---|---|---|---|
| 1 | `users.read` | کاربران | `GET /v1/admin/users`, `:id`, `family/links`, `overview` (4) | `overview` به اشتباه فقط به `users.read` گره خورده (آمار مالی/سیستمی در overview). |
| 2 | `users.act` | کاربران | `suspend`, `unsuspend`, `PATCH /users/:id`, `DELETE /users/:id`, `restore`, `revoke-sessions`, `PATCH/DELETE family/links/:id`, `weekly-digest/run` (9) | **بیش‌ازحد فشرده:** ویرایش پروفایل، حذف کاربر، لغو نشست و اجرای digest هفتگی همه زیر یک مجوز هستند. |
| 3 | `users.role` | کاربران | `POST /users/:id/role`, `GET /role-requests`, `approve`, `reject` (4) | دارای محافظ `actor.id === id` روی تغییر نقش خود و بررسی `existing.user_id === actor.id` روی درخواست نقش. |
| 4 | `payments.read` | مالی | `GET /payments`, `orders`, `refunds` (3) | خواندن لیست تراکنش‌ها، سفارش‌ها و بازپرداخت‌ها. |
| 5 | `payments.inquiry` | مالی | `POST /payments/:id/inquiry` (1) | استعلام از درگاه بدون تغییر وضعیت نهایی. |
| 6 | `payments.verify` | مالی | `POST /payments/:id/manual-verify`, `payments/reconcile` (2) | عملیات حساس مالی (تأیید دستی و آشتی). |
| 7 | `payments.refund` | مالی | `POST /refunds` (1) | ثبت درخواست بازپرداخت (جداسازی از تأیید برای کنترل چهارچشم). |
| 8 | `payments.refund.approve` | مالی | `POST /refunds/:id/approve`, `reject` (2) | کنترل چهارچشم در کد (`requested_by <> actor.id`) و DB قفل شده؛ اصلاح P1 `B17D-REFUND-02` اعمال شده است. |
| 9 | `plans.read` | مالی/محصول | `GET /plans` (1) | خواندن پلن‌ها. |
| 10 | `plans.write` | مالی/محصول | `POST /plans`, `PATCH /plans/:id` (2) | تغییر قیمت/پلن. |
| 11 | `ai.read` | هوش مصنوعی | `ai/status`, `ai/models`, `ai/models/:id/health`, `ai/keys`, `ai/usage` (5) | `analyst` هم به `ai/keys` (متادیتای کلیدها) دسترسی دارد — نیاز به بررسی تفکیک (`AI-DATA-01`). |
| 12 | `ai.write` | هوش مصنوعی | `ai/models` (create/update/delete), `ai/keys` (create/block/unblock/delete), `ai/cache/clear` (8) | عملیات کلیدی زیرساخت AI؛ بهتر است در فاز بعد به `ai.models.write` و `ai.keys.write` تفکیک شود. |
| 13 | `coupons.read` | مالی/فروش | `GET /coupons` (1) | خواندن کدهای تخفیف. |
| 14 | `coupons.write` | مالی/فروش | `POST /coupons`, `PATCH /coupons/:id` (2) | ساخت/ویرایش کوپن. |
| 15 | `flags.read` | سیستم | `GET /flags`, `GET /flags/:key` (2) | خواندن feature flagها. |
| 16 | `flags.write` | سیستم | `PATCH /flags/:key` (1) | تغییر feature flagها در زمان اجرا. |
| 17 | `settings.read` | سیستم | `GET /settings` (1) | خواندن تنظیمات زمان اجرا. |
| 18 | `settings.write` | سیستم | `PATCH /settings/:key`, `POST /notifications/broadcast` (2) | **بیش‌ازحد فشرده:** ارسال اعلان عمومی (broadcast) به اشتباه زیر `settings.write` قرار گرفته است. |
| 19 | `materials.backfill` | داده/AI | `materials/backfill-embeddings`, `materials/rechunk` (2) | عملیات سنگین batch روی embedding و chunking. |
| 20 | `admins.read` | تیم ادمین | `GET /team` (1) | فقط `owner`. |
| 21 | `admins.write` | تیم ادمین | `POST /team`, `POST /team/:userId/revoke` (2) | فقط `owner`. **یافته `B06-01`:** بررسی آخرین `owner` بیرون از تراکنش/قفل انجام می‌شود. |
| 22 | `audit.read` | ممیزی | `GET /audit/filters`, `GET /audit` (2) | **یافته `B17D-AUDIT-01`:** بدون scope است؛ `content`/`finance`/`moderator`/`analyst` کل لاگ ممیزی (شامل رویدادهای تیم/مالی) را می‌بینند. |
| 23 | `content.read` | محتوا | `exams`, `exams/import`, `archive-requests`, `exams/:id`, `versions`, `import/:id`, `import/:id/report` (7) | خواندن آزمون‌ها و گزارش ورود محتوا (`CONTENT-DATA-01`). |
| 24 | `content.write` | محتوا | `PATCH exams/:id`, `versions/:v/restore`, `import/preview`, `import/:id/confirm`, `import/:id/process` (5) | ویرایش و import آزمون. |
| 25 | `content.publish` | محتوا | **مصرف‌نشده در هیچ routeای (0)** | تعریف شده ولی در `adminContent.ts` به هیچ endpoint متصل نیست. |
| 26 | `content.archive` | محتوا | `archive-request`, `archive-requests/:id/decide`, `exams/:id/restore` (3) | چرخه بایگانی/بازیابی آزمون. |
| 27 | `ops.read` | عملیات | `GET /v1/admin/ops/health` (1) | وضعیت سلامت سرویس. |
| 28 | `support.read` | پشتیبانی | `GET /v1/admin/support-requests` (1) | خواندن تیکت‌های پشتیبانی. |
| 29 | `support.write` | پشتیبانی | `PATCH /v1/admin/support-requests/:id` (1) | پاسخ/تغییر وضعیت تیکت پشتیبانی. |

> **جمع مسیرها:** ۴۵ (`admin.ts`) + ۱۳ (`adminAiGateway.ts`) + ۱۵ (`adminContent.ts`) + ۱ (`notifications.ts`) + ۱ (`ops.ts`) + ۲ (`support.ts`) = **۷۷ مسیر `requireAdmin`** (۱ مسیر `/v1/admin/me` بدون مجوز خاص + ۷۶ مسیر با مجوز مشخص).

---

## ۲. ماتریس فعلی Role × Permission (۲۹ × ۷)

| مجوز | `owner` | `admin` (فعلی) | `support` | `finance` | `content` | `moderator` | `analyst` |
|---|:---:|:---:|:---:|:---:|:---:|:---:|:---:|
| `users.read` | ✅ | ✅ | ✅ | — | — | ✅ | ✅ |
| `users.act` | ✅ | ✅ | ✅ | — | — | ✅ | — |
| `users.role` | ✅ | ✅ | — | — | — | — | — |
| `payments.read` | ✅ | ✅ | ✅ | ✅ | — | — | ✅ |
| `payments.inquiry` | ✅ | ✅ | ✅ | ✅ | — | — | — |
| `payments.verify` | ✅ | ✅ | — | ✅ | — | — | — |
| `payments.refund` | ✅ | ✅ | — | ✅ | — | — | — |
| `payments.refund.approve` | ✅ | ✅ | — | — | — | — | — |
| `plans.read` | ✅ | ✅ | — | ✅ | — | — | ✅ |
| `plans.write` | ✅ | ✅ | — | — | — | — | — |
| `ai.read` | ✅ | ✅ | — | — | — | — | ✅ |
| `ai.write` | ✅ | ✅ | — | — | — | — | — |
| `coupons.read` | ✅ | ✅ | — | ✅ | — | — | — |
| `coupons.write` | ✅ | ✅ | — | ✅ | — | — | — |
| `flags.read` | ✅ | ✅ | — | — | — | — | — |
| `flags.write` | ✅ | ✅ | — | — | — | — | — |
| `settings.read` | ✅ | ✅ | — | — | — | — | — |
| `settings.write` | ✅ | ✅ | — | — | — | — | — |
| `materials.backfill` | ✅ | ✅ | — | — | — | — | — |
| `admins.read` | ✅ | — | — | — | — | — | — |
| `admins.write` | ✅ | — | — | — | — | — | — |
| `audit.read` | ✅ | ✅ | — | ✅ | ✅ | ✅ | ✅ |
| `content.read` | ✅ | ✅ | — | — | ✅ | — | ✅ |
| `content.write` | ✅ | ✅ | — | — | ✅ | — | — |
| `content.publish` | ✅ | ✅ | — | — | ✅ | — | — |
| `content.archive` | ✅ | ✅ | — | — | ✅ | — | — |
| `ops.read` | ✅ | ✅ | — | — | — | — | ✅ |
| `support.read` | ✅ | ✅ | ✅ | — | — | — | — |
| `support.write` | ✅ | ✅ | ✅ | — | — | — | — |

---

## ۳. نگاشت صفحات و پنل‌های Admin UI (`apps/web`)

در `AdminSidebar.tsx` و `apps/web/app/admin/page.tsx` ناوبری ادمین شامل ۴ گروه است. **یافته مهم:** در جست‌وجوی `apps/web/features/admin/` و `apps/web/app/admin/` هیچ بررسی `can()` یا فیلتر مجوز سمت کلاینت روی `ADMIN_PERMISSIONS` یافت نشد؛ کنترل دسترسی فعلاً متکی به پاسخ `403` از API است.

| گروه UI | تب / مسیر | مجوز(های) متناظر API |
|---|---|---|
| نمای کلی و اطلاع‌رسانی | `overview` | `users.read` *(پیشنهاد تفکیک آمار مالی از غیرمالی)* |
| نمای کلی و اطلاع‌رسانی | `broadcast` | `settings.write` *(پیشنهاد مجوز مستقل `notifications.broadcast`)* |
| نمای کلی و اطلاع‌رسانی | `audit` | `audit.read` *(پیشنهاد scope به دامنه نقش)* |
| کاربران و دسترسی | `users` | `users.read`, `users.act`, `users.role` |
| کاربران و دسترسی | `roleRequests` | `users.role` |
| کاربران و دسترسی | `family` | `users.read`, `users.act` |
| کاربران و دسترسی | `team` | `admins.read`, `admins.write` (فقط `owner`) |
| کاربران و دسترسی | `support` | `support.read`, `support.write` |
| مالی و فروش | `payments` | `payments.read`, `payments.inquiry`, `payments.verify` |
| مالی و فروش | `orders` | `payments.read` |
| مالی و فروش | `refunds` | `payments.read`, `payments.refund`, `payments.refund.approve` |
| مالی و فروش | `plans` | `plans.read`, `plans.write` |
| مالی و فروش | `coupons` | `coupons.read`, `coupons.write` |
| سیستم و محتوا | `ai` | `ai.read`, `ai.write` |
| سیستم و محتوا | `flags` | `flags.read`, `flags.write` |
| سیستم و محتوا | `settings` | `settings.read`, `settings.write`, `materials.backfill` |
| سیستم و محتوا | `/admin/content` | `content.read`, `content.write`, `content.archive` (`content.publish` بلااستفاده) |

---

## ۴. یافته‌های کلیدی امنیتی و ساختاری (دلیل نیاز به `RBAC-01`)

1. **دسترسی فراگیر نقش `admin` (۲۷/۲۹ مجوز):** هر کاربری با نقش `admin` به تأیید بازپرداخت، تغییر کلیدهای AI، تنظیمات زمان اجرا، حذف کاربر و `audit.read` کل سیستم دسترسی دارد.
2. **مسابقه هم‌زمانی آخرین مالک (`B06-01` — تأییدشده در `admin.ts:2506-2573`):** در هر دو مسیر `POST /v1/admin/team` (خطوط ۲۵۱۱–۲۵۱۸) و `POST /v1/admin/team/:userId/revoke` (خطوط ۲۵۶۱–۲۵۶۸)، کوئری `SELECT count(*)::int FROM admin_members WHERE role = 'owner' AND revoked_at IS NULL` **بیرون از تراکنش و بدون قفل** اجرا می‌شود. تنزل/لغو هم‌زمان دو `owner` توسط یکدیگر می‌تواند تعداد `owner` فعال را به صفر برساند.
3. **بلااستفاده بودن `content.publish`:** تعریف شده اما به هیچ routeای متصل نیست.
4. **بیش‌ازحد فشرده بودن `settings.write` و `users.act`:**
   - ارسال `broadcast` زیر `settings.write` قرار دارد.
   - حذف کاربر (`DELETE /users/:id`) و لغو نشست و اجرای `weekly-digest/run` همه زیر `users.act` هستند.
5. **عدم scoping در `audit.read` (`B17D-AUDIT-01`):** نقش‌های تخصصی (`content`, `finance`, `moderator`, `analyst`) کل رکوردهای `audit_logs` را می‌بینند.
6. **نبود نمایش مجوزهای مؤثر در UI:** `AdminSidebar` بر اساس `member.permissions` تب‌ها را فیلتر نمی‌کند.

---

## ۵. مدل پیشنهادی: Permission Catalog قابل مدیریت توسط `owner`

**انتخاب پیشنهادی (گزینه B از ADR-01 — Additive & Backward-Compatible):**
حفظ `owner` به‌عنوان تنها Super Admin غیرقابل‌محدود و حذف تدریجی `ALL` ضمنی برای نقش `admin` از طریق یک **کاتالوگ مجوز در دیتابیس** همراه با overrideهای صریح در سطح عضو.

### ۵.۱. طرح جداول جدید (Additive Migration — بدون شکستن جدول‌های فعلی)
```sql
-- ۱. کاتالوگ ثابت/نسخه‌دار مجوزها (sync از کد در startup/migration)
CREATE TABLE admin_permission_catalog (
  key           text PRIMARY KEY,           -- مثل 'payments.refund.approve'
  domain        text NOT NULL,              -- 'users' | 'payments' | 'ai' | 'content' | 'system' | 'team' | 'audit' | 'ops' | 'support'
  risk_level    text NOT NULL CHECK (risk_level IN ('low', 'medium', 'high', 'critical')),
  title_fa      text NOT NULL,
  description_fa text NOT NULL,
  is_owner_only boolean NOT NULL DEFAULT false,
  is_active     boolean NOT NULL DEFAULT true,
  created_at    timestamptz NOT NULL DEFAULT now()
);

-- ۲. نگاشت پیش‌فرض نقش → مجوز (قابل تنظیم توسط owner برای نقش‌های غیر-owner)
CREATE TABLE admin_role_permissions (
  role            admin_role NOT NULL,
  permission_key  text NOT NULL REFERENCES admin_permission_catalog(key),
  enabled         boolean NOT NULL DEFAULT true,
  updated_by      uuid REFERENCES users(id),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (role, permission_key)
);

-- ۳. override/grant صریح در سطح عضو (با تاریخ انقضا و دلیل اجباری)
CREATE TABLE admin_member_permission_overrides (
  user_id         uuid NOT NULL REFERENCES admin_members(user_id) ON DELETE CASCADE,
  permission_key  text NOT NULL REFERENCES admin_permission_catalog(key),
  effect          text NOT NULL CHECK (effect IN ('allow', 'deny')),
  reason          text NOT NULL,
  expires_at      timestamptz,
  granted_by      uuid NOT NULL REFERENCES users(id),
  created_at      timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, permission_key)
);
```

### ۵.۲. قاعده ارزیابی مجوز مؤثر (`effectivePermissions`)
1. اگر `member.revoked_at IS NOT NULL` → رد (`403`).
2. اگر `member.role === 'owner'` → اجازه کامل (`29/29` + مجوزهای آینده)، قابل محدودسازی با `deny` روی خودش نیست.
3. برای سایر نقش‌ها:
   - شروع از مجموعه `admin_role_permissions` (در صورت خاموش بودن feature flag `rbac_db_catalog_enabled`، fallback به `ROLE_PERMISSIONS` ثابت فعلی).
   - اعمال `admin_member_permission_overrides` منقضی‌نشده (`expires_at IS NULL OR expires_at > now()`).
   - **قاعده امنیت:** `deny` همیشه بر `allow` اولویت دارد؛ مجوزهای `is_owner_only = true` (`admins.read`, `admins.write`, مدیریت کاتالوگ) **هرگز** با override به نقش‌های غیر-`owner` داده نمی‌شوند.
4. خروجی `GET /v1/admin/me` شامل آرایه `permissions: AdminPermission[]` (مجموعه مؤثر واقعی) می‌شود تا UI بر اساس آن تب‌ها و دکمه‌ها را نمایش دهد.

---

## ۶. محافظ‌های اجباری ضد Self-Escalation و آخرین `owner`

1. **ممنوعیت Self-Escalation:**
   - هیچ عضوی (حتی `owner`) نمی‌تواند نقش یا override مجوزهای **خودش** را از `/v1/admin/team*` یا `/v1/admin/permissions*` تغییر دهد (`actor.id === targetUserId` → `409 Conflict`).
   - فقط `owner` می‌تواند `admin_role_permissions` و `admin_member_permission_overrides` را تغییر دهد؛ مجوزهای `is_owner_only` روی سایر نقش‌ها reject می‌شوند.
   - تغییر `users.role` خود کاربر و تأیید `role_requests` خود کاربر همچنان مسدود می‌ماند.
2. **حفاظت اتمیک از آخرین `owner` (رفع `B06-01`):**
   در **هر دو** مسیر `POST /v1/admin/team` و `POST /v1/admin/team/:userId/revoke`:
   ```sql
   BEGIN;
   -- قفل ردیف‌های owner فعال برای سریال‌سازی تنزل/لغو هم‌زمان
   SELECT user_id FROM admin_members
   WHERE role = 'owner' AND revoked_at IS NULL
   ORDER BY user_id ASC
   FOR UPDATE;

   -- بررسی اینکه اگر target یکی از ownerهاست، حداقل ۲ owner فعال وجود داشته باشد
   -- سپس UPDATE / INSERT انجام شود و audit_logs داخل همان تراکنش ثبت گردد
   COMMIT;
   ```
   *(در تست‌های هم‌زمانی، دو درخواست تنزل/لغو متقابل دو `owner` نباید هر دو موفق شوند: دقیقاً یکی `200/204` و دیگری `409`.)*
3. **ثبت ممیزی اجباری:** تمام تغییرات کاتالوگ، نقش و override با `actor_id`، `diff` (before/after)، `reason` و `ip` در `audit_logs` ثبت شوند.

---

## ۷. برنامه مهاجرت مرحله‌ای، سازگاری عقب‌رو و Rollback

| فاز | اقدام | رفتار Production | معیار خروج / تأیید |
|---|---|---|---|
| **فاز ۰ (فعلی — طراحی)** | تأیید ADR و ماتریس هدف برای نقش `admin` توسط مالک | بدون تغییر | تأیید مکتوب مالک روی مجوزهای `admin` و تفکیک‌های جدید |
| **فاز ۱ (Additive + `B06-01`)** | ایجاد جداول کاتالوگ + seed معادل `ROLE_PERMISSIONS` فعلی + اصلاح اتمیک آخرین `owner` (`FOR UPDATE`) + افزودن `permissions[]` به `/v1/admin/me` | **۱۰۰٪ سازگار با عقب** (رفتار دسترسی تغییری نمی‌کند) | تست‌های هم‌زمانی `B06-01` روی Postgres 16 سبز شوند |
| **فاز ۲ (Shadow / Report-Only)** | فعال‌سازی ارزیابی DB در حالت `shadow` (مقایسه نتیجه قدیمی و جدید و لاگ اختلاف بدون مسدودسازی) | بدون قطع دسترسی | ۰ اختلاف غیرمنتظره در بازه پایش |
| **فاز ۳ (UI + Owner Catalog)** | اضافه کردن صفحه مدیریت کاتالوگ/override برای `owner` و فیلتر تب‌های `AdminSidebar` بر اساس `member.permissions` | رفتار امنیتی همچنان با API کنترل می‌شود | تست کامل نقش‌های `support`, `finance`, `content`, `moderator`, `analyst` |
| **فاز ۴ (Enforce + تفکیک مجوزها)** | فعال‌سازی `rbac_db_catalog_enabled = true`، حذف `ALL` ضمنی `admin` پس از backfill صریح، scope کردن `audit.read`، و تفکیک `notifications.broadcast` / `users.delete` | اجرای least privilege | تأیید نهایی مالک + پاس کامل تست‌ها |

### برنامه Rollback
- در فازهای ۲ تا ۴، خاموش کردن feature flag `rbac_db_catalog_enabled = false` فوراً ارزیابی را به `ROLE_PERMISSIONS` ثابت برمی‌گرداند بدون نیاز به revert کردن دیتابیس یا migration مخرب.
- جداول جدید additive هستند؛ در صورت Rollback داده‌ای از بین نمی‌رود.
- هر تغییر `admin_role_permissions` یا `admin_member_permission_overrides` از طریق `audit_logs` قابل بازگردانی است.

---

## ۸. سناریوهای تست الزامی (پیش از فعال‌سازی فاز ۴)

1. **ماتریس ۲۹ × ۷:** تست خودکار روی `can()` و `requireAdmin()` برای تمام ۷ نقش و همه ۷۶ مسیر مجوزدار.
2. **ضد Self-Escalation:**
   - تلاش یک `owner` برای تنزل/لغو خودش → `409`.
   - تلاش یک `admin` برای اعطای `admins.write` یا `payments.refund.approve` یا ویرایش کاتالوگ → `403`.
   - تلاش برای اضافه کردن `is_owner_only` به نقش غیر-`owner` با override → `400/403`.
3. **هم‌زمانی آخرین `owner` (`B06-01` روی Postgres 16 واقعی):**
   - دو `owner` به‌صورت هم‌زمان همدیگر را `revoke` یا به `admin` تنزل می‌دهند → دقیقاً یکی موفق و دیگری `409`، تعداد `owner` فعال >= ۱.
4. **Override و انقضا:**
   - `allow` فعال اجازه می‌دهد، `deny` روی همان مجوز اجازه را می‌بندد، و پس از `expires_at` مجوز خودکار منقضی می‌شود.
5. **Fallback / Rollback:**
   - با خاموش شدن `rbac_db_catalog_enabled`، دسترسی‌ها دقیقاً مطابق `ROLE_PERMISSIONS` قبلی عمل می‌کنند.
6. **کنترل چهارچشم بازپرداخت:**
   - حتی با داشتن `payments.refund` و `payments.refund.approve`، تأیید درخواست خود → `403/409`.

---

## ۹. ریسک‌ها و نکات تصمیم‌گیری مالک

| ریسک | اثر | راهکار کاهش |
|---|---|---|
| قفل شدن ادمین‌های فعلی پس از حذف `ALL` | متوسط/بالا | backfill صریح مجوزهای فعلی + فاز Shadow قبل از Enforce |
| وابستگی UI به پاسخ `403` به‌جای `member.permissions` | کم/متوسط | افزودن `permissions[]` به `/v1/admin/me` در فاز ۱ و به‌روزرسانی `AdminSidebar` در فاز ۳ |
| پیچیدگی نگهداری overrideهای دائمی | متوسط | اجبار `reason` + پشتیبانی `expires_at` + گزارش دوره‌ای overrideها برای `owner` |
| ریسک صفر شدن `owner` در رقابت زمانی | **بالا** | قفل `FOR UPDATE` داخل تراکنش در فاز ۱ (رفع `B06-01`) |
