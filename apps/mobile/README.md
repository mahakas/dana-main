# موبایل (دانا)

هدف MVP: پوشش اندروید و iOS با کمترین هزینه و بیشترین سرعت.

| پلتفرم | مسیر MVP | پوشه |
|---|---|---|
| اندروید | TWA (Trusted Web Activity) روی همان PWA با Bubblewrap | `android/` |
| iOS | PWA نصب‌شده از Safari (بدون اپ استور، به دلیل محدودیت ایران) | `ios/` |

دلیل تصمیم: PWA در `apps/web` ساخته می‌شود؛ TWA فقط یک پوسته اندرویدی است و iOS بدون حساب اپل هم با «افزودن به صفحه اصلی» کار می‌کند. مسیر اپ نیتیو بعداً طبق `Astra_REA/docs/06-android-app.md` و `07-ios-app.md`.


## PWA (پیاده‌سازی‌شده در وب)

- مانیفست پویا در `apps/web/app/manifest.ts` با آیکون‌های PNG ۱۹۲/۵۱۲ و maskable ۵۱۲، `start_url=/a/chat`، `display=standalone` و میان‌برهای چت/مواد/آرشیو امتحانات.
- service worker دست‌نویس در `apps/web/public/sw.js`: precache پوسته و صفحهٔ `/offline`، ناوبری network-first با fallback آفلاین، کش فایل‌های ثابت، و عدم کش مسیرهای API/ادمین.
- راهنمای نصب عمومی در `/install` و کارت نصب در لندینگ (رویداد `beforeinstallprompt` در اندروید/دسکتاپ و راهنمای دستی Safari در iOS).
- متادیتای iOS در `apps/web/app/layout.tsx`: `apple-mobile-web-app-capable`، عنوان، `apple-touch-icon` ۱۸۰×۱۸۰ و `viewport-fit=cover`.
- `/.well-known/assetlinks.json` پویا از تنظیم عمومی ادمین (اثر انگشت SHA-256) سرو می‌شود.

## Expo (مسیر اختیاری نسخه‌های بعد)

طبق سند ۰۶ مسیر B (Expo/React Native) برای IAP بومی، push کامل و آفلاین قوی‌تر است، اما در این فاز پیاده‌سازی نشد چون زیرساخت ساخت (Android SDK/Xcode/EAS) و حساب‌های فروشگاه در این محیط موجود نیست و MVP با PWA + TWA پوشش داده می‌شود. اگر در آینده Expo اضافه شد:

- پروژه در `apps/mobile/app` با Expo Router و همان API وب؛ توکن در `expo-secure-store`.
- `I18nManager`/accepted RTL با چیدمان خود RTL-aware (نه فقط `forceRTL`).
- IAP بازار با Poolakey (امضا/`developerPayload`) و مایکت با Billing Client؛ `purchaseToken` و `developerPayload=userId` به `POST /v1/iap/verify` فرستاده می‌شود و نتیجه فقط پس از تأیید سرور اعمال می‌شود.
- push با لایهٔ انتزاعی `NotificationProvider` (در MVP اعلان درون‌برنامه‌ای/ایمیل).
