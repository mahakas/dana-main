# راهنمای یکپارچه‌سازی MVP

> سرپرست: این سند ترتیب ادغام خروجی چهار ورک‌استریم و دروازه‌های پذیرش را قطعی می‌کند. هر خروجی قبل از «سبز» شدن باید از این دروازه‌ها بگذرد.

## ۱. قرارداد مشترک

| قرارداد | منبع حقیقت | مصرف‌کننده |
|---|---|---|
| تایپ‌ها و اسکیمای پایه | `packages/shared/src/index.ts` | API و وب |
| قرارداد AI | `packages/ai/src/index.ts` (امضاهای ثابت در بریف) | API |
| API | `specs/openapi.yaml` | وب و موبایل |
| پول | `bigint` ریال؛ نمایش با `formatToman` | همه |
| زبان | فارسی RTL؛ متن‌ها در `lib/i18n.ts` وب | وب |

## ۲. ترتیب ادغام

1. **داده**: مایگریشن‌ها و seed. دروازه: هر سه فایل روی Postgres 16 بدون خطا اجرا و seed تکرارپذیر.
2. **AI**: پکیج مستقل. دروازه: `pnpm --filter @dana/ai typecheck test` سبز.
3. **بک‌اند**: وابسته به shared و ai. دروازه: typecheck + تست + بالا آمدن روی `:3001` با DB.
4. **وب**: وابسته به API. دروازه: typecheck + build + اتصال به API.
5. **موبایل**: مصرف PWA. دروازه: manifest و assetlinks مستند.

## ۳. پورت‌ها و محیط

| سرویس | پورت | متغیر |
|---|---|---|
| API | 3001 | `PORT` |
| وب | 3000 | `WEB_ORIGIN` در API |
| Postgres | 5432 | `DATABASE_URL` |
| Redis | 6379 | `REDIS_URL` |

`.env` از `.env.example` ساخته می‌شود؛ هیچ مقدار واقعی در مخزن نیست.

## ۴. دروازه‌های پذیرش MVP

### داده
- [ ] `docker compose up -d postgres` و healthy.
- [ ] `0001`، `0002`، `0003` و seed بدون خطا.
- [ ] وجود جدول‌های: users, otp_codes, materials, chat_threads, chat_messages, quizzes, plans, orders, payments, refunds, admin_members, feature_flags, audit_logs, user_consents.

### AI
- [ ] خروجی: `createProviders`, `buildTutorMessages`, `chunkText`, `cosineSimilarity`, `topK`, `parseQuizJson`.
- [ ] تست stream mock، RAG و پارس کوییز سبز.

### API
- [ ] `GET /v1/health` پاسخ ۲۰۰.
- [ ] OTP → JWT → `GET /v1/me`.
- [ ] `POST /v1/chat/threads/:id/messages` با SSE.
- [ ] پرداخت mock: initiate → callback → verify؛ verify دوم همان نتیجه (idempotent).
- [ ] `GET /v1/admin/users` بدون توکن ادمین ۴۰۱/۴۰۳.
- [ ] `pnpm --filter @dana/api test` سبز.

### وب
- [ ] `pnpm --filter @dana/web build` سبز.
- [ ] صفحه‌های `/`، `/login`، `/a/chat`، `/a/materials`، `/a/quiz`، `/a/billing`، `/admin` با RTL فارسی.
- [ ] نصب PWA: manifest معتبر و آیکون.
- [ ] خطای API به پیام فارسی تبدیل می‌شود.

### موبایل
- [ ] `twa-manifest.json` معتبر.
- [ ] راهنمای assetlinks و امضا کامل.
- [ ] چک‌لیست iOS PWA در سند وب.

## ۵. قواعد حل تعارض

- اگر API و وب بر سر شکل پاسخ اختلاف داشتند: `specs/openapi.yaml` داور است؛ خروجی API اصلاح می‌شود، نه spec (مگر تصمیم صریح سرپرست).
- اگر AI و API بر سر امضا اختلاف داشتند: امضای ثابت بریف داور است.
- فایل ریشه فقط توسط سرپرست تغییر می‌کند.
- هیچ ورک‌استریمی کد دیگری را پاک یا بازنویسی نمی‌کند؛ فقط گزارش می‌دهد.

## ۶. گزارش تحویل نهایی

حداقل شامل: شاخه‌ی کارها، دستورهای اجرا، آنچه با شاهد تست شده، آنچه تست نشده، و ریسک‌های باقی‌مانده. عدد یا ادعای بدون شاهد ممنوع.
