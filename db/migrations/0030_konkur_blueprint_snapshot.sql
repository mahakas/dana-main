-- 0030_konkur_blueprint_snapshot.sql — WP-KONKUR-SNAPSHOT-PERSISTENCE-01 (افزایشی، غیرمخرب)
--
-- چرا: پیش از این، تصویر سؤال‌های یک آزمون کنکور فقط هنگام شروع تلاش از بانک
-- سؤال ساخته می‌شد؛ یعنی اگر بانک سؤال بعد از انتشار عوض می‌شد، آزمون منتشرشده
-- دیگر همان چیزی نبود که مدیر تأیید کرده بود. حالا Snapshot هنگام انتشار
-- ساخته و قفل می‌شود و مسیر شروع آزمون فقط همان را می‌خواند.
--
-- افزودنی‌ها:
--   1. ستون اختیاری `question_snapshot jsonb` روی `konkur_blueprints`.
--      ساختار سند (schema_version, blueprint_id, blueprint_version,
--      published_at, items, questions) در کد تعریف می‌شود.
--      مقدار NULL یعنی نسخهٔ منتشرنشده یا نسخهٔ قدیمی بدون Snapshot.
--   2. ایندکس جزئی برای یافتن نسخه‌های منتشرشدهٔ دارای Snapshot.
--
-- هیچ ردیف موجودی بازنویسی نمی‌شود؛ نسخه‌های قدیمی با Snapshot تهی می‌مانند و
-- مسیر شروع آزمون برای آن‌ها خطای کنترل‌شده برمی‌گرداند (نه ساخت حدسی).
--
-- Rollback (فقط اگر لازم شد؛ داده از دست نمی‌رود، فقط Snapshotها حذف می‌شوند):
--   BEGIN;
--   DROP INDEX IF EXISTS konkur_blueprints_snapshot_idx;
--   ALTER TABLE konkur_blueprints DROP COLUMN IF EXISTS question_snapshot;
--   COMMIT;

BEGIN;

ALTER TABLE konkur_blueprints
  ADD COLUMN IF NOT EXISTS question_snapshot jsonb;

CREATE INDEX IF NOT EXISTS konkur_blueprints_snapshot_idx
  ON konkur_blueprints(id)
  WHERE question_snapshot IS NOT NULL;

COMMIT;
