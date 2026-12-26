-- جست‌وجوی ترکیبی (hybrid search): ایندکس متن کامل روی متن تکه‌های مواد.
-- Postgres پیکربندی زبان فارسی ندارد، پس از config ساده استفاده می‌شود:
-- توکن‌سازی پیش‌فرض روی نویسه‌های یونیکد کار می‌کند و ریشه‌یابی فارسی انجام نمی‌شود
-- (تطابق دقیق واژه، که برای اسم‌ها و اصطلاح‌های فنی همان چیزی است که می‌خواهیم).

ALTER TABLE material_chunks
  ADD COLUMN search_vector tsvector
  GENERATED ALWAYS AS (to_tsvector('simple', coalesce(content, ''))) STORED;

CREATE INDEX material_chunks_search_idx ON material_chunks USING GIN (search_vector);
