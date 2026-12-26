-- کد پلن از enum سه‌مقداری (free/plus/pro) به متن آزاد تغییر می‌کند تا ادمین
-- بتواند از پنل، پلن تازه با کد دلخواه بسازد و کد پلن‌های قبلی را هم ویرایش کند.
BEGIN;
ALTER TABLE plans ALTER COLUMN code TYPE text USING code::text;
DROP TYPE plan_code;
COMMIT;
