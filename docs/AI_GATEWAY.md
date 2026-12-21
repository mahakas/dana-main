# دروازهٔ هوش مصنوعی دانا (LiteLLM)

> یک نشانی واحد سازگار با OpenAI برای همهٔ سرویس‌های AI پروژه: چت، بردار،
> گفتار به متن و متن به گفتار. به‌جای اینکه هر بخش کد مستقیم به یک provider
> وصل شود، همه از دروازه عبور می‌کنند.

## چرا دروازه؟

- **یک کلید برای همهٔ مدل‌ها:** provider را در کانفیگ عوض می‌کنید، نه در کد.
- **کلیدهای مجازی:** برای هر دانشجو یا سرویس یک کلید با سقف بودجه، نرخ درخواست و فهرست مدل مجاز.
- **گزارش مصرف:** هر درخواست در دیتابیس `litellm` ثبت می‌شود (توکن، هزینه، مدل، کلید).
- **پایداری:** اگر یک provider خطا داد، مدل جایگزین امتحان می‌شود.
- **کش:** پاسخ تکراری از Redis پروژه برمی‌گردد و هزینه دوباره نمی‌شود.
- **بدون کلید هم کار می‌کند:** مدل `dana-mock` برای آموزش و تست آفلاین است.

## معماری

```mermaid
flowchart LR
  App[API دانا] --> GW[LiteLLM :4000]
  Web[وب دانا] --> App
  GW -->|dana-tutor| O[OpenAI]
  GW -->|dana-tutor-claude| A[Anthropic]
  GW -->|dana-tutor-gemini| G[Gemini]
  GW -->|dana-tutor-local| L[Ollama محلی]
  GW -->|dana-embed / whisper / tts| O
  GW --> R[(Redis کش)]
  GW --> P[(Postgres: litellm)]
```

## راه‌اندازی

```bash
# ۱) دیتابیس جدا برای کلیدهای مجازی و گزارش مصرف (یک بار)
docker compose up -d postgres
docker compose exec postgres psql -U dana -d dana -c "CREATE DATABASE litellm"

# ۲) کانفیگ برای خودتان: کلید دروازه و کلید providerها را در .env بگذارید
#    LITELLM_MASTER_KEY، LITELLM_UI_PASSWORD و مثلاً OPENAI_API_KEY

# ۳) بالا آوردن دروازه (مهاجرت جدول‌ها خودکار انجام می‌شود)
docker compose up -d litellm
docker compose logs -f litellm
```

- دروازه: `http://localhost:4000`
- پنل مدیریت (UI): `http://localhost:4000/ui` با `LITELLM_UI_USERNAME` و `LITELLM_UI_PASSWORD`
- سلامت: `curl http://localhost:4000/health/readiness`
- فقط روی `127.0.0.1` گوش می‌دهد (مثل RustFS)؛ از بیرون ماشین در دسترس نیست.

## مدل‌ها

همه در [`infra/litellm/config.yaml`](../infra/litellm/config.yaml) تعریف شده‌اند:

| نام در دروازه | کاربرد | provider |
|---|---|---|
| `dana-mock` | تست آفلاین بدون کلید | پاسخ ساختگی |
| `dana-tutor` | چت پیش‌فرض | OpenAI `gpt-4o-mini` |
| `dana-tutor-claude` | چت جایگزین | Anthropic Claude Haiku |
| `dana-tutor-gemini` | چت جایگزین | Gemini Flash |
| `dana-tutor-openrouter` | چت چندمدلی | OpenRouter |
| `dana-tutor-deepseek` | چت ارزان | DeepSeek |
| `dana-tutor-local` | چت محلی و رایگان | Ollama `llama3.2` |
| `dana-embed` | بردار | OpenAI embedding |
| `dana-whisper` | گفتار به متن | OpenAI Whisper |
| `dana-tts` | متن به گفتار | OpenAI TTS |

هر provider فقط وقتی کلیدش در `.env` باشد جواب می‌دهد؛ نبود کلید بقیه را نمی‌شکند.

## اتصال پروژه

برای اینکه خود API دانا از دروازه عبور کند:

```dotenv
AI_PROVIDER=openai
AI_BASE_URL=http://localhost:4000/v1
AI_API_KEY=<همان LITELLM_MASTER_KEY>
AI_CHAT_MODEL=dana-mock   # یا dana-tutor وقتی کلید provider هست
```

- **بردار:** `EMBEDDING_BASE_URL=http://localhost:4000/v1` و `EMBEDDING_MODEL=dana-embed` (به‌جای TEI محلی).
- **گفتار به متن:** `STT_BASE_URL=http://localhost:4000/v1` و `STT_MODEL=dana-whisper`.
- **متن به گفتار:** `TTS_BASE_URL=http://localhost:4000/v1` و `TTS_MODEL=dana-tts`.

پس از تغییر `.env` سرویس API را ری‌استارت کنید.

## تست سریع

```bash
set -a && . ./.env && set +a

# فهرست مدل‌ها
curl -s -H "authorization: Bearer $LITELLM_MASTER_KEY" http://localhost:4000/v1/models

# چت (بدون کلید provider، با dana-mock)
curl -s -X POST http://localhost:4000/v1/chat/completions \
  -H "authorization: Bearer $LITELLM_MASTER_KEY" \
  -H 'content-type: application/json' \
  -d '{"model":"dana-mock","messages":[{"role":"user","content":"سلام"}]}'
```

## OCR از طریق دروازه (اختیاری)

خواندن متن PDF اسکن‌شده و تصویرها پیش‌فرض با tesseract محلی انجام می‌شود. اگر یک مدل بینایی دارید، می‌توانید آن را در همین دروازه ثبت کنید و در `.env` بگذارید:

```dotenv
OCR_BASE_URL=http://localhost:4000/v1
OCR_API_KEY=<کلید مجازی یا کلید اصلی دروازه>
OCR_MODEL=<نام مدل بینایی، مثل dana-agnes-flash>
```

مسیر `chat/completions` سازگار با OpenAI استفاده می‌شود و تصویر صفحه به‌صورت base64 فرستاده می‌شود. اگر سرویس OCR خطا بدهد، سیستم خودکار به OCR محلی برمی‌گردد. صفحه‌های PDF اسکن‌شده در دسته‌های ۱۰تایی رندر و پردازش می‌شوند و سقف ایمنی‌شان در تنظیمات ادمین (`مaterials_scanned_pdf_max_pages`، پیش‌فرض ۳۰۰) قابل تغییر است.

## کلید مجازی و بودجه

به‌جای دادن کلید اصلی به اپ یا دانشجو، کلید محدود بسازید:

```bash
curl -s -X POST http://localhost:4000/key/generate \
  -H "authorization: Bearer $LITELLM_MASTER_KEY" \
  -H 'content-type: application/json' \
  -d '{"models":["dana-mock"],"max_budget":2,"budget_duration":"30d","rpm_limit":10,"key_alias":"student-demo"}'
```

- `max_budget` سقف هزینه (دلار) و `budget_duration` دورهٔ آن است.
- کلید را همان‌جا بردارید و ذخیره کنید؛ بعداً فقط اطلاعاتش دیده می‌شود.
- وضعیت: `GET /key/info?key=...`، غیرفعال‌کردن: `POST /key/block`، حذف: `POST /key/delete`.
- کلید مجازی فقط به مدل‌های فهرست `models` دسترسی دارد.

## مصرف و هزینه به تومان

برای اینکه مصرف هر پنل/سرویس جدا شمرده شود، برای هر کدام یک کلید مجازی با `key_alias` بسازید (مثل `panel-1`). گزارش تومانی:

```bash
./scripts/ai-usage.sh
```

نرخ از `TOMAN_PER_1K_TOKENS` در `.env` می‌آید (پیش‌فرض ۷۰۰ تومان برای هر هزار توکن). این گزارش از توکن‌های واقعی ثبت‌شده حساب می‌کند، پس برای مدل سفارشی هم که قیمت دلاری‌اش در LiteLLM تعریف نشده دقیق است. ستون هزینه در پنل وب LiteLLM به دلار است و تا وقتی قیمت دلاری مدل تعریف نشود صفر می‌ماند.


## افزودن مدل تازه

دو راه:

1. **از فایل:** مدل را در `infra/litellm/config.yaml` اضافه کنید و `docker compose restart litellm`.
2. **از پنل خود پروژه:** در `/admin?tab=ai` بخش «پرووایدرها و مدل‌ها» نام مستعار، نوع پرووایدر، نام مدل بالادست، آدرس سرویس و کلید API را وارد کنید؛ بدون ری‌استارت اعمال می‌شود.
3. **از پنل دروازه:** در `/ui` بخش Models (چون `store_model_in_db: true` است) مدل را بسازید.

سپس در `.env` پروژه `AI_CHAT_MODEL` را به همان نام تغییر دهید.

## مدیریت از پنل ادمین خود پروژه

تب **«هوش مصنوعی»** در `/admin?tab=ai` همهٔ کارهای روزمره را داخل پنل خودتان می‌دهد:

- **وضعیت دروازه** و فهرست مدل‌های ثبت‌شده.
- **ساخت کلید** برای هر پنل/سرویس با مدل‌های مجاز، سقف بودجه (دلار)، سقف درخواست و توکن در دقیقه. کلید مخفی فقط یک بار نشان داده می‌شود.
- **مسدود کردن، رفع مسدودی و حذف کلید** با دلیل اجباری؛ همه در گزارش ممیزی ثبت می‌شوند.
- **گزارش مصرف به تومان** به تفکیک کلید و مدل با نرخ `TOMAN_PER_1K_TOKENS`.
- **مدیریت پرووایدرها و مدل‌ها:** افزودن مدل با نام مستعار، نوع پرووایدر (OpenAI، سازگار با OpenAI، Anthropic، Gemini، DeepSeek، OpenRouter، Ollama)، نام مدل بالادست، آدرس سرویس و کلید API؛ ویرایش و حذف مدل‌هایی که از پنل ساخته شده‌اند. مدل‌های `config.yaml` فقط خواندنی‌اند. کلید API نه برمی‌گردد و نه در audit ثبت می‌شود.
- **قیمت هر میلیون توکن** (ورودی/خروجی) برای هر مدل ثبت می‌شود تا هزینهٔ دلاری LiteLLM هم دقیق باشد.
- **تست اتصال** هر مدل با یک درخواست کوچک سلامت، با نمایش خطای کوتاه و پاک‌شدهٔ provider.

مسیرهای API پشت آن:

| متد | مسیر | کار |
|---|---|---|
| GET | `/v1/admin/ai/status` | وضعیت، مدل‌ها و تعداد کلیدها |
| GET | `/v1/admin/ai/keys` | فهرست کلیدها |
| POST | `/v1/admin/ai/keys` | ساخت کلید (کلید مخفی در پاسخ، یک‌بار) |
| POST | `/v1/admin/ai/keys/:id/block` | مسدود کردن |
| POST | `/v1/admin/ai/keys/:id/unblock` | رفع مسدودی |
| POST | `/v1/admin/ai/keys/:id/delete` | حذف دائمی |
| GET | `/v1/admin/ai/usage?days=30` | مصرف تومانی |
| GET | `/v1/admin/ai/models` | فهرست مدل‌ها (بدون کلید) |
| POST | `/v1/admin/ai/models` | افزودن مدل/پرووایدر |
| POST | `/v1/admin/ai/models/:id/update` | ویرایش مدل ساخته‌شده در پنل |
| POST | `/v1/admin/ai/models/:id/delete` | حذف مدل ساخته‌شده در پنل |
| GET | `/v1/admin/ai/models/:id/health` | تست اتصال مدل |

مجوزها: `ai.read` و `ai.write`. owner و admin هر دو را دارند و analyst فقط می‌خواند. کلید اصلی دروازه هرگز به مرورگر فرستاده نمی‌شود؛ همهٔ تماس‌ها از سرور انجام می‌شوند.

## امنیت

- `LITELLM_MASTER_KEY` و کلید providerها راز هستند؛ `.env` را کامیت نکنید.
- دروازه فقط روی localhost است؛ آن را بدون احراز هویت عمومی نکنید.
- برای هر مصرف‌کننده کلید مجازی بسازید، نه کلید اصلی.
- `LITELLM_UI_PASSWORD` پیش‌فرض را حتماً عوض کنید.

## عیب‌یابی

| نشانه | علت رایج | راه حل |
|---|---|---|
| `401` از دروازه | کلید غلط یا دروازه‌ای که کلیدش عوض شده | `AI_API_KEY` و `LITELLM_MASTER_KEY` یکی باشند |
| `Can't reach database server at localhost:5432` | آدرس دیتابیس از میزبان به کانتینر داده شده | آدرس داخل کانتینر باید `postgres:5432` باشد |
| `401` از provider | کلید آن provider در `.env` خالی است | کلید را بگذارید و `docker compose up -d litellm` را تکرار کنید |
| پاسخ `dana-mock` تکراری است | مدل ساختگی است | `AI_CHAT_MODEL=dana-tutor` بگذارید |
| Ollama وصل نمی‌شود | `localhost` از داخل کانتینر اشتباه است | `OLLAMA_BASE_URL=http://host.docker.internal:11434` |

## چه چیزی در این پروژه سنجیده شد

- بالا آمدن، مهاجرت دیتابیس و لود ۱۰ مدل.
- `401` بدون کلید و پاسخ با کلید اصلی.
- ساخت کلید مجازی با بودجه و محدودیت مدل، چت با آن و خواندن مصرف.
- چت استریمی و غیراستریمی با `dana-mock`.
- عبور کد واقعی `@dana/ai` و مسیر چت API دانا از دروازه.

مدل‌های واقعی provider تا وقتی کلیدشان گذاشته نشود سنجیده نشده‌اند.
