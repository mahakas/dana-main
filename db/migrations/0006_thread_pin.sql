-- پین‌کردن گفتگو: گفتگوهای پین‌شده بالای تاریخچه گفتگوها می‌آیند.
-- pinned_at خالی یعنی پین نیست؛ زمان پین‌کردن برای ترتیب داخل گروه پین‌شده‌هاست.
ALTER TABLE chat_threads ADD COLUMN IF NOT EXISTS pinned_at timestamptz;

CREATE INDEX IF NOT EXISTS chat_threads_user_pinned_idx
  ON chat_threads (user_id, pinned_at DESC NULLS LAST, created_at DESC, id DESC)
  WHERE deleted_at IS NULL;
