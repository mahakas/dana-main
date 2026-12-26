# استقرار Production دانا روی سرور Debian

> هدف: اجرای کامل وب، API، کارگر، دیتابیس، Redis و پراکسی TLS با Docker Compose روی یک سرور Linux/Debian.
> فرضیات این سند: سرور x86_64 با **حداقل ۴ هسته، ۸ GB RAM، ۴۰ GB دیسک** (مدل‌های AI اختیاری حافظهٔ بیشتری می‌خواهند)، Debian 12، دامنه‌ای که رکورد DNS نوع A/AAAA آن به IP سرور اشاره می‌کند، و دسترسی root/sudo.

## ۱. پیش‌نیازها روی سرور

```bash
sudo apt-get update
sudo apt-get install -y ca-certificates curl
# Docker Engine + compose plugin طبق مستند رسمی Docker برای Debian
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker "$USER"   # سپس یک بار logout/login
docker --version && docker compose version
```

پورت‌های **80** و **443** باید از اینترنت باز باشند؛ پورت‌های 3000، 3001، 5432 و 6379 **نباید** باز شوند (compose آن‌ها را منتشر نمی‌کند).

## ۲. گرفتن کد و تنظیمات

```bash
mkdir -p /srv/dana && cd /srv/dana
# کد را از منبع خودت (git یا آرشیو) اینجا بگذار
cp .env.production.example .env.production
chmod 600 .env.production
nano .env.production
```

حداقل مقادیری که باید پر شوند:

| متغیر | توضیح |
|---|---|
| `DOMAIN` | مثلاً `dana.example.com` |
| `POSTGRES_PASSWORD` | رمز تصادفی قوی (`openssl rand -base64 32`) |
| `JWT_SECRET` | حداقل ۳۲ نویسه تصادفی؛ پیش‌فرض توسعه در production باعث توقف API می‌شود |
| `SMS_PROVIDER=kavenegar` + `KAVENEGAR_API_KEY` + `KAVENEGAR_SENDER` | بدون آن ورود واقعی ممکن نیست (درخواست OTP ۵۰۳ می‌شود) |
| `AI_PROVIDER=openai` + `AI_BASE_URL` + `AI_API_KEY` + مدل‌ها | بدون آن چت/کوییز واقعی نداریم |
| `PAYMENT_PROVIDER` + `ZARINPAL_MERCHANT_ID` یا `ZIBAL_MERCHANT` | پرداخت واقعی |
| `METRICS_TOKEN` | توکن خواندن متریک |

اختیاری: `S3_*` برای ذخیره‌سازی مرکزی، `SMTP_*` برای ایمیل رضایت والد، `STT_BASE_URL`/`TTS_BASE_URL` یا نصب محلی Whisper/Piper، کلیدهای بازار/مایکت.

## ۳. ساخت و بالا آوردن

```bash
cd /srv/dana
docker compose --env-file .env.production -f docker-compose.prod.yml build
docker compose --env-file .env.production -f docker-compose.prod.yml up -d postgres redis
docker compose --env-file .env.production -f docker-compose.prod.yml up -d api worker web caddy
```

اجرای مایگریشن‌ها (دیتابیس در production پورت عمومی ندارد؛ دستور داخل کانتینر postgres اجرا می‌شود):

```bash
export DATABASE_URL="postgres://dana:<POSTGRES_PASSWORD>@postgres:5432/dana"
docker compose --env-file .env.production -f docker-compose.prod.yml exec -T postgres \
  sh -c 'exec psql "$DATABASE_URL"' < /dev/null   # فقط تست اتصال
bash scripts/migrate.sh
```

`scripts/migrate.sh` اگر `psql` روی میزبان نباشد، خودش از سرویس `postgres` در compose استفاده می‌کند؛ هر مایگریشن را یک بار اجرا و در `schema_migrations` ثبت می‌کند. برای دیتابیس تازه همهٔ ۱۷ مایگریشن اجرا می‌شوند. **seed را در production اجرا نکن** (حساب‌های نمونه می‌سازد).

## ۴. بررسی سلامت

```bash
docker compose --env-file .env.production -f docker-compose.prod.yml ps
curl -fsS https://$DOMAIN/offline -o /dev/null && echo web-ok
curl -fsS https://$DOMAIN/v1/health && echo api-ok
curl -fsS https://$DOMAIN/v1/meta/locales
docker compose --env-file .env.production -f docker-compose.prod.yml logs --tail=100 api
```

انتظار: `web-ok`، پاسخ `{"status":"ok","db":"ok"}` از API و صفحهٔ ورود در مرورگر با HTTPS معتبر (Caddy گواهی Let's Encrypt را خودکار می‌گیرد).

## ۵. به‌روزرسانی نسخه

```bash
cd /srv/dana
# کد جدید را جایگزین کن
docker compose --env-file .env.production -f docker-compose.prod.yml build
bash scripts/migrate.sh
docker compose --env-file .env.production -f docker-compose.prod.yml up -d
```

مایگریشن‌ها فقط به جلو اعمال می‌شوند. برای بازگشت کد از نسخهٔ قبلی استفاده کن؛ برای اسکیما، مایگریشن برگشتی بنویس یا از پشتیبان بازگردانی کن ([`docs/ops/backup-restore.md`](docs/ops/backup-restore.md)).

## ۶. Rollback

1. کد نسخهٔ قبلی را برگردان و image قبلی را (با tag مشخص) بالا بیاور.
2. اگر اسکیما تغییر کرده: `scripts/restore.sh` از آخرین پشتیبان رمزگذاری‌شده (داده‌های بعد از پشتیبان از دست می‌روند) یا مایگریشن برگشتی دستی.
3. `curl https://$DOMAIN/v1/health` و تست ورود/چت را دوباره انجام بده.

## ۷. اجرای پایدار و راه‌اندازی خودکار

Compose با `restart: unless-stopped` بعد از ری‌استارت سرور سرویس‌ها را برمی‌گرداند، به شرط آنکه Docker در boot فعال باشد (`sudo systemctl enable docker`). اگر می‌خواهی کل stack با یک unit بالا بیاید:

```ini
# /etc/systemd/system/dana.service
[Unit]
Description=Dana production stack
Requires=docker.service
After=docker.service

[Service]
Type=oneshot
RemainAfterExit=yes
WorkingDirectory=/srv/dana
ExecStart=/usr/bin/docker compose --env-file .env.production -f docker-compose.prod.yml up -d
ExecStop=/usr/bin/docker compose --env-file .env.production -f docker-compose.prod.yml down

[Install]
WantedBy=multi-user.target
```

```bash
sudo systemctl daemon-reload && sudo systemctl enable --now dana.service
```

## ۸. سرویس‌های اختیاری سنگین (AI محلی، STT/TTS)

این‌ها در `docker-compose.prod.yml` نیستند تا سرور کوچک را از پا نیندازند:

- **embedding/rerank محلی**: سرویس‌های `embed` و `rerank` توسعه را جداگانه اجرا کن و `EMBEDDING_BASE_URL`/`RERANK_BASE_URL` را تنظیم کن.
- **Whisper محلی**: داخل image API، `python3 -m venv /opt/whisper && /opt/whisper/bin/pip install faster-whisper` (persistent volume لازم است) و `WHISPER_PYTHON=/opt/whisper/bin/python`.
- **Piper TTS**: باینری و صداهای فارسی را نصب و `PIPER_BIN`/`PIPER_VOICE_A/B` را تنظیم کن.
- یا از سرویس‌های HTTP سازگار با OpenAI استفاده کن: `STT_BASE_URL` و `TTS_BASE_URL`.

بدون این‌ها، هستهٔ محصول کار می‌کند ولی امتحان شفاهی/پادکست/روتویسی با پیام خطای خوانا شکست می‌خورد.

## ۹. نکته‌های امنیتی استقرار

- `.env.production` را با `chmod 600` نگه دار و در مخزن نگذار (در `.gitignore` است).
- `TRUST_PROXY=true` فقط چون API از بیرون در دسترس نیست و تنها Caddy به آن می‌رسد مجاز است؛ اگر API را عمومی کردی، مقدار را به IP/CIDR پراکسی برگردان.
- پشتیبان روزانهٔ `pgdata` و `uploads` را از این سرور بیرون ببر ([`RUNBOOK.md`](RUNBOOK.md)).
- بعد از هر تغییر `.env` سرویس‌های api/worker/web را دوباره بالا بیاور.
