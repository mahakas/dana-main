# معماری فرانت‌اند دانا

> **مرجع کامل و به‌روز قواعد فرانت‌اند، نشست/هم‌گامی تب‌ها، الگوی آپلود، مسیرها، PWA و نقشهٔ تغییر:** [`PROJECT_BLUEPRINT.md`](PROJECT_BLUEPRINT.md). این سند نمای کلی و تخصصی است؛ در اختلاف، کد منبع و سپس Blueprint مبناست.

## ۱. نمای کلی

```
apps/web/
├─ app/                     # مسیرها (App Router) — فایل‌های نازک
│  ├─ page.tsx              # لندینگ (Server)
│  ├─ login/page.tsx        # ورود
│  ├─ a/...                 # اپ نیازمند ورود
│  ├─ admin/...             # پنل ادمین
│  ├─ shared/...            # صفحه‌های عمومی اشتراکی
│  └─ globals.css           # توکن‌ها و کلاس‌های پایه
├─ components/
│  ├─ ui/                   # کامپوننت‌های پایه بدون منطق دامنه
│  ├─ layout/               # AppHeader, Sidebar, Shell, PageHeader, CommandPalette, nav
│  ├─ motion/               # Reveal, Stagger, Parallax, TiltCard, Magnetic, Counter, ...
│  ├─ 3d/                   # HeroScene, HeroSceneMount (فقط لندینگ)
│  ├─ charts/               # MasteryRing, StudyBarChart
│  ├─ chat/                 # ChatBubble, Composer, RichText, MathKeyboard
│  ├─ auth/                 # PhoneOtpForm
│  └─ pwa/                  # InstallPrompt, ServiceWorkerRegister
├─ features/
│  ├─ landing/              # LandingView, LandingHeader
│  ├─ auth/                 # LoginView
│  ├─ dashboard/            # DashboardView
│  ├─ podcasts/             # PodcastPlayer
│  └─ admin/                # AdminSidebar، UsersPanels، BillingPanels، SystemPanels
├─ hooks/                   # use-media-query و قلاب‌های عمومی
├─ lib/                     # api, auth, session, sse, format, i18n, messages, types, ...
└─ public/                  # مانیفست، آیکون‌ها، sw.js، screenshots
```

## ۲. مرزهای Server/Client

- **Server Components**: لندینگ (`app/page.tsx`)، `install`، `offline`، متادیتا. لندینگ پیام‌ها را از `getServerLocale` می‌گیرد و بخش‌های تعاملی را به `LandingView` (Client) می‌سپارد.
- **Client Components**: صفحات `/a/*`, `/admin/*`, `/login`, `/shared/*` چون به نشست، API و رویدادهای مرورگر نیاز دارند.
- **پوستهٔ اپ**: `components/layout/Shell.tsx` هدر شیشه‌ای، نوار کناری دسکتاپ، ناوبری پایین موبایل، `ScrollProgress`، `CommandPalette` و `PageTransition` را فراهم می‌کند. `/admin` پوستهٔ مستقل خود را دارد.
- **بدون وابستگی سمت سرور در کلاینت**: `apiFetch` توکن دسترسی را فقط در حافظه نگه می‌دارد و با کوکی httpOnly رفرش می‌کند؛ `localStorage` فقط پروفایل نمایشی و تنظیمات UI را نگه می‌دارد.

## ۳. جریان داده

1. کامپوننت صفحه در `useEffect` دادهٔ واقعی را با `apiFetch` از `/v1/*` می‌گیرد؛ حالت‌های `loading/error/empty` صریح‌اند.
2. خطاها با `errorMessage` به پیام محلی‌شده تبدیل می‌شوند.
3. اعداد با `formatNumber/formatPercent/formatToman` و `locale` قالب‌بندی می‌شوند.
4. هیچ حالت سرور-جهانی اضافه نشد؛ هر صفحه مالک state خود است تا رفتار قبلی حفظ و ریسک رگرسیون کم شود.
5. چت: ارسال پیام → استریم SSE با `lib/sse.ts` → به‌روزرسانی افزایشی پیام دستیار و منابع؛ منطق دست‌نخورده باقی ماند.
6. آپلودها: `XMLHttpRequest` با `upload.onprogress` برای نمایش درصد/حجم/فاز پردازش سرور (الگوی دکمهٔ آپلود یکپارچه).

## ۴. پنل ادمین

`app/admin/page.tsx` به یک کامپوننت نازک تبدیل شد که با `features/admin/AdminSidebar` ناوبری گروه‌بندی‌شده می‌سازد و بخش‌ها را از `UsersPanels`, `BillingPanels`, `SystemPanels` رندر می‌کند. احراز هویت و RBAC همچنان با `GET /v1/admin/me` از سرور و همهٔ اقدامات حساس با `reason` و audit سمت سرور انجام می‌شود. `/admin/content` نیز ساختار و ظاهر خود را با همان توکن‌ها هماهنگ کرد و منطق ایمپورت/آرشیو/سلامت را حفظ کرد.

## ۵. بین‌المللی‌سازی

- دیکشنری‌ها در `lib/messages/fa.ts` و `en.ts`؛ تایپ `Messages` از نسخهٔ فارسی استخراج می‌شود تا کلید جاافتاده در انگلیسی خطای type بدهد.
- `LocaleProvider` جهت `dir`, زبان `lang` و پیام‌ها را در کلاینت می‌دهد؛ سرور با کوکی/هدر زبان را می‌خواند.
- اعداد فارسی/انگلیسی با `Intl.NumberFormat` و تاریخ با `Intl.DateTimeFormat` تقویم مناسب هر زبان قالب‌بندی می‌شوند.

## ۶. وابستگی‌های جدید و دلیل

| بسته | نسخه | دلیل |
|---|---|---|
| `motion` | 15.0.3 | انیمیشن‌های React با API ساده و پشتیبانی reduced-motion |
| `three` | 0.187.0 | صحنهٔ سه‌بعدی هیرو |
| `@react-three/fiber` | 9.8.2 | اتصال Three به React 19 (نسخهٔ پایدار سازگار) |
| `@types/three` | 0.187.0 | تایپ‌های TypeScript (dev) |
| `recharts` | 3.11.3 | نمودار مطالعهٔ داشبورد با دادهٔ واقعی |
| `@fontsource-variable/{vazirmatn,inter,jetbrains-mono}` | — | فونت self-host با بهینه‌سازی variable |
| `@playwright/test` | ^1.66.0 | تست E2E و اسکرین‌شات (dev) |

عمداً از `lucide-react` استفاده نشد و آیکون‌ها در `Icon.tsx` متمرکز ماندند.

## ۷. تست‌ها

- **Vitest (وب)**: هم‌ترازی کلیدهای پیام fa/en، قالب‌بندی اعداد/تاریخ/حجم، توابع داشبورد، `useHydrated` و خواندن زبان سرور.
- **Vitest (API)**: ۳۰۵ تست موجود شامل تست‌های جدید `study/summary` و OpenAPI.
- **Playwright E2E** (`apps/web/e2e`، دستور `pnpm --filter @dana/web test:e2e`): سناریوهای ورود OTP، صفحات عمومی، دود همهٔ مسیرهای `/a/*`، ماتریس عرض/تم/زبان/کاهش حرکت و رد دسترسی دانش‌آموز به ادمین. چون refresh token چرخشی است، هر تست با helper `e2e/helpers.ts` نشست تازه از API محلی می‌گیرد و کدهای OTP محلی را پیش از ورود پاک می‌کند؛ بنابراین E2E به API/دیتابیس محلی نیاز دارد و در CI بدون سرویس اجرا نمی‌شود. Vitest وب با `vitest.config.ts` فقط `*.test.ts` را اجرا می‌کند تا فایل‌های `*.spec.ts` پلی‌رایت وارد نشوند.

## ۸. محدودیت‌ها

- تست‌ها به API محلی و پایگاه دادهٔ تست/توسعه وابسته‌اند و در CI بدون سرویس‌های جانبی فقط تست‌های واحد اجرا می‌شوند.
- Playwright به مرورگر نصب‌شده وابسته است؛ در این محیط Chrome سیستمی استفاده می‌شود.
