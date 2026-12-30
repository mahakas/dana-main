# اندروید - TWA

## پیش‌نیاز

- JDK 17، Android SDK (build-tools + platform 34+)
- `npm i -g @bubblewrap/cli`
- دامنه HTTPS فعال با PWA معتبر (`manifest` + service worker + آیکون ۵۱۲)
- `twa-manifest.json` هم‌اکنون روی دامنهٔ واقعی `dana-1.tail634400.ts.net` تنظیم است (نسخهٔ ۱.۰.۰). اگر دامنه عوض شد، `host` و نشانی‌های `iconUrl`/`maskableIconUrl`/`webManifestUrl` را به‌روز کن.

بررسی PWA پیش از ساخت:

```bash
curl -fsS https://<domain>/manifest.webmanifest | head
curl -fsS -o /dev/null -w "%{http_code} %{content_type}\n" https://<domain>/icons/icon-512.png
curl -fsS -o /dev/null -w "%{http_code}\n" https://<domain>/sw.js
curl -fsS https://<domain>/.well-known/assetlinks.json
```

## ساخت

```bash
cd apps/mobile/android
bubblewrap init --manifest twa-manifest.json   # پرسش‌ها را با مقادیر همین فایل پاسخ بده
bubblewrap build
# خروجی: app-release-signed.apk و app-release-bundle.aab
```

کلید امضا (`keystore`) **هرگز** در مخزن نیست. آن را بیرون مخزن بساز و مسیرش را فقط محلی بده:

```bash
keytool -genkeypair -v -keystore ~/.keys/dana-release.jks -alias dana \
  -keyalg RSA -keysize 2048 -validity 10000
```

## Digital Asset Links (الزامی برای حذف نوار مرورگر)

1. اثر انگشت کلید release را بگیر:
   `keytool -list -v -keystore ~/.keys/dana-release.jks -alias dana | grep SHA256`
2. در پنل ادمین ← تنظیمات، مقدار «اثر انگشت گواهی اندروید (assetlinks)» را با
   اثر انگشت SHA-256 (مثل `AA:BB:...`) ذخیره کن. این مقدار عمومی است و در
   `/.well-known/assetlinks.json` همان دامنه سرو می‌شود؛ کلید خصوصی کی‌استور
   هرگز در سرور یا مخزن ذخیره نمی‌شود.
3. نام بسته پیش‌فرض `ir.dana.app` است و با env `ANDROID_PACKAGE_NAME` قابل تغییر است.
4. تا وقتی اثر انگشت در پنل ادمین ذخیره نشده، `/.well-known/assetlinks.json` آرایهٔ خالی `[]` برمی‌گرداند؛ این طبیعی است.
4. تست: `https://developers.google.com/digital-asset-links/tools/generator`
   و سپس `curl -fsS https://<domain>/.well-known/assetlinks.json`.

`assetlinks.json.template` فقط نمونهٔ ثابت برای مقایسه/آرشیو است؛ مسیر واقعی
پویا از تنظیم ادمین ساخته می‌شود.

## انتشار

| فروشگاه | وضعیت |
|---|---|
| بازار (cafebazaar.ir) | مسیر اصلی ایرانی؛ نیاز به حساب توسعه‌دهنده و APK/AAB امضاشده |
| مایکت (myket.ir) | مسیر دوم |
| گوگل‌پلی | برای توسعه‌دهنده مقیم ایران عملاً در دسترس نیست |

متن پیشنهادی صفحه فروشگاه:

> دانا، معلم هوشمند فارسی: چت آموزشی، کوییز از جزوه‌های خودت، برنامه آمادگی امتحان و پیگیری پیشرفت. ساخته‌شده برای دانش‌آموزان ایران.

## چک‌لیست پذیرش

- [ ] PWA روی دامنه با Lighthouse قابل نصب است.
- [ ] `assetlinks.json` معتبر و TWA بدون نوار آدرس باز می‌شود.
- [ ] آیکون maskable درست است.
- [ ] نسخه `appVersionCode` در هر انتشار یک عدد بالا می‌رود.
- [ ] در ساخت واقعی، خروجی `bubblewrap build` (APK/AAB) و نصب روی دستگاه واقعی با نوار آدرس پنهان تأیید شده است (در این محیط Android SDK/حساب فروشگاه نیست و در بخش «باقی‌مانده» گزارش شده است).
