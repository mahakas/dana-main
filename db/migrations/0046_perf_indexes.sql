-- شاخص‌های کارایی برای مسیرهای پرتکرار (فاز ۳ ارتقا).
-- همه با IF NOT EXISTS تا روی دیتابیس‌های موجود دوباره اجرا شوند.

CREATE INDEX IF NOT EXISTS materials_user_status_created_idx
  ON materials (user_id, status, created_at DESC);

CREATE INDEX IF NOT EXISTS material_chunks_material_page_idx
  ON material_chunks (material_id, page);

CREATE INDEX IF NOT EXISTS chat_messages_thread_created_desc_idx
  ON chat_messages (thread_id, created_at DESC);


CREATE INDEX IF NOT EXISTS materials_status_created_idx
  ON materials (status, created_at DESC);
