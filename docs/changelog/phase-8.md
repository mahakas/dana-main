# فاز ۸ - موبایل: PWA، TWA، iOS و خرید درون‌برنامه‌ای

مرجع: `Astra_REA/docs/13-roadmap.md` فاز ۸ («PWA کامل با آیکون/اسپلش و نصب؛
TWA اندروید با assetlinks و Checklist انتشار بازار/مایکت؛ راهنمای iOS؛ خرید
درون‌برنامه‌ای بازار/مایکت با تأیید سروری و اتصال به اشتراک»؛ دروازه: «نصب PWA
روی اندروید/iOS؛ خرید آزمایشی بازار با تأیید سرور و فعال‌شدن اشتراک»)، سند ۰۶
(موبایل و انتشار) و سند ۰۹ §۹ (پرداخت درون‌برنامه‌ای). تصمیم‌ها بر پایهٔ
مستندات رسمی روز انجام شد (فهرست منابع در پایان).

## تصمیم‌ها (تحقیق پیش از کد)

- **PWA با Next.js App Router**: طبق راهنمای PWA خود Next.js، manifest با
  `app/manifest.ts` (داینامیک و locale-aware) ساخته شد و service worker
  دست‌نویس `public/sw.js` است؛ افزونهٔ قدیمی `next-pwa` (که دیگر نگه‌داری
  نمی‌شود) اضافه نشد. آیکون‌ها PNG ‏۱۹۲ و ۵۱۲ (به‌علاوه maskable ۵۱۲ و
  apple-touch-icon ۱۸۰) هستند چون Chrome برای نصب‌پذیری حداقل ۱۹۲ و ۵۱۲
  می‌خواهد (MDN app icons / Next.js PWA guide).
  - استراتژی SW: صفحه‌ها network-first با fallback به `/offline`، دارایی‌های
    ثابت/آیکون‌ها cache-first، و درخواست‌های `/v1`، `/api`، `/admin` و
    `/.well-known` هرگز کش نمی‌شوند (دادهٔ کاربر نباید کش شود).
  - صفحه‌های `/install` و `/offline`، کامپوننت‌های `ServiceWorkerRegister`،
    `InstallPromptCard` (رویداد `beforeinstallprompt` با `usePwaInstall`) و
    `InstallGuide` (راهنمای نصب iOS Safari).
- **TWA با Bubblewrap**: `assetlinks.json` باید روی همان مبدأ دامنه با
  `relation: ["delegate_permission/common.handle_all_urls"]`،
  `package_name: ir.dana.app` و اثرانگشت SHA-256 گواهی امضا باشد
  (developer.android.com TWA guide؛ اگر فایل نبود Chrome به Custom Tab برمی‌گردد).
  - اثرانگشت‌ها راز نیستند ولی باید بدون دیپلوی قابل مدیریت باشند: تنظیم متنی
    ادمین `android_assetlinks_fingerprints` (چند خط/ویرگول) با اعتبارسنجی
    دقیق `^([0-9A-F]{2}:){31}[0-9A-F]{2}$` در سرور؛ نام پکیج از env
    `ANDROID_PACKAGE_NAME`. مسیر عمومی `GET /v1/meta/assetlinks` و route وب
    `app/api/assetlinks/route.ts` با rewrite از
    `/.well-known/assetlinks.json`. در نبود اثرانگشت معتبر، آرایهٔ `[]`
    برمی‌گردد (نه خطا).
  - `apps/mobile/android/` (README و `twa-manifest.json` با shortcut آرشیو
    امتحانات) به‌روز شد؛ هاست `app.dana.example` صریحاً placeholder است.
- **خرید بازار (Poolakey)**: مدل `PurchaseInfo` (`orderId`، `purchaseToken`،
  `productId`، `packageName`، `purchaseState`، `purchaseTime`،
  `developerPayload`، `originalJson`، `dataSignature`). تأیید **سمت سرور**
  پیش از هر تغییر مالی: بررسی امضای RSA روی `originalJson` با کلید عمومی
  `BAZAAR_RSA_PUBLIC_KEY` (PEM یا base64 DER/SPKI؛ SHA-1 یا SHA-256 هر دو
  پشتیبانی می‌شوند)، بررسی `purchaseState==0`، `packageName`، `productId` و
  تطبیق `developerPayload` با شناسهٔ کاربر واردشده (تنظیم
  `iap_require_developer_payload`، پیش‌فرض true).
- **خرید مایکت**: مسیر رسمی سروربه‌سرور
  `POST {MYKET_API_BASE}/api/partners/applications/{MYKET_PACKAGE_NAME}/purchases/products/{sku}/verify`
  با هدر `X-Access-Token: MYKET_ACCESS_TOKEN` و بدنهٔ `{"tokenId": purchaseToken}`
  و بررسی `purchaseState: 0`؛ در نبود توکن/خطای سرور مایکت، fallback بررسی
  امضای RSA فاکتور خام با `MYKET_RSA_PUBLIC_KEY` فعال است.
- **ضدتکرار و مالکیت خرید**: `purchaseToken` در `payments.idempotency_key` به
  شکل `iap:<market>:<token>` یکتاست. تکرار همان کاربر همان نتیجه را با
  `alreadyProcessed=true` برمی‌گرداند و توکن متعلق به کاربر دیگر 409 می‌گیرد.
  مبلغ از `plans.price_rial` در دیتابیس خوانده می‌شود نه از کلاینت؛ سفارش و
  پرداخت `verified` و `fulfillOrder(tx, order, market)` در یک تراکنش ثبت
  می‌شوند. سقف ۲۰ تلاش در دقیقه برای هر کاربر روی `POST /v1/iap/verify`.
- **کنترل کامل ادمین**: تنظیم‌های `iap_enabled` (پیش‌فرض خاموش) و
  `iap_product_map` (JSON نگاشت محصولات بازار/مایکت به پلن؛ پیش‌فرض
  `dana_plus_monthly→plus` و `dana_pro_monthly→pro`). مسیر عمومی
  `GET /v1/iap/products` فقط وقتی `iap_enabled` روشن است نگاشت را برمی‌گرداند
  و هیچ رازی ندارد. مقادیر حساس (کلید عمومی، توکن مایکت) فقط از env می‌آیند و
  هرگز در تنظیمات ادمین یا دیتابیس نیستند.

## ساخته شد

- **PWA**: `apps/web/app/manifest.ts` (id، start_url `/a/chat`، scope `/`،
  standalone، جهت rtl، آیکون‌ها و shortcutهای چت/مواد/آرشیو)،
  `public/sw.js` با نسخه‌بندی کش و پیام `SKIP_WAITING`،
  `components/pwa/{ServiceWorkerRegister,InstallPrompt}.tsx`،
  `app/install/page.tsx`، `app/offline/page.tsx`، آیکون‌های PNG در
  `public/icons/`، به‌روزرسانی `app/layout.tsx` (لینک manifest، متادیتای
  آیکون/اپل) و `app/page.tsx` (لینک و کارت نصب). پیام‌های fa/en (`install` و
  `nav.examArchive`) اضافه شدند.
- **TWA/Asset Links**: `apps/api/src/modules/meta.ts` مسیر
  `GET /v1/meta/assetlinks` + `GET /v1/meta/exam-archive`؛
  `apps/web/app/api/assetlinks/route.ts`؛ rewrite در `next.config.ts`؛ تنظیم
  متنی `android_assetlinks_fingerprints` در رجیستری تنظیمات (نوع `text` با
  `maxLength` در API و UI ادمین؛ باگ min/max ثابت ۲۵۶/۸۸۱۹۲ ورودی عددی تنظیمات
  هم اصلاح شد).
- **IAP**: `apps/api/src/lib/iap.ts` (تأیید امضا/فروشگاه، خطاهای
  `IapVerificationError`)، `apps/api/src/modules/iap.ts` (مسیرهای verify و
  products)، env‌های جدید در `env.ts` و `.env.example`، ثبت در `app.ts`.
- **تست‌ها**: `apps/api/src/test/phase8.test.ts` (۷ تست): امضای معتبر/دست‌کاری‌شده
  بازار، SHA-256، نبود کلید 503، سرور مایکت و رد state نامعتبر، پارس نگاشت
  محصولات، 503 وقتی خرید خاموش است، ایدمپوتنسی همان کاربر/کاربر دیگر و
  فیلتر اثرانگشت‌های assetlinks.
- **OpenAPI**: `/iap/verify`، `/iap/products`، `/meta/assetlinks`،
  `/meta/exam-archive` و نوع `text` برای `RuntimeSetting` اضافه شد.

## تست و بررسی زنده (فاز ۸)

- تایپ‌چک کل، تست‌های API (شامل ۷ تست فاز ۸)، build وب و اعتبارسنج
  OpenAPI سبز بودند (اعداد نهایی مشترک با فاز ۹ در `phase-9.md`).
- زنده از طریق Tailscale: `/` با هدر CSP، manifest با name/short_name/start_url
  and display و آیکون‌های ۱۹۲/۵۱۲/maskable و shortcut آرشیو، `/sw.js` با
  `Cache-Control: no-cache` و پارامتر install، `/offline`، `/install`، چهار
  آیکون PNG، assetlinks خالی در ابتدا، سپس با تنظیم ادمین اثرانگشت معتبر
  (و حذف ورودی نامعتبر) statement صحیح `ir.dana.app` تولید شد و پس از
  بازگردانی تنظیم دوباره `[]` شد؛ `/v1/iap/products` در حالت خاموش و روشن،
  verify بدون ورود 401، خاموش 503 `iap-disabled` و روشن بدون کلید فروشگاه 503
  `iap_not_configured` (چون کلید واقعی بازار روی سرور نیست). همهٔ تنظیم‌ها و
  داده‌های آزمایشی پاک شدند.

### اصلاح پس از تست با موبایل واقعی

- در پیش‌نمایش زندهٔ پشت دروازهٔ توکن، Chrome فایل `manifest.webmanifest` را
  بدون کوکی درخواست می‌کند و پروکسی موقت آن را ۴۰۳ می‌بست؛ در نتیجه اپ
  «نصب‌پذیر» تشخیص داده نمی‌شد و پیشنهاد نصب نمی‌آمد. مسیرهای عمومی PWA
  (`/manifest.webmanifest`، `/sw.js`، `/offline`، `/icons/*`،
  `/.well-known/assetlinks.json`، آیکون‌ها) در پروکسی موقت از دروازه مستثنا
  شدند و صفحه‌ها/API همچنان پشت توکن ماندند. بررسی با Chrome نشان داد
  `installabilityErrors` خالی و سرویس‌ورکر فعال است.
- رویداد `beforeinstallprompt` ممکن است پیش از hydration برسد؛ اکنون در
  اسکریپت سبک `head` گرفته و نگه داشته می‌شود و دکمهٔ کارت نصب روی اندروید
  «نصب اپ» را نشان می‌دهد (به `/install` راهنمایی می‌کند). این تغییر با
  شبیه‌سازی رویداد در Chrome و تست‌های وب بررسی شد.

## باقی‌مانده صادقانه (نیاز به اقدام بیرون از کد/سرور)

- **ساخت APK/AAB واقعی TWA**: Android SDK و Bubblewrap روی این سرور نصب نیستند
  و کی‌استور واقعی وجود ندارد؛ فایل‌های `apps/mobile/android/` آمادهٔ
  `bubblewrap init/build` هستند ولی APK ساخته و روی دستگاه واقعی تست نشده
  (نبود نوار آدرس و نصب از Play/بازار).
- **انتشار در بازار/مایکت و خرید واقعی**: حساب توسعه‌دهنده، امضای انتشار،
  کلید عمومی RSA بازار، توکن مایکت و SKUهای واقعی موجود نیستند؛ تست خرید
  واقعی/سندباکس انجام نشد. منطق تأیید با fixture و تست‌های امضای RSA/سرور
  مایکت پوشش داده شده و مسیرهای زنده تا مرز پیکربندی (503) آزمایش شدند.
- **iPhone Safari**: نصب PWA روی iOS نیازمند دستگاه/شبیه‌ساز مک است و اینجا
  انجام نشد؛ راهنمای `/install` و متادیتای apple-touch-icon آماده است.
- **پلن سالانه**: نگاشت `code:year` در کد پشتیبانی می‌شود ولی در seed فعلی
  پلن سالانه وجود ندارد؛ برای SKU سالانه باید ابتدا پلن `interval='year'`
  ساخته شود وگرنه verify با 422 `iap-plan-missing` رد می‌شود.
- **OTP تولیدی**: پیش‌نمایش زنده روی حالت توسعه با `devCode` است چون پنل SMS
  متصل نیست (باقی‌ماندهٔ فاز ۱).

## منابع بررسی‌شده

- Next.js PWA guide: <https://nextjs.org/docs/app/guides/progressive-web-apps>
- MDN web app manifest / icons: <https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Manifest> و <https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/How_to/Define_app_icons>
- Android Trusted Web Activity (Digital Asset Links, verification): <https://developer.android.com/develop/ui/views/layout/webapps/trusted-web-activity>
- Chrome for Android TWA / Custom Tabs: <https://developer.chrome.com/docs/android/trusted-web-activity>
- Bubblewrap CLI (GoogleChromeLabs): <https://github.com/GoogleChromeLabs/bubblewrap>
- Poolakey (Cafebazaar): <https://github.com/cafebazaar/Poolakey>
- Cafebazaar In-App Billing security: <https://developers.cafebazaar.ir/guide/billing/security/>
- Myket In-App Billing (web/API): <https://myket.ir/docs/en/technical/iab/web-application/> و <https://myket.ir/docs/en/technical/iab/security/>
- MDN XMLHttpRequestUpload (مبنای پیشرفت آپلود): <https://developer.mozilla.org/en-US/docs/Web/API/XMLHttpRequestUpload>
