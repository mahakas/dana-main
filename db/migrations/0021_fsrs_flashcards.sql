-- FSRS برای فلش‌کارت‌ها: وضعیت الگوریتم روی خود کارت و گزارش هر مرور برای
-- مقایسهٔ پیش‌بینی (احتمال یادآوری) با نتیجهٔ واقعی.

ALTER TABLE flashcards
  ADD COLUMN stability    real NOT NULL DEFAULT 0,
  ADD COLUMN difficulty   real NOT NULL DEFAULT 0,
  ADD COLUMN fsrs_state   text NOT NULL DEFAULT 'new',
  ADD COLUMN last_reviewed_at timestamptz,
  ADD COLUMN elapsed_days int NOT NULL DEFAULT 0,
  ADD COLUMN scheduled_days int NOT NULL DEFAULT 0;

ALTER TABLE flashcards
  ADD CONSTRAINT flashcards_fsrs_state_check
  CHECK (fsrs_state IN ('new', 'review', 'relearning'));

CREATE TABLE flashcard_reviews (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  card_id             uuid NOT NULL REFERENCES flashcards(id) ON DELETE CASCADE,
  user_id             uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  algorithm           text NOT NULL CHECK (algorithm IN ('sm2', 'fsrs')),
  rating              int NOT NULL CHECK (rating BETWEEN 1 AND 4),
  quality             int NOT NULL CHECK (quality BETWEEN 0 AND 5),
  interval_days       int NOT NULL,
  stability           real,
  difficulty          real,
  predicted_retention real,
  reviewed_at         timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX flashcard_reviews_card_idx ON flashcard_reviews(card_id, reviewed_at DESC);
CREATE INDEX flashcard_reviews_user_idx ON flashcard_reviews(user_id, reviewed_at DESC);
