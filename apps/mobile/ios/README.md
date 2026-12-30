# iOS - PWA

iOS در MVP فایل نیتیو ندارد چون انتشار در App Store برای توسعه‌دهنده مقیم ایران عملاً ممکن نیست (جزئیات: `Astra_REA/docs/07-ios-app.md`). راه عملی: نصب PWA از Safari.

## آنچه اپ وب باید داشته باشد

در `apps/web/app/layout.tsx` (مالکیت با ورک‌استریم وب؛ اینجا مشخصات است):

```tsx
<meta name="apple-mobile-web-app-capable" content="yes" />
<meta name="apple-mobile-web-app-title" content="دانا" />
<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />
<link rel="apple-touch-icon" href="/icons/apple-touch-icon-180.png" />
<meta name="theme-color" content="#0D0D0D" />
```

- آیکون ۱۸۰×۱۸۰ `apple-touch-icon`.
- `manifest` با `display: standalone`، `start_url: /a/chat`.
- viewport با `viewport-fit=cover` و احترام به `env(safe-area-inset-*)`.
- service worker برای کش پوسته (در MVP ساده).

## محدودیت‌های شناخته‌شده iOS PWA

| محدودیت | اثر | راه‌حل MVP |
|---|---|---|
| بدون اپ استور | توزیع فقط با لینک/«افزودن به صفحه اصلی» | راهنمای نصب در لندینگ |
| Web Push فقط iOS 16.4+ و پس از نصب | اعلان محدود | اعلان درون‌برنامه‌ای |
| حافظه ممکن است توسط سیستم پاک شود | از دست رفتن کش | داده اصلی در سرور |
| IAP اپل برای اشتراک | برای PWA اعمال نمی‌شود | پرداخت وب ایرانی |
| بدون پس‌زمینه‌اجرای آزاد | آپلود بزرگ | آپلود کوتاه/چانکی |

## وضعیت پیاده‌سازی در این مخزن

- متادیتای لازم در `apps/web/app/layout.tsx` پیاده‌سازی شده است (`appleWebApp.capable`، عنوان، `statusBarStyle: black-translucent`، `apple-touch-icon` ۱۸۰×۱۸۰ از `/icons/apple-touch-icon-180.png`).
- آیکون `public/icons/apple-touch-icon-180.png` از SVG maskable تولید شده است.
- راهنمای نصب Safari در صفحهٔ `/install` و کارت نصب iOS در لندینگ نمایش داده می‌شود.
- تست روی دستگاه واقعی iPhone (نصب بدون نوار آدرس، ورود/چت/کوییز/پرداخت وب) در این محیط ممکن نبود و در بخش «باقی‌مانده» گزارش شده است.

## چک‌لیست پذیرش

- [x] متادیتای iOS، آیکون ۱۸۰، مانیفست standalone و راهنمای نصب Safari در `/install` و لندینگ وجود دارد.
- [x] همهٔ صفحه‌های اپ در عرض ۳۹۰px بدون اسکرول افقی رندر می‌شوند (بررسی خودکار).
- [ ] در Safari روی iPhone واقعی باز و «افزودن به صفحه اصلی» می‌شود (نیاز به دستگاه واقعی).
- [ ] بدون نوار مرورگر باز می‌شود (standalone) و ناحیهٔ امن بالای صفحه درست است.
