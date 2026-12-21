# راهنمای یکپارچه‌سازی پروژه

> این سند قراردادهای مشترک و دروازه‌های ادغام را نگه می‌دارد. جزئیات هر فاز در
> `docs/changelog/` و وضعیت جاری مسیرها در `docs/ROUTE_INVENTORY.md` است.

## ۱. قرارداد مشترک

| قرارداد | منبع حقیقت | مصرف‌کننده |
|---|---|---|
| تایپ‌ها و اسکیمای پایه | `packages/shared/src/index.ts` | API و وب |
| قرارداد AI | `packages/ai/src/index.ts` (شامل محافظ‌ها در `guard.ts`) | API |
| API | `specs/openapi.yaml` (پوشش ۲۱۴ مسیر API) | وب، موبایل و تست |
| دیتابیس | `db/migrations/NNNN_*.sql` + `scripts/migrate.sh` (فقط فایل جدید) | API، worker و seed |
| پول | `bigint` ریال؛ نمایش با `formatToman` | همه |
| زبان | فارسی RTL پیش‌فرض و انگلیسی؛ متن‌ها در `apps/web/lib/messages/{fa,en}.ts` | وب |
| تنظیم‌های زمان‌اجرا | `RUNTIME_SETTINGS` در `apps/api/src/lib/settings.ts` + تب تنظیمات ادمین | API و پنل ادمین |

## ۲. ترتیب ادغام و دروازه‌ها

1. **داده**: مایگریشن جدید با شمارهٔ بعدی + seed تکرارپذیر. دروازه:
   `bash scripts/migrate.sh` روی Postgres 16 بدون خطا؛ `db/seed.sql` دوباره‌اجرا
   شدنی.
2. **AI**: پکیج مستقل. دروازه: `pnpm --filter @dana/ai typecheck test` سبز
   (۸۳ تست).
3. **بک‌اند**: وابسته به shared و ai. دروازه: `pnpm --filter @dana/api typecheck test`
   سبز (۴۰۰ pass + ۱ skip در نبود DB تست) و بالا آمدن API روی `:3001` با
   `GET /v1/health` → `{"status":"ok","db":"ok"}`. worker با
   `pnpm --filter @dana/api worker` (یا `worker:dev`).
4. **وب**: وابسته به API. دروازه: `pnpm --filter @dana/web typecheck test` سبز
   (۴۷ تست) و `pnpm --filter @dana/web build` سبز؛ اتصال زنده از طریق پروکسی
   هم‌خاستگاه به API.
5. **قرارداد API**: `npx @redocly/cli lint specs/openapi.yaml` معتبر باشد.
6. **موبایل**: مصرف PWA/TWA. دروازه: manifest، assetlinks و مستندات نصب.

همهٔ این‌ها با `pnpm -r typecheck` و `pnpm test` در ریشه هم قابل اجراست.

## ۳. سرویس‌ها، پورت‌ها و متغیرها

| سرویس | پورت | متغیر / توضیح |
|---|---|---|
| API | 3001 | `PORT`؛ در dev با `pnpm dev` یا `pnpm --filter @dana/api dev` |
| وب | 3000 | `WEB_ORIGIN` در API؛ در dev با `pnpm --filter @dana/web dev` |
| Postgres | 5432 | `DATABASE_URL` |
| Redis | 6379 | `REDIS_URL` (صف BullMQ و محدودیت نرخ مشترک؛ در نبودش fallback محلی) |
| دروازهٔ LiteLLM | 4000 (فقط `127.0.0.1`) | `LITELLM_MASTER_KEY`، `LITELLM_DATABASE_URL`، `LITELLM_BASE_URL`؛ راهنما: `docs/AI_GATEWAY.md` |
| RustFS/S3 | 9000 (فقط `127.0.0.1`) | `S3_*` |
| embedding / rerank محلی | 8081 / 8082 (فقط `127.0.0.1`) | سرویس‌های اختیاری docker compose |
| Prometheus metrics | `/metrics` روی API | در production فقط با `METRICS_TOKEN` |

`.env` از `.env.example` ساخته می‌شود؛ هیچ مقدار واقعی در مخزن نیست. متغیرهای
محلی رونویسی: `WHISPER_PYTHON` (venv دارای `faster-whisper`)، `WHISPER_MODEL`
(`small` برای سرور کم‌رم، `large-v3` برای production) و FFmpeg/ffprobe در PATH.

## ۴. دروازه‌های پذیرش

### داده
- [ ] `docker compose up -d postgres redis` و healthy.
- [ ] `bash scripts/migrate.sh` همهٔ مایگریشن‌ها از `0001` تا آخرین شماره بدون خطا.
- [ ] `db/seed.sql` قابل اجرای دوباره.
- [ ] جدول‌های کلیدی موجود: users، otp_codes، materials، material_chunks،
  chat_threads، chat_messages، quizzes، flashcards، flashcard_reviews، plans،
  orders، payments، refunds، parental_controls، notifications، support_requests،
  admin_members، feature_flags، audit_logs، user_consents.

### AI
- [ ] `createProviders`, `buildTutorMessages`, `chunkText`, `cosineSimilarity`,
  `topK`, `parseQuizJson` و محافظ‌ها (`guardUserInput`/`sanitizeModelOutput`).
- [ ] تست‌های stream mock، RAG، کوییز و محافظ‌ها سبز.

### API
- [ ] `GET /v1/health` پاسخ ۲۰۰.
- [ ] OTP → JWT → `GET /v1/me`.
- [ ] `POST /v1/chat/threads/:id/messages` با SSE؛ `POST /v1/chat/transcribe` با
  فایل صوتی و `GET /v1/meta/chat`.
- [ ] پرداخت mock: initiate → callback → verify؛ verify دوم همان نتیجه (idempotent).
- [ ] `GET /v1/admin/users` بدون توکن ادمین ۴۰۱/۴۰۳؛ نوشتن ادمین بدون
  `X-Admin-Reason` (حداقل ۵ نویسه) رد و با آن در `audit_logs` ثبت می‌شود.
- [ ] `pnpm --filter @dana/api test` سبز.

### وب
- [ ] `pnpm --filter @dana/web build` سبز.
- [ ] صفحه‌های `/`، `/login`، `/a/chat`، `/a/materials`، `/a/quiz`، `/a/parent`،
  `/a/support`، `/a/billing`، `/admin`، `/admin/content` با RTL فارسی.
- [ ] نصب PWA: manifest معتبر و آیکون.
- [ ] خطای API به پیام فارسی تبدیل می‌شود.

### موبایل
- [ ] `twa-manifest.json` معتبر.
- [ ] راهنمای assetlinks و امضا کامل.
- [ ] چک‌لیست iOS PWA در سند وب.

## ۵. قواعد حل تعارض

- اگر API و وب بر سر شکل پاسخ اختلاف داشتند: `specs/openapi.yaml` داور است؛
  خروجی API اصلاح می‌شود، نه spec (مگر تصمیم صریح سرپرست).
- اگر AI و API بر سر امضا اختلاف داشتند: امضای ثابت بریف داور است.
- فایل ریشه فقط توسط سرپرست تغییر می‌کند.
- هیچ ورک‌استریمی کد دیگری را پاک یا بازنویسی نمی‌کند؛ فقط گزارش می‌دهد.

## ۶. گزارش تحویل نهایی

حداقل شامل: شاخهٔ کارها، دستورهای اجرا، آنچه با شاهد تست شده، آنچه تست نشده، و
ریسک‌های باقی‌مانده. عدد یا ادعای بدون شاهد ممنوع.
