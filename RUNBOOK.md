# Runbook عملیات دانا

> برای اپراتور روی سرور Production. همهٔ دستورها از مسیر `/srv/dana` و با `--env-file .env.production -f docker-compose.prod.yml` اجرا می‌شوند؛ برای کوتاهی `DC` یعنی همین بخش.

```bash
DC="docker compose --env-file .env.production -f docker-compose.prod.yml"
```

## ۱. بررسی روزانه

```bash
$DC ps                                   # همه up/healthy؟
curl -fsS https://$DOMAIN/v1/health       # API و DB
curl -fsS https://$DOMAIN/offline -o /dev/null && echo web-ok
df -h /                                  # دیسک < ۸۰٪
docker system df                         # فضای image/volume
$DC logs --since=24h api worker | grep -iE "error|خطا" | tail -50
```

انتظار: `{"status":"ok","db":"ok"}`، وضعیت `healthy`، و دیسک کافی.

## ۲. ری‌استارت و به‌روزرسانی

```bash
# یک سرویس
$DC restart api
# نسخهٔ جدید
$DC build && bash scripts/migrate.sh && $DC up -d
# توقف کامل (داده در volume می‌ماند)
$DC down
```

## ۳. لاگ و عیب‌یابی سریع

| نشانه | بررسی | اقدام |
|---|---|---|
| API بالا نمی‌آید | `$DC logs api` | خطای «پیکربندی محیط نامعتبر» یعنی متغیر env کم/غلط است؛ خطای JWT یعنی `JWT_SECRET` پیش‌فرض است |
| `db: down` در health | `$DC logs postgres`، `$DC ps postgres` | `$DC restart postgres`؛ سپس api؛ اگر volume پر است §۶ |
| چت خطای AI | `$DC logs api | grep -i provider` | کلید/آدرس ارائه‌دهنده و وضعیت سرویس بیرونی |
| کد پیامک نمی‌آید | `$DC logs api | grep -i sms` | کلید کاوه‌نگار/اعتبار پنل؛ بدون آن درخواست ۵۰۳ است (نه موفقیت جعلی) |
| پرداخت در انتظار | پنل ادمین → تراکنش‌ها، `$DC logs api | grep payment` | تطبیق خودکار هر ۱۰ دقیقه (اگر روشن باشد)؛ تأیید دستی با مجوز |
| صف گیر کرده | `redis-cli` داخل کانتینر redis: `LLEN bull:dana-materials:wait` | `$DC restart worker`؛ jobهای ناموفق در پنل صف |
| ۴۲۹ زیاد | تنظیمات ادمین/Redis | سقف AI ۳۰/دقیقه/IP؛ اگر Redis قطع باشد fallback محلی فعال می‌شود |

## ۴. پشتیبان‌گیری (روزانه، خارج از سرور)

روش رمزگذاری‌شدهٔ پروژه در [`docs/ops/backup-restore.md`](docs/ops/backup-restore.md) است. خلاصهٔ عملی:

```bash
# دیتابیس
$DC exec -T postgres pg_dump -U dana -Fc dana > /backup/dana-$(date +%F).dump
# فایل‌های آپلودی
docker run --rm -v dana-prod_uploads:/data -v /backup:/backup alpine \
  tar -czf /backup/uploads-$(date +%F).tgz -C /data .
# رمزگذاری و انتقال
gpg --encrypt --recipient ops@example.com /backup/dana-$(date +%F).dump
scp /backup/*.gpg backup-host:/backups/dana/
```

پشتیبان را **روی همان سرور** نگه ندار. یک drill بازگردانی در staging انجام بده ([`docs/ops/backup-restore.md`](docs/ops/backup-restore.md)).

## ۵. بازگردانی

1. اعلام توقف سرویس: `$DC stop web api worker`.
2. بازگردانی دیتابیس:
   ```bash
   $DC exec -T postgres pg_restore -U dana -d dana --clean --if-exists < dana-YYYY-MM-DD.dump
   ```
3. بازگردانی uploads در volume.
4. `$DC up -d` و بررسی `/v1/health` و ورود آزمایشی.
5. اگر مایگریشن جدیدتر از پشتیبان بود، `bash scripts/migrate.sh` را دوباره اجرا کن.

## ۶. دیسک و منابع

```bash
df -h /; docker system df; $DC exec postgres df -h /var/lib/postgresql/data
# پاک‌سازی امن: فقط cache build و imageهای بی‌استفاده
docker builder prune -f
docker image prune -f
```

اگر volume دیتابیس پر است: پشتیبان بگیر، سپس بایگانی رسانه‌ها/لاگ‌ها و در نهایت گسترش دیسک سرور.

## ۷. گواهی TLS

Caddy خودکار تمدید می‌کند. بررسی:

```bash
echo | openssl s_client -servername $DOMAIN -connect $DOMAIN:443 2>/dev/null | openssl x509 -noout -dates
$DC logs caddy | tail -20
```

اگر گواهی تمدید نشد: باز بودن ۸۰/۴۴۳ و DNS را بررسی و `$DC restart caddy` کن.

## ۸. چرخش راز

```bash
# نمونه: JWT_SECRET (همه نشست‌ها باطل می‌شوند)
sed -i "s|^JWT_SECRET=.*|JWT_SECRET=$(openssl rand -base64 48)|" .env.production
$DC up -d api worker web
# کلید AI/پیامک/درگاه: مقدار env را عوض و همان سرویس را restart کن
```

چرخش کلید بازار/مایکت و پرداخت باید با هماهنگی پنل فروشگاه/درگاه باشد.

## ۹. پاسخ به حادثه

1. **ثبت**: زمان، نشانه، سرویس‌های تحت تأثیر.
2. **مهار**: از دسترس خارج کردن مسیر یا سرویس (`$DC stop api` در نشت rاز).
3. **ابطال**: چرخش `JWT_SECRET`/کلید پرداخت/پیامک و بررسی `audit_logs`.
4. **بازیابی**: از پشتیبان سالم یا نسخهٔ قبلی.
5. **گزارش**: علت ریشه‌ای، کارهای پیشگیرانه و به‌روزرسانی این سند.

## ۱۰. دسترسی و مالکیت

- فقط تیم عملیات به سرور SSH دارد؛ کلیدها در vault.
- `METRICS_TOKEN` و کلیدهای درگاه در فایل `.env.production` با `chmod 600` هستند.
- لاگ‌ها را قبل از اشتراک با پشتیبانی برای PII/راز پاک‌سازی کن.
