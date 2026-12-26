-- آواتار انتخابی کاربر (فاز ۷ تکمیلی): خانم یا آقا؛ خالی یعنی حرف اول نام.
ALTER TABLE users ADD COLUMN IF NOT EXISTS avatar text;
ALTER TABLE users DROP CONSTRAINT IF EXISTS users_avatar_check;
ALTER TABLE users ADD CONSTRAINT users_avatar_check
  CHECK (avatar IS NULL OR avatar IN ('female', 'male'));
